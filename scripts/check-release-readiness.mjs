#!/usr/bin/env node
import fs from "node:fs";
import { isIP } from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  evaluatePhaseAcceptance,
  verifyAcceptanceArtifacts,
} from "./check-phase-acceptance.mjs";

export const EXIT_CODES = Object.freeze({
  ready: 0,
  blocked: 1,
  prerequisites: 2,
});

const TARGETS = new Set(["internal-preview", "store"]);
const PLATFORMS = new Set(["android", "ios"]);
const ACCOUNT_FLOW_CHECKS = Object.freeze([
  "existingAccountSignIn",
  "firstTimeAccountCreation",
  "durableSessionRestore",
  "logoutRevocation",
  "accountRecovery",
]);
const BACKUP_CHECKS = Object.freeze([
  "encryptedArtifact",
  "checksumsVerified",
  "scopeReviewed",
  "currentFeatureScopeVerified",
]);
const RESTORE_CHECKS = Object.freeze([
  "isolatedTarget",
  "dataIntegrityVerified",
  "noProductionWrites",
  "originalObjectKeysVerified",
  "databaseReferencesVerified",
  "mediaDerivationMaterialVerified",
  "oauthRecreatedEmpty",
]);
const CORE_PROVIDER_CONTRACTS = Object.freeze([
  { name: "oauth", secrets: [] },
  { name: "database", secrets: ["SUPABASE_DATABASE_URL"] },
  { name: "forge-api", secrets: ["CIRCLES_STORAGE_SECRET"] },
  { name: "session-signing", secrets: ["CIRCLES_SESSION_SECRET"] },
]);
const LIVE_NETWORK_CHECKS = Object.freeze([
  "turnCredentials",
  "forcedRelayMedia",
  "hostViewerDifferentNetworks",
  "iosPhysicalDevice",
  "androidPhysicalDevice",
]);
const LIVE_SFU_CHECKS = Object.freeze([
  "sfuTokens",
  "subscribeOnlyViewers",
  "adaptiveSimulcast",
  "reconnect",
  "hostViewerDifferentNetworks",
  "iosPhysicalDevice",
  "androidPhysicalDevice",
]);
const LIVE_MEDIA_TRANSPORTS = new Set(["sfu", "p2p"]);
const LIVE_MEDIA_PROVIDER_NAMES = new Set(["turn-relay", "livekit-sfu"]);
const LIVE_MEDIA_SECRET_SETS = Object.freeze({
  sfu: [["LIVEKIT_URL", "LIVEKIT_API_KEY", "LIVEKIT_API_SECRET"]],
  p2p: [
    ["TURN_SERVER_URLS", "TURN_SHARED_SECRET"],
    ["CLOUDFLARE_TURN_KEY_ID", "CLOUDFLARE_TURN_KEY_API_TOKEN"],
  ],
});
const CORE_DEVICE_CHECKS = Object.freeze([
  "nativeModule",
  "login",
  "deepLink",
  "secureStore",
  "privateReads",
]);
const LIVE_DEVICE_CHECKS = Object.freeze([
  "camera",
  "microphone",
  "hostViewer",
  "teardown",
]);
const PREVIEW_HOST_SUFFIXES = Object.freeze([
  ".exp.direct",
  ".ngrok.io",
  ".ngrok.app",
  ".ngrok-free.app",
  // Stand-in for temporary preview hosts in release checks. example.test is not a store origin.
  ".example.test",
]);

function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasTrue(record, key) {
  return isRecord(record) && record[key] === true;
}

function check(id, area, status, message) {
  return Object.freeze({ id, area, status, message });
}

function isLocalAddress(hostname) {
  // URL canonicalizes IPv4 spellings and IPv6 compression before this classifier.
  const host = hostname.replace(/^\[|\]$/g, "");
  if (isIP(host) === 4) {
    return host.startsWith("127.") || host === "0.0.0.0";
  }
  if (isIP(host) !== 6) return false;
  const [left, right] = host.split("::");
  const before = left ? left.split(":") : [];
  const after = right ? right.split(":") : [];
  const words = (
    right === undefined
      ? before
      : [
          ...before,
          ...Array(8 - before.length - after.length).fill("0"),
          ...after,
        ]
  ).map((word) => Number.parseInt(word, 16));
  const firstSixZero = words.slice(0, 6).every((word) => word === 0);
  const mapped =
    words.slice(0, 5).every((word) => word === 0) && words[5] === 0xffff;
  if (!firstSixZero && !mapped) return false;
  // Includes ::, ::1 and IPv4-mapped/compatible aliases of loopback or unspecified.
  return (words[6] === 0 && words[7] <= 1) || words[6] >>> 8 === 127;
}

function isPreviewOnlyHost(hostname) {
  const host = hostname.toLowerCase().replace(/\.$/, "");
  return (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    isLocalAddress(host) ||
    PREVIEW_HOST_SUFFIXES.some((suffix) => host.endsWith(suffix))
  );
}

/**
 * Returns true only for a stable, credential-free HTTPS API origin. It intentionally rejects
 * temporary Preview URLs rather than attempting to contact the supplied origin.
 */
export function isProductionApiOrigin(value) {
  if (typeof value !== "string" || value.trim() !== value) return false;
  try {
    const url = new URL(value);
    return (
      url.protocol === "https:" &&
      url.origin === value &&
      !url.username &&
      !url.password &&
      !isPreviewOnlyHost(url.hostname)
    );
  } catch {
    return false;
  }
}

function getRequiredPlatforms(input, checks) {
  const platforms = input.requiredPlatforms;
  if (!Array.isArray(platforms) || platforms.length === 0) {
    checks.push(
      check(
        "manifest.platforms",
        "manifest",
        "blocked",
        "requiredPlatforms must declare at least one native platform.",
      ),
    );
    return [];
  }

  const unique = new Set(platforms);
  if (
    unique.size !== platforms.length ||
    platforms.some((platform) => !PLATFORMS.has(platform))
  ) {
    checks.push(
      check(
        "manifest.platforms",
        "manifest",
        "blocked",
        "requiredPlatforms may contain android and ios once each.",
      ),
    );
    return [];
  }
  return [...platforms].sort();
}

function validateManifest(input, checks, liveChecks) {
  const manifest = input.manifest;
  if (!isRecord(manifest)) {
    checks.push(
      check(
        "manifest",
        "manifest",
        "blocked",
        "manifest attestation is required.",
      ),
    );
    return;
  }

  for (const [key, label] of [
    ["appConfig", "app.config.ts must be reviewed."],
    ["scheme", "The existing app scheme must be preserved."],
    [
      "nativeIds",
      "The existing iOS and Android identifiers must be preserved.",
    ],
  ]) {
    checks.push(
      check(
        `manifest.${key}`,
        "manifest",
        hasTrue(manifest, key) ? "pass" : "blocked",
        hasTrue(manifest, key) ? `${label} Confirmed.` : label,
      ),
    );
  }

  const expectedProfile = input.target === "store" ? "store" : "preview";
  checks.push(
    check(
      "manifest.eas-profile",
      "manifest",
      manifest.easProfile === expectedProfile ? "pass" : "blocked",
      manifest.easProfile === expectedProfile
        ? `EAS ${expectedProfile} profile selected.`
        : `Target requires the EAS ${expectedProfile} profile.`,
    ),
  );

  if (input.live?.enabled === true) {
    const nativeWebRtc = manifest.nativeWebRtc;
    const nativeWebRtcReady =
      isRecord(nativeWebRtc) &&
      nativeWebRtc.required === true &&
      nativeWebRtc.configPlugin === true;
    liveChecks.push(
      check(
        "manifest.native-webrtc-plugin",
        "live",
        nativeWebRtcReady ? "pass" : "blocked",
        nativeWebRtcReady
          ? "Live's native WebRTC module and config plugin are declared."
          : "Live activation requires the native WebRTC module and config plugin.",
      ),
    );
    if (input.target === "internal-preview") {
      liveChecks.push(
        check(
          "manifest.preview-surface",
          "live",
          manifest.previewSurface === "standalone" ? "pass" : "blocked",
          manifest.previewSurface === "standalone"
            ? "Preview is an internal standalone native build."
            : "Native WebRTC preview must use a standalone build, not Expo Go.",
        ),
      );
    }
  }
}

function validateApi(input, checks) {
  const api = input.api;
  if (!isRecord(api)) {
    checks.push(
      check("api", "api", "blocked", "API deployment attestation is required."),
    );
    return;
  }

  for (const [key, label] of [
    ["dockerfile", "A production Dockerfile is required."],
    ["frozenLockfile", "The container must install from a frozen lockfile."],
    [
      "buildWithoutRuntimeCredentials",
      "The image build must not require database or API credentials.",
    ],
    ["runsAsNonRoot", "The runtime container must use a nonroot user."],
  ]) {
    checks.push(
      check(
        `api.${key}`,
        "api",
        hasTrue(api, key) ? "pass" : "blocked",
        hasTrue(api, key) ? `${label} Confirmed.` : label,
      ),
    );
  }

  checks.push(
    check(
      "api.port",
      "api",
      api.port === 3000 ? "pass" : "blocked",
      api.port === 3000
        ? "API runtime defaults to port 3000."
        : "API runtime must default to port 3000.",
    ),
  );
  checks.push(
    check(
      "api.health-path",
      "api",
      api.healthPath === "/api/ready" ? "pass" : "blocked",
      api.healthPath === "/api/ready"
        ? "Health path matches the unauthenticated API route."
        : "Health path must match the current unauthenticated /api/ready route.",
    ),
  );

  if (input.target === "store") {
    checks.push(
      check(
        "api.production-origin",
        "api",
        isProductionApiOrigin(api.productionOrigin) ? "pass" : "blocked",
        isProductionApiOrigin(api.productionOrigin)
          ? "Production API origin is stable HTTPS, not a Preview endpoint."
          : "Store releases require a stable HTTPS API origin, not localhost or a Preview endpoint.",
      ),
    );
  }
}

/** Server-selected Live media transport; absent means the legacy P2P attestation. */
function liveMediaTransport(input) {
  const transport = isRecord(input) ? input.live?.transport : undefined;
  return transport === undefined ? "p2p" : transport;
}

function validateLiveMediaProvider(
  transport,
  declarations,
  providers,
  liveChecks,
) {
  if (!LIVE_MEDIA_TRANSPORTS.has(transport)) {
    liveChecks.push(
      check(
        "live.transport",
        "live",
        "blocked",
        'live.transport must be "sfu" (LiveKit) or "p2p" (TURN relay).',
      ),
    );
    return;
  }
  const name = transport === "sfu" ? "livekit-sfu" : "turn-relay";
  const label = transport === "sfu" ? "LiveKit SFU" : "TURN relay";
  const declarationsForName = declarations.filter(
    (entry) => isRecord(entry) && entry.name === name,
  );
  const declaration =
    declarationsForName.length === 1 ? declarationsForName[0] : null;
  const declaredSecrets = Array.isArray(declaration?.secrets)
    ? declaration.secrets
    : [];
  // P2P accepts exactly one relay provider: coturn TURN REST or Cloudflare.
  const secretSet = LIVE_MEDIA_SECRET_SETS[transport].find((names) =>
    names.every((secret) => declaredSecrets.includes(secret)),
  );
  const contractComplete =
    declarationsForName.length === 1 && secretSet !== undefined;
  liveChecks.push(
    check(
      `providers.${name}.contract`,
      "live",
      contractComplete ? "pass" : "blocked",
      contractComplete
        ? `Live acceptance declares the ${label} provider and its server settings.`
        : `Live activation requires the ${label} provider and its server settings.`,
    ),
  );
  const provider = providers[name];
  liveChecks.push(
    check(
      `providers.${name}`,
      "live",
      isRecord(provider) && provider.configured === true ? "pass" : "blocked",
      isRecord(provider) && provider.configured === true
        ? `Live ${label} provider configuration is attested.`
        : `Live ${label} provider configuration is absent.`,
    ),
  );
  const secretStates =
    isRecord(provider) && isRecord(provider.secrets) ? provider.secrets : {};
  for (const secretName of secretSet ?? LIVE_MEDIA_SECRET_SETS[transport][0]) {
    liveChecks.push(
      check(
        `providers.${name}.secret.${secretName}`,
        "live",
        secretStates[secretName] === true ? "pass" : "blocked",
        secretStates[secretName] === true
          ? `Required Live ${label} secret setup is attested without reading its value.`
          : `Required Live ${label} secret setup is absent.`,
      ),
    );
  }
}

function validateProviders(input, checks, liveChecks) {
  const required = input.requiredProviders;
  const providers = input.providers;
  const requiredIsValid = Array.isArray(required) && required.length > 0;
  const providersAreValid = isRecord(providers);
  const declarations = requiredIsValid ? required : [];
  if (!requiredIsValid || !providersAreValid) {
    checks.push(
      check(
        "providers.contract",
        "providers",
        "blocked",
        "Required provider and secret attestations are required; do not supply secret values.",
      ),
    );
  }

  for (const contract of CORE_PROVIDER_CONTRACTS) {
    const declaration = declarations.find(
      (entry) => isRecord(entry) && entry.name === contract.name,
    );
    const complete =
      isRecord(declaration) &&
      Array.isArray(declaration.secrets) &&
      contract.secrets.every((name) => declaration.secrets.includes(name));
    checks.push(
      check(
        `providers.${contract.name}.contract`,
        "providers",
        complete ? "pass" : "blocked",
        complete
          ? `The ${contract.name} provider and its required secret names are declared.`
          : `The ${contract.name} provider declaration and required secret names are mandatory for the core app.`,
      ),
    );
  }

  validateLiveMediaProvider(
    liveMediaTransport(input),
    declarations,
    providersAreValid ? providers : {},
    liveChecks,
  );

  const names = new Set();
  for (const requirement of declarations) {
    if (
      isRecord(requirement) &&
      LIVE_MEDIA_PROVIDER_NAMES.has(requirement.name)
    )
      continue;
    if (
      !isRecord(requirement) ||
      typeof requirement.name !== "string" ||
      requirement.name.length === 0 ||
      names.has(requirement.name) ||
      !Array.isArray(requirement.secrets) ||
      requirement.secrets.some(
        (name) => typeof name !== "string" || name.length === 0,
      )
    ) {
      checks.push(
        check(
          "providers.contract",
          "providers",
          "blocked",
          "Each required provider needs a unique name and a list of secret names.",
        ),
      );
      return;
    }
    names.add(requirement.name);
    const configured = providersAreValid ? providers[requirement.name] : null;
    checks.push(
      check(
        `providers.${requirement.name}`,
        "providers",
        isRecord(configured) && configured.configured === true
          ? "pass"
          : "blocked",
        isRecord(configured) && configured.configured === true
          ? "Provider configuration is attested."
          : "Required provider configuration is absent.",
      ),
    );
    const secretStates =
      isRecord(configured) && isRecord(configured.secrets)
        ? configured.secrets
        : {};
    for (const secretName of requirement.secrets) {
      checks.push(
        check(
          `providers.${requirement.name}.secret.${secretName}`,
          "providers",
          secretStates[secretName] === true ? "pass" : "blocked",
          secretStates[secretName] === true
            ? "Required secret setup is attested without reading its value."
            : "Required secret setup is absent.",
        ),
      );
    }
  }
}

function assessRealEvidence(checks, id, record, label) {
  if (!isRecord(record) || record.status === "not_run") {
    checks.push(
      check(id, "evidence", "prerequisite", `${label} has not been run.`),
    );
    return;
  }
  if (record.status === "failed") {
    checks.push(
      check(id, "evidence", "blocked", `${label} reported a failure.`),
    );
    return;
  }
  if (record.status !== "passed" || record.source !== "real") {
    checks.push(
      check(
        id,
        "evidence",
        "prerequisite",
        `${label} needs real, recorded evidence; synthetic or unverified evidence is insufficient.`,
      ),
    );
    return;
  }
  checks.push(
    check(id, "evidence", "pass", `${label} has real recorded evidence.`),
  );
}

function assessChecklistEvidence(checks, id, record, label, requiredChecks) {
  const accepted =
    isRecord(record) && record.status === "passed" && record.source === "real";
  if (!accepted) {
    assessRealEvidence(checks, id, record, label);
    return;
  }
  checks.push(
    check(
      `${id}.reference`,
      "evidence",
      typeof record.evidenceRef === "string" && record.evidenceRef.trim()
        ? "pass"
        : "prerequisite",
      typeof record.evidenceRef === "string" && record.evidenceRef.trim()
        ? `${label} has a recorded evidence reference.`
        : `${label} needs a non-secret evidence reference.`,
    ),
  );
  const outcomes = isRecord(record.checks) ? record.checks : {};
  for (const name of requiredChecks) {
    checks.push(
      check(
        `${id}.${name}`,
        "evidence",
        outcomes[name] === true ? "pass" : "prerequisite",
        outcomes[name] === true
          ? `${label}: ${name} passed.`
          : `${label}: ${name} needs a real recorded pass.`,
      ),
    );
  }
}

function validateEvidence(input, platforms, checks, liveChecks) {
  const evidence = isRecord(input.evidence) ? input.evidence : {};
  assessRealEvidence(
    checks,
    "evidence.api-container",
    evidence.apiContainer,
    "API container build",
  );
  assessRealEvidence(
    checks,
    "evidence.api-health",
    evidence.apiHealth,
    "Deployed API health check",
  );

  if (liveMediaTransport(input) === "sfu") {
    assessChecklistEvidence(
      liveChecks,
      "evidence.live-sfu",
      evidence.liveSfu,
      "Real LiveKit SFU and multi-network Live acceptance",
      LIVE_SFU_CHECKS,
    );
  } else {
    assessChecklistEvidence(
      liveChecks,
      "evidence.live-network",
      evidence.liveRelay,
      "Real TURN and multi-network Live acceptance",
      LIVE_NETWORK_CHECKS,
    );
  }

  if (input.target === "store") {
    const phases = input.phaseAcceptance
      ? evaluatePhaseAcceptance(input.phaseAcceptance)
      : null;
    checks.push(
      check(
        "evidence.phases-1-9",
        "evidence",
        phases?.status === "owner_attested"
          ? "pass"
          : phases?.status === "failed"
            ? "blocked"
            : "prerequisite",
        phases?.status === "owner_attested"
          ? "Exact-source phases 1–9 evidence is owner-attested, not independently verified. CLI additionally requires actual artifact bytes."
          : "Store release requires current exact-source phases 1–9 acceptance; pending templates, stale or synthetic boundaries cannot pass.",
      ),
    );
    assessChecklistEvidence(
      checks,
      "evidence.account-flows",
      evidence.accountFlows,
      "Real account-flow acceptance",
      ACCOUNT_FLOW_CHECKS,
    );
    assessChecklistEvidence(
      checks,
      "evidence.encrypted-backup",
      evidence.encryptedBackup,
      "Encrypted backup and integrity acceptance",
      BACKUP_CHECKS,
    );
    assessChecklistEvidence(
      checks,
      "evidence.isolated-restore",
      evidence.isolatedRestore,
      "Isolated restore acceptance",
      RESTORE_CHECKS,
    );
  }

  const nativeBuilds = isRecord(evidence.nativeBuilds)
    ? evidence.nativeBuilds
    : {};
  const devices = isRecord(evidence.devices) ? evidence.devices : {};
  const signedClaim =
    isRecord(evidence.claims) && evidence.claims.signedBuild === true;

  for (const platform of platforms) {
    const nativeBuild = nativeBuilds[platform];
    assessRealEvidence(
      checks,
      `evidence.native-build.${platform}`,
      nativeBuild,
      `${platform} native build`,
    );

    if (
      isRecord(nativeBuild) &&
      nativeBuild.status === "passed" &&
      (input.target === "store" || signedClaim) &&
      nativeBuild.signing !== "signed"
    ) {
      checks.push(
        check(
          `evidence.native-build-signing.${platform}`,
          "evidence",
          "blocked",
          "An unsigned or unverified bundle cannot satisfy a signed-build claim.",
        ),
      );
    }

    if (input.target === "store" || signedClaim) {
      const passedRealBuild =
        isRecord(nativeBuild) &&
        nativeBuild.status === "passed" &&
        nativeBuild.source === "real";
      checks.push(
        check(
          `evidence.native-build-artifact.${platform}`,
          "evidence",
          typeof nativeBuild?.artifactSha256 === "string" &&
            /^[a-f0-9]{64}$/i.test(nativeBuild.artifactSha256)
            ? "pass"
            : "prerequisite",
          typeof nativeBuild?.artifactSha256 === "string" &&
            /^[a-f0-9]{64}$/i.test(nativeBuild.artifactSha256)
            ? `${platform} signed artifact digest is recorded.`
            : `${platform} build needs a SHA-256 digest for the signed artifact.`,
        ),
      );
      for (const [key, label] of [
        ["provenanceRef", "build provenance"],
        ["signingEvidenceRef", "signing evidence"],
      ]) {
        const hasReference =
          typeof nativeBuild?.[key] === "string" &&
          nativeBuild[key].trim().length > 0;
        checks.push(
          check(
            `evidence.native-build-${key}.${platform}`,
            "evidence",
            hasReference ? "pass" : "prerequisite",
            hasReference
              ? `${platform} ${label} is referenced.`
              : `${platform} build needs a non-secret ${label} reference.`,
          ),
        );
      }
      checks.push(
        check(
          `evidence.native-build-signing.${platform}`,
          "evidence",
          nativeBuild?.signing === "signed"
            ? "pass"
            : passedRealBuild
              ? "blocked"
              : "prerequisite",
          nativeBuild?.signing === "signed"
            ? `${platform} artifact is attested as signed.`
            : `${platform} store artifact must be signed and verifiable.`,
        ),
      );
    }

    const device = devices[platform];
    if (input.target === "store") {
      assessChecklistEvidence(
        checks,
        `evidence.device.${platform}`,
        device,
        `${platform} core physical-device verification`,
        CORE_DEVICE_CHECKS,
      );
      assessChecklistEvidence(
        liveChecks,
        `evidence.live-device.${platform}`,
        device,
        `${platform} Live physical-device verification`,
        LIVE_DEVICE_CHECKS,
      );
      checks.push(
        check(
          `evidence.device.physical.${platform}`,
          "evidence",
          device?.physicalDevice === true ? "pass" : "prerequisite",
          device?.physicalDevice === true
            ? `${platform} was verified on physical hardware.`
            : `${platform} acceptance must run on physical hardware, not a simulator.`,
        ),
      );
    } else {
      assessRealEvidence(
        checks,
        `evidence.device.${platform}`,
        device,
        `${platform} device verification`,
      );
    }
  }
}

/**
 * Evaluates value-free release attestations. It never reads process.env, contacts external systems,
 * or accepts synthetic evidence as proof of a deployable native release.
 */
export function evaluateReleaseReadiness(input) {
  const checks = [];
  const liveChecks = [];
  if (!isRecord(input) || !TARGETS.has(input.target)) {
    checks.push(
      check(
        "input.target",
        "input",
        "blocked",
        "target must be internal-preview or store.",
      ),
    );
  } else {
    const platforms = getRequiredPlatforms(input, checks);
    validateManifest(input, checks, liveChecks);
    validateApi(input, checks);
    validateProviders(input, checks, liveChecks);
    validateEvidence(input, platforms, checks, liveChecks);
  }

  const coreHasBlocked = checks.some((item) => item.status === "blocked");
  const coreHasPrerequisite = checks.some(
    (item) => item.status === "prerequisite",
  );
  const coreStatus = coreHasBlocked
    ? "blocked"
    : coreHasPrerequisite
      ? "prerequisites"
      : "ready";
  const liveEnabled = isRecord(input) && input.live?.enabled === true;
  const liveStatus = liveChecks.some((item) => item.status === "blocked")
    ? "blocked"
    : liveChecks.some((item) => item.status === "prerequisite")
      ? "prerequisites"
      : "ready";
  const gatedChecks = liveEnabled ? [...checks, ...liveChecks] : checks;
  const status = gatedChecks.some((item) => item.status === "blocked")
    ? "blocked"
    : gatedChecks.some((item) => item.status === "prerequisite")
      ? "prerequisites"
      : "ready";
  const liveAvailability =
    liveEnabled && coreStatus === "ready" && liveStatus === "ready"
      ? "available"
      : "unavailable";
  return Object.freeze({
    status,
    exitCode: EXIT_CODES[status],
    coreStatus,
    checks: Object.freeze(checks),
    live: Object.freeze({
      enabled: liveEnabled,
      status: liveEnabled ? liveStatus : "disabled",
      availability: liveAvailability,
      checks: Object.freeze(liveChecks),
    }),
  });
}

function usage() {
  console.log(
    "Usage: node scripts/check-release-readiness.mjs --input <value-free-attestation.json> [--artifacts-dir <private-native-artifact-directory>]",
  );
}

export function runCli(args = process.argv.slice(2)) {
  if (args[0] === "--") args = args.slice(1);
  if (args.includes("--help") || args.includes("-h")) {
    usage();
    return 0;
  }
  if (
    ![2, 4].includes(args.length) ||
    args[0] !== "--input" ||
    !args[1] ||
    (args.length === 4 && (args[2] !== "--artifacts-dir" || !args[3]))
  ) {
    usage();
    return 2;
  }

  const inputPath = path.resolve(process.cwd(), args[1]);
  let input;
  try {
    input = JSON.parse(fs.readFileSync(inputPath, "utf8"));
  } catch {
    console.error("Unable to read a valid JSON readiness attestation.");
    return 2;
  }

  const result = evaluateReleaseReadiness(input);
  const artifactBytesVerified =
    input.target === "store" &&
    args.length === 4 &&
    verifyAcceptanceArtifacts(input.phaseAcceptance, args[3]);
  const artifactGateMissing =
    input.target === "store" && !artifactBytesVerified;
  console.log(
    JSON.stringify(
      {
        ...result,
        ...(artifactGateMissing && result.status === "ready"
          ? { status: "prerequisites", exitCode: EXIT_CODES.prerequisites }
          : {}),
        ...(artifactGateMissing && result.coreStatus === "ready"
          ? {
              coreStatus: "prerequisites",
              live: { ...result.live, availability: "unavailable" },
            }
          : {}),
        artifactBytesVerified,
        externalOutcomesIndependentlyVerified: false,
        assurance:
          "local_bytes_plus_owner_attestations_not_provider_device_store_observation",
      },
      null,
      2,
    ),
  );
  return artifactGateMissing && result.exitCode === EXIT_CODES.ready
    ? EXIT_CODES.prerequisites
    : result.exitCode;
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  process.exitCode = runCli();
}

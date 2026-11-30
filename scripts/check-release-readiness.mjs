#!/usr/bin/env node
import { createHash } from "node:crypto";
import fs from "node:fs";
import { isIP } from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const EXIT_CODES = Object.freeze({
  ready: 0,
  blocked: 1,
  prerequisites: 2,
});

const TARGETS = new Set(["internal-preview", "store"]);
const PLATFORMS = new Set(["android", "ios"]);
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

function validateManifest(input, checks) {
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

  const nativeWebRtc = manifest.nativeWebRtc;
  const requiresNativeWebRtc =
    isRecord(nativeWebRtc) && nativeWebRtc.required === true;
  if (requiresNativeWebRtc) {
    checks.push(
      check(
        "manifest.native-webrtc-plugin",
        "manifest",
        nativeWebRtc.configPlugin === true ? "pass" : "blocked",
        nativeWebRtc.configPlugin === true
          ? "The native WebRTC config plugin is declared."
          : "Native WebRTC requires its config plugin in app configuration.",
      ),
    );
    if (input.target === "internal-preview") {
      checks.push(
        check(
          "manifest.preview-surface",
          "manifest",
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

function validateProviders(input, checks) {
  const required = input.requiredProviders;
  const providers = input.providers;
  if (
    !Array.isArray(required) ||
    required.length === 0 ||
    !isRecord(providers)
  ) {
    checks.push(
      check(
        "providers.contract",
        "providers",
        "blocked",
        "Required provider and secret attestations are required; do not supply secret values.",
      ),
    );
    return;
  }

  if (
    input.target === "store" ||
    input.manifest?.nativeWebRtc?.required === true
  ) {
    const relay = required.find((entry) => entry?.name === "turn-relay");
    const complete =
      Array.isArray(relay?.secrets) &&
      ["TURN_SERVER_URLS", "TURN_SHARED_SECRET"].every((name) =>
        relay.secrets.includes(name),
      );
    checks.push(
      check(
        "providers.turn-relay.contract",
        "providers",
        complete ? "pass" : "blocked",
        complete
          ? "Production live relay setup is explicitly required."
          : "Live-enabled releases require the TURN relay provider and both server settings.",
      ),
    );
  }

  const names = new Set();
  for (const requirement of required) {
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
    const configured = providers[requirement.name];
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

function validateEvidence(input, platforms, checks) {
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

  if (
    input.target === "store" ||
    input.manifest?.nativeWebRtc?.required === true
  ) {
    assessRealEvidence(
      checks,
      "evidence.live-relay",
      evidence.liveRelay,
      "Real two-party live relay/network verification",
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

    assessRealEvidence(
      checks,
      `evidence.device.${platform}`,
      devices[platform],
      `${platform} device verification`,
    );
  }
}

/**
 * Evaluates value-free release attestations. It never reads process.env, contacts external systems,
 * or accepts synthetic evidence as proof of a deployable native release.
 */
const SCHEMA_REQUIREMENTS_FILE = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "deployment",
  "schema-requirements.json",
);

/** SHA-256 of the schema requirements file, so an attestation cannot outlive the requirements it checked. */
export function currentSchemaRequirementsSha256() {
  return createHash("sha256")
    .update(fs.readFileSync(SCHEMA_REQUIREMENTS_FILE))
    .digest("hex");
}

// Deploying the API before its schema migrations (for example 0051 before the push routes) breaks
// live requests. The release must attest that the target database passed `check:schema` for the
// current requirements. Nothing here connects to a database.
function validateSchema(input, checks) {
  const schema = input.schema;
  if (!isRecord(schema)) {
    checks.push(
      check(
        "schema",
        "schema",
        "blocked",
        "Schema readiness attestation is required: run check:schema against the target database and record the result.",
      ),
    );
    return;
  }
  if (schema.catalogCheck !== "passed") {
    checks.push(
      check(
        "schema.catalogCheck",
        "schema",
        "blocked",
        "The target database must pass check:schema.",
      ),
    );
    return;
  }
  if (schema.requirementsSha256 !== currentSchemaRequirementsSha256()) {
    checks.push(
      check(
        "schema.requirementsSha256",
        "schema",
        "blocked",
        "The schema attestation is stale: it does not match deployment/schema-requirements.json.",
      ),
    );
    return;
  }
  checks.push(
    check(
      "schema",
      "schema",
      "pass",
      "Target database has the required schema.",
    ),
  );
}

export function evaluateReleaseReadiness(input) {
  const checks = [];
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
    validateManifest(input, checks);
    validateApi(input, checks);
    validateProviders(input, checks);
    validateSchema(input, checks);
    validateEvidence(input, platforms, checks);
  }

  const hasBlocked = checks.some((item) => item.status === "blocked");
  const hasPrerequisite = checks.some((item) => item.status === "prerequisite");
  const status = hasBlocked
    ? "blocked"
    : hasPrerequisite
      ? "prerequisites"
      : "ready";
  return Object.freeze({
    status,
    exitCode: EXIT_CODES[status],
    checks: Object.freeze(checks),
  });
}

function usage() {
  console.log(
    "Usage: node scripts/check-release-readiness.mjs --input <value-free-attestation.json>",
  );
}

export function runCli(args = process.argv.slice(2)) {
  if (args[0] === "--") args = args.slice(1);
  if (args.includes("--help") || args.includes("-h")) {
    usage();
    return 0;
  }
  if (args.length !== 2 || args[0] !== "--input" || !args[1]) {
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
  console.log(JSON.stringify(result, null, 2));
  return result.exitCode;
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  process.exitCode = runCli();
}

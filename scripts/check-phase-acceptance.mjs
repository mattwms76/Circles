#!/usr/bin/env node
/** Value-free acceptance evidence. Pending templates never manufacture a pass. No network/env. */
import fs from "node:fs";
import path from "node:path";
import { Buffer } from "node:buffer";
import { createHash } from "node:crypto";
import { pathToFileURL } from "node:url";

export const APP_IDENTITY = Object.freeze({
  name: "Circles",
  scheme: "circles",
  iosBundleIdentifier: "com.circlesapp.circles",
  androidPackage: "com.circlesapp.circles",
  apiPort: 3000,
  metroPort: 8081,
  theme: "light",
});
// Each criterion has one required evidence boundary; fixture evidence cannot close external ones.
export const PHASE_ACCEPTANCE_CRITERIA = Object.freeze(
  [
    [
      "p1.privacy-retention",
      "http_pg",
      "No-successor deletion/live ending/evidence hold rollback",
    ],
    [
      "p1.held-story-media",
      "http_pg",
      "Shared upload remains physically referenced until legitimate purge",
    ],
    [
      "p1.security-order",
      "http_pg",
      "Clock-skew/late login/password commit interruption fail closed",
    ],
    [
      "p1.provider-erasure",
      "provider",
      "Immutable linked subject, outage/retry/receipt, no account recreation",
    ],
    [
      "p1.age-provider",
      "provider",
      "Selected provider pending/correlation/lease retry; immutable DOB",
    ],
    [
      "p1.rollout",
      "schema",
      "Approved backup plus 0060 and all accepted successors applied/verified",
    ],
    [
      "p2.reporting",
      "device",
      "Story/Post shared reason selection and cancellation",
    ],
    [
      "p2.moderation",
      "device",
      "Comment/chat manager Remove and destructive confirmations",
    ],
    [
      "p2.appeals",
      "device",
      "Pending queue and selected-circle/case activity routing",
    ],
    [
      "p3.avatar",
      "device",
      "Picker/upload/save/disposal fenced through actor switch and unmount",
    ],
    [
      "p3.categories",
      "http_pg",
      "Unified canonical category validation and aliases",
    ],
    [
      "p3.owner-controls",
      "device",
      "Settings/eligible handover/retention-aware deletion",
    ],
    [
      "p3.invites",
      "http_pg",
      "Issue/hash/preview/expiry/use bounds/revoke/private approval/no email auto-link",
    ],
    [
      "p3.invite-deep-links",
      "device",
      "circles://invite intent preserved through login/age; explicit acceptance",
    ],
    [
      "p4.typing",
      "device",
      "Producer/bus/eligible recipients/expiry/focus/account fencing",
    ],
    [
      "p4.reactions",
      "device",
      "Four kinds, one actor reaction, counts and error recovery",
    ],
    [
      "p4.write-receipts",
      "http_pg",
      "Post/comment/message commit lost response and revoked-authority reconciliation",
    ],
    [
      "p4.contiguous-read",
      "device",
      "ID gaps/older pages/foreground authorization/read acknowledgement",
    ],
    [
      "p4.outbox",
      "device",
      "Native durable text queue stable IDs/reconnect/retry/discard/account/logout fence",
    ],
    [
      "p4.securestore-limits",
      "device",
      "Locked-device/quota/chunks/backup/uninstall cleanup observations",
    ],
    [
      "p5.schedule",
      "device",
      "Circle-scoped schedule and matching start linkage",
    ],
    [
      "p5.provider-generation",
      "provider",
      "Old delayed cleanup cannot remove replacement participant/room",
    ],
    [
      "p5.expiry-retry",
      "provider",
      "Heartbeat loss/delete outage/independent cleanup deadline and retry",
    ],
    [
      "p5.multi-network",
      "network",
      "Host/viewer different networks; forced relay or SFU reconnect",
    ],
    [
      "p5.native-live",
      "device",
      "Custom signed builds: single host/four-viewer P2P cap/teardown/media",
    ],
    ["p6.spanish", "source", "Complete namespaces and critical coverage gates"],
    [
      "p6.locale-preference",
      "device",
      "Complete-only device matching/registry picker/reset/account fencing",
    ],
    [
      "p6.server-locale",
      "http_pg",
      "Locale propagation/storage and generic privacy-safe notification copy",
    ],
    [
      "p7.all-account-media",
      "http_pg",
      "Actual age/archive/dedicated+legacy keys/original refs/ciphertext roundtrip",
    ],
    [
      "p7.full-current-recovery",
      "schema",
      "Owner-approved full DB+media archive restored into isolated target",
    ],
    [
      "p7.exact-catalog",
      "schema",
      "Exact grants/column grants/RLS/FKs/indexes/routines/sequences/current health successor",
    ],
    [
      "p7.hosting",
      "hosting",
      "Stable HTTPS same-origin/static/API/deep links/trusted ingress/TLS",
    ],
    [
      "p7.supervision",
      "hosting",
      "Persistent manager reboot/child crash/API3000/Metro8081 preserved",
    ],
    [
      "p8.install",
      "source",
      "Frozen install with exact Node22.23.4/pnpm9.12.0",
    ],
    [
      "p8.static-gates",
      "source",
      "TypeScript/zero-warning lint/format/env template/API build",
    ],
    [
      "p8.strict-pg16",
      "http_pg",
      "Current feature SQL/HTTP/migration fixtures on genuine PG16 with cleanup",
    ],
    [
      "p8.strict-pg17",
      "http_pg",
      "Current feature SQL/HTTP/migration fixtures on genuine PG17 with cleanup",
    ],
    [
      "p8.exact-ci",
      "source",
      "Successful exact integrated source CI and all retained regressions",
    ],
    [
      "p8.js-exports",
      "source",
      "Web/iOS/Android JS export, explicitly not native proof",
    ],
    [
      "p8.android-artifact",
      "artifact",
      "Actual signed Android artifact SHA256/identity/provenance/signing record",
    ],
    [
      "p8.ios-artifact",
      "artifact",
      "Actual signed iOS artifact SHA256/identity/provenance/signing record",
    ],
    [
      "p8.device-auth",
      "device",
      "Login/link/recovery/session restore/logout/export/delete actor negatives",
    ],
    [
      "p8.accessibility",
      "device",
      "VoiceOver/TalkBack/font/contrast/focus/keyboard/safe-area/hidden scrollbars",
    ],
    [
      "p8.links",
      "device",
      "Cold/warm/cancelled/invalid links; OAuth and invite; AASA/App Links host verification",
    ],
    [
      "p8.permissions-network",
      "device",
      "Permission refusal/camera/audio/video/reconnect/offline/revocation/teardown",
    ],
    [
      "p8.store-submission",
      "store",
      "Owner-approved signing/enrolment/store submission and actual receipt",
    ],
    [
      "p9.google-protocol",
      "http_pg",
      "OIDC signature/issuer/aud/nonce/PKCE/state/cookie/device proof/collision negatives",
    ],
    [
      "p9.google-provider",
      "provider",
      "Opt-in real Google client/callback/immutable subject and Circles sessions",
    ],
    [
      "p9.google-link-delete",
      "device",
      "Explicit existing-account link proof and one-use deletion proof/account fencing",
    ],
  ].map(([id, boundary, criterion]) =>
    Object.freeze({ id, boundary, criterion }),
  ),
);
const SHA = /^[a-f0-9]{64}$/;
const COMMIT = /^[a-f0-9]{40}$/;
const REF = /^evidence:\/\/[A-Za-z0-9_./-]{1,200}$/;
const exact = (value, keys) =>
  value &&
  typeof value === "object" &&
  !Array.isArray(value) &&
  Object.keys(value).sort().join("|") === [...keys].sort().join("|");
export function buildAcceptanceTemplate() {
  return {
    format: "circles-phases-1-9-acceptance-v1",
    sourceCommit: null,
    sourceTreeSha256: null,
    identity: { ...APP_IDENTITY },
    reviewerRef: null,
    checks: PHASE_ACCEPTANCE_CRITERIA.map((criterion) => ({
      ...criterion,
      status: "pending",
      evidence: null,
    })),
  };
}
export function evaluatePhaseAcceptance(input, { now = Date.now() } = {}) {
  const errors = [];
  const pending = [];
  if (
    !exact(input, [
      "format",
      "sourceCommit",
      "sourceTreeSha256",
      "identity",
      "reviewerRef",
      "checks",
    ]) ||
    input.format !== "circles-phases-1-9-acceptance-v1"
  )
    return {
      status: "failed",
      errors: ["invalid_format"],
      pending: [],
      assurance: "unverified",
    };
  if (
    !COMMIT.test(input.sourceCommit ?? "") ||
    !SHA.test(input.sourceTreeSha256 ?? "") ||
    !REF.test(input.reviewerRef ?? "")
  )
    pending.push("source_and_reviewer_binding");
  if (JSON.stringify(input.identity) !== JSON.stringify(APP_IDENTITY))
    errors.push("identity_drift");
  if (
    !Array.isArray(input.checks) ||
    input.checks.length !== PHASE_ACCEPTANCE_CRITERIA.length
  )
    errors.push("criterion_inventory_drift");
  const items = Array.isArray(input.checks) ? input.checks : [];
  const ids = new Set();
  for (const criterion of PHASE_ACCEPTANCE_CRITERIA) {
    const matches = items.filter((row) => row?.id === criterion.id);
    const item = matches[0];
    if (
      matches.length !== 1 ||
      !exact(item, ["id", "boundary", "criterion", "status", "evidence"]) ||
      item.boundary !== criterion.boundary ||
      item.criterion !== criterion.criterion
    ) {
      errors.push(criterion.id + ":contract");
      continue;
    }
    ids.add(item.id);
    if (item.status === "pending" && item.evidence === null) {
      pending.push(item.id);
      continue;
    }
    if (item.status === "failed") {
      errors.push(item.id + ":failed");
      continue;
    }
    const proof = item.evidence;
    if (
      item.status !== "observed" ||
      !exact(proof, [
        "boundary",
        "sourceCommit",
        "sourceTreeSha256",
        "observedAt",
        "evidenceRef",
        "artifact",
      ])
    ) {
      errors.push(item.id + ":invalid_evidence");
      continue;
    }
    const age = now - Date.parse(proof.observedAt);
    if (
      proof.boundary !== criterion.boundary ||
      proof.sourceCommit !== input.sourceCommit ||
      proof.sourceTreeSha256 !== input.sourceTreeSha256 ||
      !REF.test(proof.evidenceRef ?? "") ||
      !Number.isFinite(age) ||
      age < 0 ||
      age > 48 * 60 * 60 * 1000
    )
      errors.push(item.id + ":stale_or_wrong_boundary");
    if (criterion.boundary === "artifact") {
      if (
        !exact(proof.artifact, [
          "path",
          "sha256",
          "signing",
          "provenanceRef",
          "signingEvidenceRef",
        ]) ||
        !/^[A-Za-z0-9_/-]+\.(?:apk|aab|ipa)$/.test(proof.artifact.path ?? "") ||
        proof.artifact.path
          .split("/")
          .some((p) => p === ".." || p === "." || !p) ||
        proof.artifact.path.startsWith("/") ||
        !SHA.test(proof.artifact.sha256 ?? "") ||
        proof.artifact.signing !== "signed" ||
        !REF.test(proof.artifact.provenanceRef ?? "") ||
        !REF.test(proof.artifact.signingEvidenceRef ?? "")
      )
        errors.push(item.id + ":artifact");
      else if (
        criterion.id.includes("android")
          ? !/\.(?:apk|aab)$/.test(proof.artifact.path)
          : !/\.ipa$/.test(proof.artifact.path)
      )
        errors.push(item.id + ":artifact_platform");
    } else if (proof.artifact !== null)
      errors.push(item.id + ":unexpected_artifact");
  }
  if (ids.size !== items.length) errors.push("duplicate_or_unknown_criteria");
  return {
    status: errors.length
      ? "failed"
      : pending.length
        ? "pending"
        : "owner_attested",
    errors,
    pending,
    assurance: "owner_attestation_not_independent_external_verification",
  };
}
/** Local actual bytes, not a digest-shape claim. Never resolve symlinks or leave the artifact root. */
export function verifyAcceptanceArtifacts(input, artifactRoot) {
  try {
    if (evaluatePhaseAcceptance(input).status !== "owner_attested")
      return false;
    const root = fs.realpathSync(artifactRoot);
    if (
      !fs.lstatSync(artifactRoot).isDirectory() ||
      fs.lstatSync(artifactRoot).isSymbolicLink()
    )
      return false;
    const records = input.checks.filter(
      (item) => item.boundary === "artifact" && item.status === "observed",
    );
    if (records.length !== 2) return false;
    return records.every(({ evidence }) => {
      const artifact = evidence.artifact;
      let current = root;
      for (const component of artifact.path.split("/")) {
        current = path.join(current, component);
        if (fs.lstatSync(current).isSymbolicLink()) return false;
      }
      const stat = fs.statSync(current);
      if (!stat.isFile() || stat.size < 1 || stat.size > 2 * 1024 * 1024 * 1024)
        return false;
      // Streaming-style bounded blocks avoid loading a native artifact into memory.
      const hash = createHash("sha256");
      const buffer = Buffer.alloc(1024 * 1024);
      const fd = fs.openSync(current, "r");
      try {
        let bytes;
        while ((bytes = fs.readSync(fd, buffer, 0, buffer.length, null)) > 0)
          hash.update(buffer.subarray(0, bytes));
      } finally {
        fs.closeSync(fd);
        buffer.fill(0);
      }
      return hash.digest("hex") === artifact.sha256;
    });
  } catch {
    return false;
  }
}
export function runPhaseAcceptanceCli(argv = process.argv.slice(2)) {
  try {
    if (argv.length === 1 && argv[0] === "--template") {
      process.stdout.write(
        JSON.stringify(buildAcceptanceTemplate(), null, 2) + "\n",
      );
      return 0;
    }
    if (
      ![2, 4].includes(argv.length) ||
      argv[0] !== "--input" ||
      (argv.length === 4 && argv[2] !== "--artifacts-dir")
    )
      throw new Error("invalid_arguments");
    const stat = fs.lstatSync(argv[1]);
    if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 1024 * 1024)
      throw new Error("invalid_input");
    const input = JSON.parse(fs.readFileSync(argv[1], "utf8"));
    const result = evaluatePhaseAcceptance(input);
    const artifactBytesVerified =
      argv.length === 4 &&
      result.status === "owner_attested" &&
      verifyAcceptanceArtifacts(input, argv[3]);
    process.stdout.write(
      JSON.stringify({
        ...result,
        artifactBytesVerified,
        providerDeviceStoreIndependentlyVerified: false,
      }) + "\n",
    );
    return result.status === "failed"
      ? 1
      : result.status !== "owner_attested" || !artifactBytesVerified
        ? 2
        : 0;
  } catch {
    process.stderr.write("phase_acceptance_invalid\n");
    return 1;
  }
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href
)
  process.exitCode = runPhaseAcceptanceCli();

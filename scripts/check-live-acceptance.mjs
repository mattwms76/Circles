#!/usr/bin/env node
/** Validates supplied observation artifacts only. It cannot call a provider, log in, or run a device. */
import { createHash } from "node:crypto";
import { lstatSync, readFileSync, realpathSync } from "node:fs";
import { dirname, isAbsolute, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const PROVIDER_SCENARIOS = [
  "delayed-old-leave",
  "snapshot-list-replacement",
  "host-generation-replacement",
  "revoked-viewer",
  "heartbeat-loss",
  "failed-delete-retry",
  "udp-blocked-relay",
];
export const DEVICE_SCENARIOS = [
  "circle-schedule-start-cancel",
  "permission-denial",
  "background-stop-rejoin",
  "account-replacement",
  "logout-revocation",
  "network-reconnect",
  "host-only-p2p-cap",
];
const fail = (message) => {
  throw new Error(message);
};
const object = (value) =>
  value && typeof value === "object" && !Array.isArray(value);
const nonnegative = (value) => Number.isSafeInteger(value) && value >= 0;
const identity = (value) => {
  const match =
    typeof value === "string" &&
    /^circles-(host|viewer)-([1-9]\d{0,9})-([1-9]\d{0,9})-([1-9]\d{0,9})$/.exec(
      value,
    );
  if (!match || match.slice(2).some((part) => Number(part) > 2_147_483_647))
    fail("Invalid generation-specific provider identity.");
  return {
    role: match[1],
    streamId: Number(match[2]),
    actorId: Number(match[3]),
    generation: Number(match[4]),
  };
};
const sameSubjectReplacement = (oldValue, newValue) => {
  const old = identity(oldValue);
  const next = identity(newValue);
  if (
    old.role !== next.role ||
    old.actorId !== next.actorId ||
    old.streamId !== next.streamId ||
    old.generation >= next.generation
  )
    fail(
      "Replacement evidence does not identify the same subject and a newer generation.",
    );
};

export function validateLiveAcceptance(value) {
  if (
    !object(value) ||
    value.version !== 1 ||
    !["provider-network", "native-live"].includes(value.kind)
  )
    fail("Unsupported live evidence contract.");
  if (
    value.observed !== true ||
    value.fixture?.production !== false ||
    value.fixture?.ownerAuthorized !== true ||
    value.fixture?.syntheticAccounts !== true
  )
    fail(
      "Only explicitly observed owner-authorized isolated fixture evidence is accepted.",
    );
  if (
    !/^[a-f0-9]{40}$/.test(value.sourceTree ?? "") ||
    !/^[a-f0-9]{64}$/.test(value.buildSha256 ?? "")
  )
    fail("Exact source tree and artifact digest are required.");
  if (
    !Array.isArray(value.artifacts) ||
    value.artifacts.length < 1 ||
    value.artifacts.length > 100 ||
    value.artifacts.some(
      (item) =>
        !object(item) ||
        typeof item.path !== "string" ||
        isAbsolute(item.path) ||
        item.path.includes("\\") ||
        item.path
          .split("/")
          .some((part) => !part || part === "." || part === "..") ||
        !/^[a-f0-9]{64}$/.test(item.sha256 ?? ""),
    )
  )
    fail("Bounded relative artifact paths and SHA-256 digests are required.");
  if (
    new Set(value.artifacts.map((item) => item.path)).size !==
    value.artifacts.length
  )
    fail("Duplicate evidence artifacts.");
  const names =
    value.kind === "provider-network" ? PROVIDER_SCENARIOS : DEVICE_SCENARIOS;
  if (
    !Array.isArray(value.scenarios) ||
    value.scenarios.length !== names.length ||
    new Set(value.scenarios.map((item) => item?.name)).size !== names.length
  )
    fail("Every live acceptance scenario must be supplied exactly once.");
  if (
    value.kind === "provider-network" &&
    (value.fixture.provider !== "livekit" ||
      ![16, 17].includes(value.fixture.postgresMajor) ||
      typeof value.fixture.providerVersion !== "string" ||
      !value.fixture.providerVersion.trim())
  )
    fail("Provider version and PostgreSQL fixture major are required.");
  if (
    value.kind === "native-live" &&
    (!["ios", "android"].includes(value.device?.platform) ||
      value.device?.physical !== true ||
      !["custom-development", "signed-release"].includes(
        value.device?.buildKind,
      ) ||
      typeof value.device?.osVersion !== "string" ||
      !value.device.osVersion.trim())
  )
    fail(
      "A physical custom/signed iOS or Android build is required; Expo Go and JS exports are not device proof.",
    );
  for (const name of names) {
    const row = value.scenarios.find((item) => item?.name === name);
    const start = Date.parse(row?.startedAt);
    const end = Date.parse(row?.endedAt);
    if (
      !row ||
      row.status !== "observed-pass" ||
      !Number.isFinite(start) ||
      !Number.isFinite(end) ||
      end < start ||
      !object(row.observations) ||
      !Array.isArray(row.artifacts) ||
      !row.artifacts.length ||
      row.artifacts.some(
        (path) => !value.artifacts.some((item) => item.path === path),
      )
    )
      fail(`Missing measured observations or artifacts: ${name}.`);
    const o = row.observations;
    if (["delayed-old-leave", "snapshot-list-replacement"].includes(name)) {
      sameSubjectReplacement(o.oldIdentity, o.replacementIdentity);
      if (
        o.oldRemoved !== true ||
        o.replacementStillConnected !== true ||
        o.cleanupUsedCapturedIdentity !== true
      )
        fail("Old-generation cleanup must preserve the observed replacement.");
    } else if (name === "host-generation-replacement") {
      sameSubjectReplacement(o.oldIdentity, o.replacementIdentity);
      if (
        identity(o.oldIdentity).role !== "host" ||
        o.oldRoomClosed !== true ||
        o.newRoomConnected !== true ||
        o.viewerRejoinedByCurrentAuthority !== true ||
        o.hostPublishers !== 1 ||
        o.viewerPublishers !== 0
      )
        fail(
          "Host replacement room and single-publisher evidence is incomplete.",
        );
    } else if (["revoked-viewer", "heartbeat-loss"].includes(name)) {
      identity(o.removedIdentity);
      if (
        o.applicationDenied !== true ||
        o.providerDisconnected !== true ||
        !nonnegative(o.removalMs) ||
        o.removalMs > 90_000
      )
        fail(
          "Healthy-provider revocation must be observed within the 90-second acceptance budget.",
        );
    } else if (name === "failed-delete-retry") {
      if (
        o.failureObserved !== true ||
        o.pendingJobObserved !== true ||
        o.retryAfterRecoveryObserved !== true ||
        o.roomAbsentAfterRetry !== true ||
        !nonnegative(o.recoveryToCleanupMs) ||
        o.recoveryToCleanupMs > 3_615_000
      )
        fail("Durable provider cleanup recovery evidence is incomplete.");
    } else if (name === "udp-blocked-relay") {
      if (
        o.udpBlocked !== true ||
        o.mediaConnected !== true ||
        !["tcp", "tls"].includes(o.relayProtocol) ||
        o.selectedCandidateType !== "relay"
      )
        fail("A real blocked-UDP relay media path must be observed.");
    } else if (name === "circle-schedule-start-cancel") {
      if (
        o.circleScopePersisted !== true ||
        o.exactScheduleLinked !== true ||
        o.cancelConfirmed !== true ||
        o.cancelledReminderSuppressed !== true ||
        o.automaticPublish !== false
      )
        fail(
          "Native exact scheduling and explicit cancellation evidence is incomplete.",
        );
    } else if (name === "permission-denial") {
      if (
        o.denialObserved !== true ||
        o.publishedTracks !== 0 ||
        o.retryExplicit !== true
      )
        fail("Native permission denial must publish no tracks.");
    } else if (name === "background-stop-rejoin") {
      if (
        o.cameraStopped !== true ||
        o.microphoneStopped !== true ||
        o.audioSessionReleased !== true ||
        o.rejoinExplicit !== true ||
        o.oldCleanupDidNotStopReplacement !== true
      )
        fail("Native capture and audio teardown evidence is incomplete.");
    } else if (name === "account-replacement") {
      if (
        o.oldNavigationSuppressed !== true ||
        o.oldDraftNotAdopted !== true ||
        o.oldMutationNotSentAsReplacement !== true
      )
        fail("Native account ownership evidence is incomplete.");
    } else if (name === "logout-revocation") {
      if (
        o.oldCredentialDenied !== true ||
        o.providerDisconnected !== true ||
        o.localCaptureStopped !== true
      )
        fail("Authenticated logout plus provider teardown must be observed.");
    } else if (name === "network-reconnect") {
      if (
        o.wifiToCellularObserved !== true ||
        o.reconnectObserved !== true ||
        o.generationsFenced !== true ||
        o.finalTeardownObserved !== true
      )
        fail("Real-device network transition evidence is incomplete.");
    } else if (name === "host-only-p2p-cap") {
      if (
        o.hostPublishers !== 1 ||
        o.viewerPublishers !== 0 ||
        o.admittedViewers !== 4 ||
        o.fifthViewerRejected !== true ||
        o.transport !== "p2p"
      )
        fail(
          "Intentional host-only four-viewer P2P limits must remain enforced.",
        );
    }
  }
  return {
    kind: value.kind,
    sourceTree: value.sourceTree,
    scenarioCount: names.length,
    artifactCount: value.artifacts.length,
  };
}

export function verifyLiveAcceptanceArtifacts(value, root) {
  const base = realpathSync(root);
  for (const artifact of value.artifacts) {
    const path = resolve(base, artifact.path);
    const info = lstatSync(path);
    const actual = realpathSync(path);
    if (
      info.isSymbolicLink() ||
      !info.isFile() ||
      relative(base, actual).startsWith("..") ||
      info.size > 100 * 1024 * 1024
    )
      fail("Evidence artifact is not a bounded local owned file.");
    const digest = createHash("sha256")
      .update(readFileSync(path))
      .digest("hex");
    if (digest !== artifact.sha256) fail("Evidence artifact digest mismatch.");
  }
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  try {
    if (process.argv.length !== 3)
      fail(
        "Usage: node scripts/check-live-acceptance.mjs <local-evidence.json>. No network or provider calls are made.",
      );
    const path = resolve(process.argv[2]);
    if (lstatSync(path).size > 1_000_000)
      fail("Evidence manifest exceeds the contract bound.");
    const value = JSON.parse(readFileSync(path, "utf8"));
    const summary = validateLiveAcceptance(value);
    verifyLiveAcceptanceArtifacts(value, dirname(path));
    console.log(
      JSON.stringify({
        contractValidated: true,
        ...summary,
        observationAuthenticity:
          "operator-attested-not-independently-established",
      }),
    );
  } catch (error) {
    console.error(
      error instanceof Error
        ? error.message
        : "Live acceptance validation failed.",
    );
    process.exitCode = 1;
  }
}

import { createHash } from "node:crypto";
import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  DEVICE_SCENARIOS,
  PROVIDER_SCENARIOS,
  validateLiveAcceptance,
  verifyLiveAcceptanceArtifacts,
} from "../scripts/check-live-acceptance.mjs";

/** Synthetic contract input only. It is not saved as a provider/device acceptance report. */
function example(
  kind: "provider-network" | "native-live" = "provider-network",
) {
  const observations: Record<string, Record<string, unknown>> = {
    "delayed-old-leave": {
      oldIdentity: "circles-viewer-7-3-1",
      replacementIdentity: "circles-viewer-7-3-2",
      oldRemoved: true,
      replacementStillConnected: true,
      cleanupUsedCapturedIdentity: true,
    },
    "snapshot-list-replacement": {
      oldIdentity: "circles-viewer-7-3-1",
      replacementIdentity: "circles-viewer-7-3-2",
      oldRemoved: true,
      replacementStillConnected: true,
      cleanupUsedCapturedIdentity: true,
    },
    "host-generation-replacement": {
      oldIdentity: "circles-host-7-1-1",
      replacementIdentity: "circles-host-7-1-2",
      oldRoomClosed: true,
      newRoomConnected: true,
      viewerRejoinedByCurrentAuthority: true,
      hostPublishers: 1,
      viewerPublishers: 0,
    },
    "revoked-viewer": {
      removedIdentity: "circles-viewer-7-3-1",
      applicationDenied: true,
      providerDisconnected: true,
      removalMs: 15_000,
    },
    "heartbeat-loss": {
      removedIdentity: "circles-host-7-1-1",
      applicationDenied: true,
      providerDisconnected: true,
      removalMs: 60_000,
    },
    "failed-delete-retry": {
      failureObserved: true,
      pendingJobObserved: true,
      retryAfterRecoveryObserved: true,
      roomAbsentAfterRetry: true,
      recoveryToCleanupMs: 20_000,
    },
    "udp-blocked-relay": {
      udpBlocked: true,
      mediaConnected: true,
      relayProtocol: "tls",
      selectedCandidateType: "relay",
    },
    "circle-schedule-start-cancel": {
      circleScopePersisted: true,
      exactScheduleLinked: true,
      cancelConfirmed: true,
      cancelledReminderSuppressed: true,
      automaticPublish: false,
    },
    "permission-denial": {
      denialObserved: true,
      publishedTracks: 0,
      retryExplicit: true,
    },
    "background-stop-rejoin": {
      cameraStopped: true,
      microphoneStopped: true,
      audioSessionReleased: true,
      rejoinExplicit: true,
      oldCleanupDidNotStopReplacement: true,
    },
    "account-replacement": {
      oldNavigationSuppressed: true,
      oldDraftNotAdopted: true,
      oldMutationNotSentAsReplacement: true,
    },
    "logout-revocation": {
      oldCredentialDenied: true,
      providerDisconnected: true,
      localCaptureStopped: true,
    },
    "network-reconnect": {
      wifiToCellularObserved: true,
      reconnectObserved: true,
      generationsFenced: true,
      finalTeardownObserved: true,
    },
    "host-only-p2p-cap": {
      hostPublishers: 1,
      viewerPublishers: 0,
      admittedViewers: 4,
      fifthViewerRejected: true,
      transport: "p2p",
    },
  };
  return {
    version: 1,
    kind,
    observed: true,
    sourceTree: "a".repeat(40),
    buildSha256: "b".repeat(64),
    fixture: {
      production: false,
      ownerAuthorized: true,
      syntheticAccounts: true,
      provider: "livekit",
      providerVersion: "synthetic-fixture",
      postgresMajor: 17,
    },
    device: {
      platform: "ios",
      physical: true,
      buildKind: "custom-development",
      osVersion: "synthetic",
    },
    artifacts: [{ path: "synthetic.txt", sha256: "c".repeat(64) }],
    scenarios: (kind === "provider-network"
      ? PROVIDER_SCENARIOS
      : DEVICE_SCENARIOS
    ).map((name: string) => ({
      name,
      status: "observed-pass",
      startedAt: "2030-01-01T00:00:00Z",
      endedAt: "2030-01-01T00:01:00Z",
      artifacts: ["synthetic.txt"],
      observations: observations[name],
    })),
  };
}

describe("optional live acceptance contract validation (synthetic only)", () => {
  it("requires all measured scenarios and distinguishes provider from native contracts", () => {
    expect(validateLiveAcceptance(example()).scenarioCount).toBe(7);
    expect(validateLiveAcceptance(example("native-live")).kind).toBe(
      "native-live",
    );
    const value = example();
    value.scenarios.pop();
    expect(() => validateLiveAcceptance(value)).toThrow("exactly once");
  });
  it("rejects pending, production, unsigned/Expo-Go and malformed source evidence", () => {
    const pending = example();
    pending.observed = false;
    expect(() => validateLiveAcceptance(pending)).toThrow("observed");
    const production = example();
    production.fixture.production = true;
    expect(() => validateLiveAcceptance(production)).toThrow("isolated");
    const expoGo = example("native-live");
    expoGo.device.buildKind = "expo-go";
    expect(() => validateLiveAcceptance(expoGo)).toThrow("physical");
    const source = example();
    source.sourceTree = "unknown";
    expect(() => validateLiveAcceptance(source)).toThrow("Exact source");
  });
  it("rejects stale/wrong replacement identities and a disconnected current replacement", () => {
    for (const patch of [
      { replacementIdentity: "circles-viewer-7-3-1" },
      { replacementIdentity: "circles-viewer-7-4-2" },
      { replacementStillConnected: false },
    ]) {
      const value = example();
      Object.assign(value.scenarios[0]!.observations, patch);
      expect(() => validateLiveAcceptance(value)).toThrow();
    }
  });
  it("refuses exceeded cleanup deadlines and STUN-only/UDP media evidence", () => {
    const overdue = example();
    overdue.scenarios[3]!.observations.removalMs = 90_001;
    expect(() => validateLiveAcceptance(overdue)).toThrow("budget");
    const relay = example();
    relay.scenarios[6]!.observations.selectedCandidateType = "host";
    expect(() => validateLiveAcceptance(relay)).toThrow("relay");
  });
  it("requires no viewer publication and exactly four P2P viewers", () => {
    const value = example("native-live");
    value.scenarios[6]!.observations.viewerPublishers = 1;
    expect(() => validateLiveAcceptance(value)).toThrow("P2P");
  });
  it("checks local artifact hashes and rejects symlink/path escape evidence", () => {
    const root = mkdtempSync(join(tmpdir(), "circles-live-contract-"));
    try {
      const value = example();
      const bytes = Buffer.from(
        "Synthetic contract artifact; not provider/device evidence.\n",
      );
      writeFileSync(join(root, "synthetic.txt"), bytes);
      value.artifacts[0]!.sha256 = createHash("sha256")
        .update(bytes)
        .digest("hex");
      expect(() => verifyLiveAcceptanceArtifacts(value, root)).not.toThrow();
      value.artifacts[0]!.sha256 = "0".repeat(64);
      expect(() => verifyLiveAcceptanceArtifacts(value, root)).toThrow(
        "digest",
      );
      symlinkSync(join(root, "synthetic.txt"), join(root, "link.txt"));
      value.artifacts[0]!.path = "link.txt";
      expect(() => verifyLiveAcceptanceArtifacts(value, root)).toThrow(
        "owned file",
      );
      value.artifacts[0]!.path = "../escape.txt";
      expect(() => validateLiveAcceptance(value)).toThrow("relative");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

import { describe, expect, it } from "vitest";
import {
  EXIT_CODES,
  evaluateReleaseReadiness,
  isProductionApiOrigin,
  currentSchemaRequirementsSha256,
} from "../scripts/check-release-readiness.mjs";

function passedChecklist(checks: string[]) {
  return {
    status: "passed",
    source: "real",
    evidenceRef: "evidence://release-review/record-001",
    checks: Object.fromEntries(checks.map((name) => [name, true])),
  };
}

function readyStoreInput() {
  return {
    target: "store",
    requiredPlatforms: ["android", "ios"],
    manifest: {
      appConfig: true,
      scheme: true,
      nativeIds: true,
      easProfile: "store",
      nativeWebRtc: { required: true, configPlugin: true },
    },
    api: {
      dockerfile: true,
      frozenLockfile: true,
      buildWithoutRuntimeCredentials: true,
      runsAsNonRoot: true,
      port: 3000,
      healthPath: "/api/ready",
      productionOrigin: "https://api.circles.example",
    },
    requiredProviders: [
      { name: "oauth", secrets: [] },
      { name: "database", secrets: ["SUPABASE_DATABASE_URL"] },
      { name: "forge-api", secrets: ["CIRCLES_STORAGE_SECRET"] },
      { name: "session-signing", secrets: ["CIRCLES_SESSION_SECRET"] },
      {
        name: "turn-relay",
        secrets: ["TURN_SERVER_URLS", "TURN_SHARED_SECRET"],
      },
    ],
    providers: {
      oauth: { configured: true, secrets: {} },
      "forge-api": {
        configured: true,
        secrets: { CIRCLES_STORAGE_SECRET: true },
      },
      "turn-relay": {
        configured: true,
        secrets: { TURN_SERVER_URLS: true, TURN_SHARED_SECRET: true },
      },
      database: {
        configured: true,
        secrets: { SUPABASE_DATABASE_URL: true },
      },
      "session-signing": {
        configured: true,
        secrets: { CIRCLES_SESSION_SECRET: true },
      },
    },
    live: { enabled: true },
    schema: {
      catalogCheck: "passed",
      requirementsSha256: currentSchemaRequirementsSha256(),
    },
    evidence: {
      claims: { signedBuild: true },
      apiContainer: { status: "passed", source: "real" },
      apiHealth: { status: "passed", source: "real" },
      accountFlows: passedChecklist([
        "existingAccountSignIn",
        "firstTimeAccountCreation",
        "durableSessionRestore",
        "logoutRevocation",
        "accountRecovery",
      ]),
      encryptedBackup: passedChecklist([
        "encryptedArtifact",
        "checksumsVerified",
        "scopeReviewed",
      ]),
      isolatedRestore: passedChecklist([
        "isolatedTarget",
        "dataIntegrityVerified",
        "noProductionWrites",
      ]),
      liveRelay: passedChecklist([
        "turnCredentials",
        "forcedRelayMedia",
        "hostViewerDifferentNetworks",
        "iosPhysicalDevice",
        "androidPhysicalDevice",
      ]),
      nativeBuilds: {
        android: {
          status: "passed",
          source: "real",
          signing: "signed",
          artifactSha256: "a".repeat(64),
          provenanceRef: "evidence://build/android",
          signingEvidenceRef: "evidence://sign/android",
        },
        ios: {
          status: "passed",
          source: "real",
          signing: "signed",
          artifactSha256: "b".repeat(64),
          provenanceRef: "evidence://build/ios",
          signingEvidenceRef: "evidence://sign/ios",
        },
      },
      devices: {
        android: {
          ...passedChecklist([
            "nativeModule",
            "login",
            "deepLink",
            "secureStore",
            "privateReads",
            "camera",
            "microphone",
            "hostViewer",
            "teardown",
          ]),
          physicalDevice: true,
        },
        ios: {
          ...passedChecklist([
            "nativeModule",
            "login",
            "deepLink",
            "secureStore",
            "privateReads",
            "camera",
            "microphone",
            "hostViewer",
            "teardown",
          ]),
          physicalDevice: true,
        },
      },
    },
  };
}

describe("release readiness", () => {
  it("separates manifest, API, provider, and real-evidence confirmations", () => {
    const result = evaluateReleaseReadiness(readyStoreInput());

    expect(result.status).toBe("ready");
    expect(result.exitCode).toBe(EXIT_CODES.ready);
    expect(result.live.availability).toBe("available");
    expect(
      result.checks.filter((item) => item.area === "manifest"),
    ).not.toHaveLength(0);
    expect(
      result.checks.filter((item) => item.area === "api"),
    ).not.toHaveLength(0);
    expect(
      result.checks.filter((item) => item.area === "providers"),
    ).not.toHaveLength(0);
    expect(
      result.checks.filter((item) => item.area === "evidence"),
    ).not.toHaveLength(0);
  });

  it("blocks a missing core provider declaration even when Live evidence is complete", () => {
    const input = readyStoreInput();
    input.requiredProviders = input.requiredProviders.filter(
      (entry) => entry.name !== "database",
    );

    const result = evaluateReleaseReadiness(input);
    expect(result.coreStatus).toBe("blocked");
    expect(result.live.status).toBe("ready");
    expect(result.live.availability).toBe("unavailable");
    expect(result.checks).toContainEqual(
      expect.objectContaining({
        id: "providers.database.contract",
        status: "blocked",
      }),
    );
  });

  it("blocks an explicitly requested Live release when relay configuration is missing", () => {
    const input = readyStoreInput();
    input.requiredProviders = input.requiredProviders.filter(
      (entry) => entry.name !== "turn-relay",
    );
    const result = evaluateReleaseReadiness(input);
    expect(result.status).toBe("blocked");
    expect(result.coreStatus).toBe("ready");
    expect(result.live.availability).toBe("unavailable");
    expect(result.live.checks).toContainEqual(
      expect.objectContaining({
        id: "providers.turn-relay.contract",
        status: "blocked",
      }),
    );
  });

  it("keeps a release unproven when real relay verification is only synthetic", () => {
    const input = readyStoreInput();
    input.evidence.liveRelay = {
      ...input.evidence.liveRelay,
      source: "synthetic",
    };
    const result = evaluateReleaseReadiness(input);
    expect(result.status).toBe("prerequisites");
    expect(result.coreStatus).toBe("ready");
    expect(result.live.status).toBe("prerequisites");
    expect(result.live.checks).toContainEqual(
      expect.objectContaining({
        id: "evidence.live-network",
        status: "prerequisite",
      }),
    );
  });

  it("ships the core app with Live explicitly disabled and no TURN provider", () => {
    const input = readyStoreInput();
    input.live.enabled = false;
    input.requiredProviders = input.requiredProviders.filter(
      (entry) => entry.name !== "turn-relay",
    );
    input.evidence.liveRelay.status = "not_run";
    const devices = [
      input.evidence.devices.android,
      input.evidence.devices.ios,
    ];
    for (const device of devices) {
      device.checks.camera = false;
      device.checks.microphone = false;
      device.checks.hostViewer = false;
      device.checks.teardown = false;
    }

    const result = evaluateReleaseReadiness(input);
    expect(result.status).toBe("ready");
    expect(result.coreStatus).toBe("ready");
    expect(result.live).toMatchObject({
      enabled: false,
      status: "disabled",
      availability: "unavailable",
    });
  });

  it("keeps camera, host/viewer, and teardown failures in the optional Live lane", () => {
    const input = readyStoreInput();
    input.evidence.devices.android.checks.hostViewer = false;

    const result = evaluateReleaseReadiness(input);
    expect(result.coreStatus).toBe("ready");
    expect(result.status).toBe("prerequisites");
    expect(result.live.status).toBe("prerequisites");
    expect(result.live.availability).toBe("unavailable");
    expect(result.live.checks).toContainEqual(
      expect.objectContaining({
        id: "evidence.live-device.android.hostViewer",
        status: "prerequisite",
      }),
    );
  });

  it("does not report Live available while core release readiness is blocked", () => {
    const input = readyStoreInput();
    input.api.port = 80;

    const result = evaluateReleaseReadiness(input);
    expect(result.coreStatus).toBe("blocked");
    expect(result.live.status).toBe("ready");
    expect(result.live.availability).toBe("unavailable");
  });

  it("requires real account flows, encrypted backup, and an isolated restore", () => {
    const input = readyStoreInput();
    input.evidence.accountFlows.checks.accountRecovery = false;
    input.evidence.encryptedBackup.checks.encryptedArtifact = false;
    input.evidence.isolatedRestore.checks.noProductionWrites = false;

    const result = evaluateReleaseReadiness(input);
    expect(result.status).toBe("prerequisites");
    expect(result.checks).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: "evidence.account-flows.accountRecovery",
        }),
        expect.objectContaining({
          id: "evidence.encrypted-backup.encryptedArtifact",
        }),
        expect.objectContaining({
          id: "evidence.isolated-restore.noProductionWrites",
        }),
      ]),
    );
    expect(result.live.status).toBe("ready");
    expect(result.live.availability).toBe("unavailable");
  });

  it("rejects Preview-only public API origins for store releases", () => {
    const input = readyStoreInput();
    input.api.productionOrigin = "https://3000-session.example.test";

    const result = evaluateReleaseReadiness(input);
    expect(result.status).toBe("blocked");
    expect(result.checks).toContainEqual(
      expect.objectContaining({
        id: "api.production-origin",
        status: "blocked",
      }),
    );
  });

  it("blocks release configuration when a required provider secret is not attested", () => {
    const input = readyStoreInput();
    input.providers["session-signing"].secrets.CIRCLES_SESSION_SECRET = false;

    const result = evaluateReleaseReadiness(input);
    expect(result.status).toBe("blocked");
    expect(result.checks).toContainEqual(
      expect.objectContaining({
        id: "providers.session-signing.secret.CIRCLES_SESSION_SECRET",
        status: "blocked",
      }),
    );
  });

  it("keeps static configuration short of readiness until real build and device proof exists", () => {
    const input = readyStoreInput();
    input.evidence.nativeBuilds.android = {
      ...input.evidence.nativeBuilds.android,
      source: "synthetic",
    };

    const result = evaluateReleaseReadiness(input);
    expect(result.status).toBe("prerequisites");
    expect(result.exitCode).toBe(EXIT_CODES.prerequisites);
    expect(result.checks).toContainEqual(
      expect.objectContaining({
        id: "evidence.native-build.android",
        status: "prerequisite",
      }),
    );
  });

  it("never accepts an unsigned bundle as a signed store build", () => {
    const input = readyStoreInput();
    input.evidence.nativeBuilds.ios.signing = "unsigned";

    const result = evaluateReleaseReadiness(input);
    expect(result.status).toBe("blocked");
    expect(result.checks).toContainEqual(
      expect.objectContaining({
        id: "evidence.native-build-signing.ios",
        status: "blocked",
      }),
    );
  });

  it("requires a standalone native preview when native WebRTC is in scope", () => {
    const input = readyStoreInput();
    const previewInput = {
      ...input,
      target: "internal-preview",
      manifest: {
        ...input.manifest,
        easProfile: "preview",
        previewSurface: "expo-go",
      },
    };

    const result = evaluateReleaseReadiness(previewInput);
    expect(result.status).toBe("blocked");
    expect(result.live.checks).toContainEqual(
      expect.objectContaining({
        id: "manifest.preview-surface",
        status: "blocked",
      }),
    );
  });

  it("recognizes stable HTTPS origins without contacting them", () => {
    expect(isProductionApiOrigin("https://api.circles.example")).toBe(true);
    expect(isProductionApiOrigin("http://api.circles.example")).toBe(false);
    expect(isProductionApiOrigin("https://localhost:3000")).toBe(false);
    expect(isProductionApiOrigin("https://preview.exp.direct")).toBe(false);
  });

  it("blocks a release without a schema attestation, with a failed catalog check, or with a stale hash", () => {
    const missing = readyStoreInput() as Record<string, unknown>;
    delete missing.schema;
    expect(evaluateReleaseReadiness(missing).status).toBe("blocked");
    expect(evaluateReleaseReadiness(missing).checks).toContainEqual(
      expect.objectContaining({ id: "schema", status: "blocked" }),
    );

    const failed = readyStoreInput();
    failed.schema = {
      catalogCheck: "blocked",
      requirementsSha256: currentSchemaRequirementsSha256(),
    };
    expect(evaluateReleaseReadiness(failed).status).toBe("blocked");

    const stale = readyStoreInput();
    stale.schema = {
      catalogCheck: "passed",
      requirementsSha256: "0".repeat(64),
    };
    expect(evaluateReleaseReadiness(stale).checks).toContainEqual(
      expect.objectContaining({
        id: "schema.requirementsSha256",
        status: "blocked",
      }),
    );
  });
});

describe("LiveKit SFU release attestation", () => {
  const LIVEKIT_SECRETS = [
    "LIVEKIT_URL",
    "LIVEKIT_API_KEY",
    "LIVEKIT_API_SECRET",
  ];

  function readySfuInput() {
    const base = readyStoreInput();
    return {
      ...base,
      requiredProviders: [
        ...base.requiredProviders.filter(
          (entry) => entry.name !== "turn-relay",
        ),
        { name: "livekit-sfu", secrets: LIVEKIT_SECRETS },
      ],
      providers: {
        ...base.providers,
        "livekit-sfu": {
          configured: true,
          secrets: Object.fromEntries(
            LIVEKIT_SECRETS.map((name) => [name, true]),
          ),
        },
      },
      live: { enabled: true, transport: "sfu" },
      evidence: {
        ...base.evidence,
        liveRelay: { status: "not_run" },
        liveSfu: passedChecklist([
          "sfuTokens",
          "subscribeOnlyViewers",
          "adaptiveSimulcast",
          "reconnect",
          "hostViewerDifferentNetworks",
          "iosPhysicalDevice",
          "androidPhysicalDevice",
        ]),
      },
    };
  }

  it("accepts an SFU release without a TURN relay provider", () => {
    const result = evaluateReleaseReadiness(readySfuInput());
    expect(result.live.status).toBe("ready");
    expect(result.status).toBe("ready");
  });

  it("blocks SFU activation without LiveKit secrets or real SFU evidence", () => {
    const missingSecret = readySfuInput();
    missingSecret.providers["livekit-sfu"].secrets = {
      LIVEKIT_URL: true,
      LIVEKIT_API_KEY: true,
    } as never;
    expect(evaluateReleaseReadiness(missingSecret).live.checks).toContainEqual(
      expect.objectContaining({
        id: "providers.livekit-sfu.secret.LIVEKIT_API_SECRET",
        status: "blocked",
      }),
    );

    const synthetic = readySfuInput();
    synthetic.evidence.liveSfu.source = "synthetic";
    const result = evaluateReleaseReadiness(synthetic);
    expect(result.live.status).not.toBe("ready");
    expect(result.live.checks).toContainEqual(
      expect.objectContaining({
        id: "evidence.live-sfu",
        status: "prerequisite",
      }),
    );
  });

  it("rejects an unknown media transport", () => {
    const input = readySfuInput();
    input.live.transport = "mesh";
    expect(evaluateReleaseReadiness(input).live.checks).toContainEqual(
      expect.objectContaining({ id: "live.transport", status: "blocked" }),
    );
  });

  it("lets P2P use managed Cloudflare TURN instead of coturn", () => {
    const base = readyStoreInput();
    const names = ["CLOUDFLARE_TURN_KEY_ID", "CLOUDFLARE_TURN_KEY_API_TOKEN"];
    const result = evaluateReleaseReadiness({
      ...base,
      requiredProviders: base.requiredProviders.map((entry) =>
        entry.name === "turn-relay"
          ? { name: "turn-relay", secrets: names }
          : entry,
      ),
      providers: {
        ...base.providers,
        "turn-relay": {
          configured: true,
          secrets: Object.fromEntries(names.map((name) => [name, true])),
        },
      },
    });
    expect(result.live.status).toBe("ready");
  });
});

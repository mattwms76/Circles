import { describe, expect, it } from "vitest";
import {
  evaluateReleaseReadiness,
  isProductionApiOrigin,
} from "../scripts/check-release-readiness.mjs";

const localOrigins = [
  "https://127.0.0.0",
  "https://127.0.0.1",
  "https://127.0.0.2:3000",
  "https://127.255.255.255",
  "https://0.0.0.0",
  "https://[::1]",
  "https://[::1]:3000",
  "https://[::]",
  "https://[::]:3000",
  "https://[::ffff:7f00:1]",
  "https://[::ffff:7fff:ffff]",
  "https://[::ffff:0:0]",
  "https://[::7f00:2]",
  "https://localhost",
  "https://localhost.",
  "https://a.localhost.",
  "https://preview.example.test.",
];
const noncanonicalLocalOrigins = [
  "https://127.1",
  "https://2130706433",
  "https://0x7f000002",
  "https://0177.0.0.2",
  "https://[0:0:0:0:0:0:0:1]",
  "https://[0000:0000:0000:0000:0000:0000:0000:0000]",
  "https://[::ffff:127.0.0.2]",
  "https://[::ffff:0.0.0.0]",
];
function attestation(productionOrigin: string) {
  // These are deliberately synthetic operator inputs claiming "real" evidence,
  // testing only validator behavior, never actual release/device/provider proof.
  const passed = { status: "passed", source: "real" };
  const passedChecklist = (names: string[]) => ({
    ...passed,
    evidenceRef: "evidence://test/release-checklist",
    checks: Object.fromEntries(names.map((name) => [name, true])),
  });
  return {
    target: "store",
    requiredPlatforms: ["ios", "android"],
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
      productionOrigin,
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
      database: {
        configured: true,
        secrets: { SUPABASE_DATABASE_URL: true },
      },
      "forge-api": {
        configured: true,
        secrets: { CIRCLES_STORAGE_SECRET: true },
      },
      "session-signing": {
        configured: true,
        secrets: { CIRCLES_SESSION_SECRET: true },
      },
      "turn-relay": {
        configured: true,
        secrets: { TURN_SERVER_URLS: true, TURN_SHARED_SECRET: true },
      },
    },
    live: { enabled: false },
    evidence: {
      apiContainer: passed,
      apiHealth: passed,
      liveRelay: { status: "not_run" },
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
        "currentFeatureScopeVerified",
      ]),
      isolatedRestore: passedChecklist([
        "isolatedTarget",
        "dataIntegrityVerified",
        "noProductionWrites",
        "originalObjectKeysVerified",
        "databaseReferencesVerified",
        "mediaDerivationMaterialVerified",
        "oauthRecreatedEmpty",
      ]),
      claims: { signedBuild: true },
      nativeBuilds: {
        ios: {
          ...passed,
          signing: "signed",
          artifactSha256: "a".repeat(64),
          provenanceRef: "evidence://test/ios-build",
          signingEvidenceRef: "evidence://test/ios-signing",
        },
        android: {
          ...passed,
          signing: "signed",
          artifactSha256: "b".repeat(64),
          provenanceRef: "evidence://test/android-build",
          signingEvidenceRef: "evidence://test/android-signing",
        },
      },
      devices: {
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
      },
    },
  };
}

describe("OPS-03 production origin and complete store gate", () => {
  it.each([...localOrigins, ...noncanonicalLocalOrigins])(
    "rejects local/unspecified or noncanonical origin %s",
    (origin) => {
      expect(isProductionApiOrigin(origin)).toBe(false);
      const result = evaluateReleaseReadiness(attestation(origin));
      expect(result.status).toBe("blocked");
      expect(result.exitCode).toBe(1);
      expect(result.checks.filter((item) => item.status !== "pass")).toEqual([
        expect.objectContaining({
          id: "api.production-origin",
          status: "blocked",
        }),
        expect.objectContaining({
          id: "evidence.phases-1-9",
          status: "prerequisite",
        }),
      ]);
    },
  );
  it("rejects sampled addresses throughout the entire IPv4 127/8 range", () => {
    for (let octet = 0; octet < 256; octet += 1) {
      expect(
        isProductionApiOrigin(
          `https://127.${octet}.${255 - octet}.${octet}:3000`,
        ),
      ).toBe(false);
    }
  });
  it.each([
    "https://api.circles.example",
    "https://128.0.0.1",
    "https://126.255.255.255",
    "https://[2001:db8::1]:8443",
    "https://[::ffff:8000:1]",
  ])(
    "preserves canonical non-loopback HTTPS syntax acceptance %s",
    (origin) => {
      expect(isProductionApiOrigin(origin)).toBe(true);
      const result = evaluateReleaseReadiness(attestation(origin));
      expect(result.status).toBe("prerequisites");
      expect(result.checks.filter((check) => check.status !== "pass")).toEqual([
        expect.objectContaining({
          id: "evidence.phases-1-9",
          status: "prerequisite",
        }),
      ]);
    },
  );
  it.each([
    "http://api.circles.example",
    "https://api.circles.example/",
    "https://user:password@api.circles.example",
    "https://api.circles.example/path",
    "https://preview.exp.direct",
  ])("keeps existing origin restrictions %s", (origin) => {
    expect(isProductionApiOrigin(origin)).toBe(false);
  });
  it("still rejects synthetic evidence and unsigned native build attestations", () => {
    const input = attestation("https://api.circles.example");
    input.evidence.apiHealth = { status: "passed", source: "synthetic" };
    expect(evaluateReleaseReadiness(input).status).toBe("prerequisites");
    input.evidence.nativeBuilds.ios.signing = "unsigned";
    expect(evaluateReleaseReadiness(input).status).toBe("blocked");
  });
  it.each([
    "originalObjectKeysVerified",
    "databaseReferencesVerified",
    "mediaDerivationMaterialVerified",
    "oauthRecreatedEmpty",
  ])("blocks release without isolated-restore %s", (name) => {
    const input = attestation("https://api.circles.example");
    input.evidence.isolatedRestore.checks[name] = false;
    expect(evaluateReleaseReadiness(input).status).toBe("prerequisites");
  });
  it("blocks historical-only backup scope evidence", () => {
    const input = attestation("https://api.circles.example");
    input.evidence.encryptedBackup.checks.currentFeatureScopeVerified = false;
    expect(evaluateReleaseReadiness(input).status).toBe("prerequisites");
  });
});

import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
const read = (path: string) => readFileSync(path, "utf8");
const environment = {
  HOME: process.env.HOME,
  PATH: process.env.PATH,
  LANG: "C.UTF-8",
  NODE_ENV: "test" as const,
};
describe("deployable TURN kit safety contracts", () => {
  it("uses only REST shared-secret auth, explicit ports, TLS and quotas", () => {
    const active = read("operations/relay/turnserver.conf")
      .split("\n")
      .filter((line) => line && !line.startsWith("#"))
      .join("\n");
    for (const directive of [
      "use-auth-secret",
      "static-auth-secret=__TURN_SHARED_SECRET__",
      "realm=__TURN_DNS_NAME__",
      "fingerprint",
      "no-cli",
      "no-tcp-relay",
      "listening-port=3478",
      "tls-listening-port=5349",
      "min-port=49160",
      "max-port=49259",
      "user-quota=12",
      "total-quota=80",
      "max-allocate-lifetime=600",
      "no-tlsv1",
      "no-tlsv1_1",
    ])
      expect(active.split("\n")).toContain(directive);
    expect(active).not.toMatch(
      /^(?:user=|no-auth|lt-cred-mech|allowed-peer-ip|allow-loopback-peers|server-relay|web-admin)/m,
    );
  });
  it("denies loopback, metadata, RFC1918, CGNAT and IPv6 private/mapped peers", () => {
    const config = read("operations/relay/turnserver.conf");
    for (const prefix of [
      "127.0.0.0-127.255.255.255",
      "10.0.0.0-10.255.255.255",
      "172.16.0.0-172.31.255.255",
      "192.168.0.0-192.168.255.255",
      "169.254.0.0-169.254.255.255",
      "100.64.0.0-100.127.255.255",
      "::1",
      "fc00::",
      "fe80::",
      "::ffff:0:0",
    ])
      expect(config).toContain(`denied-peer-ip=${prefix}`);
  });
  it("does not bake secrets or authentication env into the container", () => {
    const compose = read("operations/relay/compose.yaml");
    expect(compose).toContain("network_mode: host");
    expect(compose).toContain("read_only: true");
    expect(compose).toContain("cap_drop: [ALL]");
    expect(compose).not.toContain("TURN_SHARED_SECRET");
    expect(read("operations/relay/firewall.nft")).toContain(
      "udp sport 49160-49259 ip daddr @forbidden_v4 counter drop",
    );
  });
  it("verifier exits nonzero with missing credentials and never emits supplied secret", () => {
    const secret = "synthetic-redaction-sentinel-that-is-not-a-real-secret";
    const result = spawnSync(
      process.execPath,
      ["scripts/verify-turn-relay.mjs"],
      {
        env: { ...environment, TURN_SHARED_SECRET: secret },
        encoding: "utf8",
        timeout: 10000,
      },
    );
    expect(result.status).toBe(1);
    expect(result.stdout + result.stderr).not.toContain(secret);
    expect(result.stderr).toContain(
      "invalid or unavailable server configuration",
    );
  });
  it("conflicting verifier URL alias fails before any network request", () => {
    const result = spawnSync(
      process.execPath,
      ["scripts/verify-turn-relay.mjs"],
      {
        env: {
          ...environment,
          TURN_URLS: "turn:127.0.0.1:1",
          TURN_SERVER_URLS: "turn:127.0.0.1:2",
          TURN_SHARED_SECRET:
            "synthetic-redaction-sentinel-that-is-not-a-real-secret",
        },
        encoding: "utf8",
        timeout: 10000,
      },
    );
    expect(result.status).toBe(1);
    expect(result.stdout).toBe("");
  });
  it("local service drills are opt-in and do nothing by default", () => {
    for (const script of [
      "scripts/rehearse-turn-relay.mjs",
      "scripts/run-oauth-multi-instance-pg17.mjs",
    ]) {
      const result = spawnSync(process.execPath, [script], {
        env: environment,
        encoding: "utf8",
        timeout: 10000,
      });
      expect(result.status).toBe(0);
      expect(result.stdout).toContain("SKIP:");
    }
  });
});

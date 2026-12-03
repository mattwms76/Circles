import { afterEach, describe, expect, it, vi } from "vitest";
import type { Request } from "express";

import { logWarning } from "../server/log";
import {
  clientNetworkAddress,
  normalizeClientAddress,
  resetClientIdentityWarning,
} from "../server/_core/client-identity";
import { SharedEmailAuthThrottle } from "../server/_core/email-auth-throttle";
import { resetRateLimitsForTests } from "../server/rate-limit";

vi.mock("../server/log", () => ({
  logWarning: vi.fn(),
  logError: vi.fn(),
  errorKind: () => "x",
}));

const req = (ip: string | undefined, headers: Record<string, string> = {}) =>
  ({
    ip,
    headers,
    socket: { remoteAddress: "10.9.9.9" },
  }) as unknown as Request;

afterEach(() => {
  vi.unstubAllEnvs();
  vi.mocked(logWarning).mockClear();
  resetClientIdentityWarning();
  resetRateLimitsForTests();
});

describe("client identity", () => {
  it("treats an IPv4-mapped address as the plain IPv4 client", () => {
    expect(normalizeClientAddress("::ffff:203.0.113.7")).toBe("203.0.113.7");
    expect(normalizeClientAddress("203.0.113.7")).toBe("203.0.113.7");
  });

  it("reduces IPv6 to its /64 so rotating the host part does not dodge a limit", () => {
    const a = normalizeClientAddress("2001:db8:1:2:aaaa:bbbb:cccc:dddd");
    const b = normalizeClientAddress("2001:db8:1:2::1");
    const other = normalizeClientAddress("2001:db8:1:3::1");
    expect(a).toBe("2001:db8:1:2::/64");
    expect(b).toBe(a);
    expect(other).not.toBe(a);
  });

  it("is bounded and never empty", () => {
    expect(normalizeClientAddress(undefined)).toBe("unknown");
    expect(normalizeClientAddress("")).toBe("unknown");
    expect(normalizeClientAddress("x".repeat(500)).length).toBeLessThanOrEqual(
      128,
    );
  });

  it("falls back to the socket peer and ignores a caller-supplied X-Forwarded-For", () => {
    expect(
      clientNetworkAddress(req(undefined, { "x-forwarded-for": "1.2.3.4" })),
    ).toBe("10.9.9.9");
    expect(
      clientNetworkAddress(
        req("198.51.100.5", { "x-forwarded-for": "1.2.3.4" }),
      ),
    ).toBe("198.51.100.5");
  });

  it("warns once in production when forwarding headers arrive but no proxy is trusted", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("CIRCLES_TRUSTED_PROXY_CIDRS", "");
    clientNetworkAddress(req("10.0.0.1", { "x-forwarded-for": "1.2.3.4" }));
    clientNetworkAddress(req("10.0.0.1", { "x-forwarded-for": "1.2.3.4" }));
    const events = vi.mocked(logWarning).mock.calls.map((c) => c[0]);
    expect(
      events.filter((e) => e === "client_identity.untrusted_forwarded_for"),
    ).toHaveLength(1);
  });

  it("reports each distinct proxy peer once, never the forwarded client, and stays bounded", () => {
    vi.stubEnv("NODE_ENV", "production");
    const from = (peer: string) =>
      ({
        ip: "10.0.0.1",
        headers: { "x-forwarded-for": "198.51.100.23" },
        socket: { remoteAddress: peer },
      }) as unknown as Request;
    clientNetworkAddress(from("10.1.2.3"));
    clientNetworkAddress(from("10.1.2.3"));
    clientNetworkAddress(from("10.1.2.4"));
    for (let i = 0; i < 20; i++) clientNetworkAddress(from(`10.2.0.${i}`));
    const calls = vi
      .mocked(logWarning)
      .mock.calls.filter(
        (c) => c[0] === "client_identity.untrusted_forwarded_for",
      );
    expect(calls).toHaveLength(8);
    const peers = calls.map((c) => (c[1] as { proxyPeer: string }).proxyPeer);
    expect(peers.slice(0, 2)).toEqual(["10.1.2.3", "10.1.2.4"]);
    expect(JSON.stringify(calls)).not.toContain("198.51.100.23");
  });

  it("does not warn when there is no forwarding header", () => {
    vi.stubEnv("NODE_ENV", "production");
    clientNetworkAddress(req("10.0.0.1"));
    expect(vi.mocked(logWarning)).not.toHaveBeenCalled();
  });
});

describe("SharedEmailAuthThrottle", () => {
  const env = { RATE_LIMIT_STORE: "memory" } as unknown as NodeJS.ProcessEnv;

  it("limits per account, per network and globally, independently", async () => {
    const throttle = new SharedEmailAuthThrottle(
      { accountLimit: 2, networkLimit: 3, globalLimit: 100 },
      env,
    );
    const ask = (accountKey: string, networkKey: string) =>
      throttle.checkAndRecordAdmission({ accountKey, networkKey }, 1000);
    expect(await ask("a1", "n1")).toBe(true);
    expect(await ask("a1", "n2")).toBe(true);
    // Third attempt on the same account is refused even from a new network.
    expect(await ask("a1", "n3")).toBe(false);
    // The same network is refused after its own budget, whatever the account.
    expect(await ask("a2", "n1")).toBe(true);
    expect(await ask("a3", "n1")).toBe(true);
    expect(await ask("a4", "n1")).toBe(false);
  });

  it("refuses everything once the global budget is spent, even for fresh keys", async () => {
    const throttle = new SharedEmailAuthThrottle(
      { accountLimit: 9, networkLimit: 9, globalLimit: 2 },
      env,
    );
    const ask = (n: number) =>
      throttle.checkAndRecordAdmission(
        { accountKey: `a${n}`, networkKey: `n${n}` },
        1000,
      );
    expect([await ask(1), await ask(2), await ask(3)]).toEqual([
      true,
      true,
      false,
    ]);
  });

  it("a single network's flood cannot spend the global budget everyone shares", async () => {
    // Production shape: the global budget is far wider than one network's.
    const throttle = new SharedEmailAuthThrottle(
      { accountLimit: 8, networkLimit: 32, globalLimit: 256 },
      env,
    );
    let admitted = 0;
    // One network hammers 1,000 different accounts inside one window.
    for (let n = 0; n < 1_000; n += 1) {
      if (
        await throttle.checkAndRecordAdmission(
          { accountKey: `flood-${n}`, networkKey: "attacker" },
          1000,
        )
      ) {
        admitted += 1;
      }
    }
    expect(admitted).toBe(32);
    // Only the 32 admitted attempts were charged globally, so 224 strangers still get in.
    const others: boolean[] = [];
    for (let n = 0; n < 224; n += 1) {
      others.push(
        await throttle.checkAndRecordAdmission(
          { accountKey: `person-${n}`, networkKey: `home-${n}` },
          1000,
        ),
      );
    }
    expect(others.every(Boolean)).toBe(true);
    // And the global budget still holds exactly at its limit.
    expect(
      await throttle.checkAndRecordAdmission(
        { accountKey: "one-more", networkKey: "home-one-more" },
        1000,
      ),
    ).toBe(false);
  });

  it("a refused network stops charging the account it names", async () => {
    const throttle = new SharedEmailAuthThrottle(
      { accountLimit: 3, networkLimit: 2, globalLimit: 100 },
      env,
    );
    const ask = (networkKey: string) =>
      throttle.checkAndRecordAdmission(
        { accountKey: "victim", networkKey },
        1000,
      );
    expect([await ask("attacker"), await ask("attacker")]).toEqual([
      true,
      true,
    ]);
    // The attacker's network is now refused; further attempts must not burn the victim's budget.
    for (let n = 0; n < 20; n += 1) expect(await ask("attacker")).toBe(false);
    expect(await ask("victim-home")).toBe(true);
  });

  it("refuses incomplete keys", async () => {
    const throttle = new SharedEmailAuthThrottle({}, env);
    expect(
      await throttle.checkAndRecordAdmission(
        { accountKey: "", networkKey: "n" },
        1,
      ),
    ).toBe(false);
  });
});

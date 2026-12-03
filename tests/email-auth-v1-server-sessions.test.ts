import { afterEach, describe, expect, it, vi } from "vitest";
import {
  type ApplicationSessionStore,
  type ApplicationSessionAccount,
  type ApplicationSessionBinding,
  type ActiveApplicationSession,
  type NewApplicationSession,
  fingerprintSessionWatermark,
} from "../server/_core/application-sessions";

vi.hoisted(() => {
  process.env.CIRCLES_APP_ID = "synthetic-email-auth-v1-session-app";
  process.env.CIRCLES_SESSION_SECRET =
    "synthetic-email-auth-v1-signing-key-not-production";
});
const { SDKServer } = await import("../server/_core/sdk");

class WatermarkMemoryStore implements ApplicationSessionStore {
  readonly rows = new Map<string, ActiveApplicationSession>();
  readonly watermarks = new Map<string, Date>();
  private key(account: ApplicationSessionAccount) {
    return `${account.openId}\0${account.appId}`;
  }
  async create(session: NewApplicationSession) {
    this.rows.set(session.sessionId, { ...session, revokedAt: null });
  }
  async findActive(binding: ApplicationSessionBinding, now: Date) {
    const row = this.rows.get(binding.sessionId);
    const watermark = this.watermarks.get(this.key(binding));
    return row &&
      row.openId === binding.openId &&
      row.appId === binding.appId &&
      !row.revokedAt &&
      row.expiresAt > now &&
      (!watermark || watermark < row.createdAt)
      ? row
      : null;
  }
  async revoke(binding: ApplicationSessionBinding, when: Date) {
    const row = this.rows.get(binding.sessionId);
    if (row && row.openId === binding.openId && row.appId === binding.appId)
      row.revokedAt = when;
  }
  async revokeAll(account: ApplicationSessionAccount, when: Date) {
    const key = this.key(account);
    const prior = this.watermarks.get(key);
    this.watermarks.set(key, prior && prior > when ? prior : when);
    for (const row of this.rows.values())
      if (
        row.openId === account.openId &&
        row.appId === account.appId &&
        !row.revokedAt
      )
        row.revokedAt = when;
  }
}
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});
const account = {
  openId: "actor",
  appId: "synthetic-email-auth-v1-session-app",
};
function session(
  sessionId: string,
  createdAt: number,
  scope = account,
): NewApplicationSession {
  return {
    ...scope,
    sessionId,
    createdAt: new Date(createdAt),
    expiresAt: new Date(createdAt + 12 * 60 * 60 * 1000),
  };
}
describe("email auth v1 watermark session semantics", () => {
  it("rejects a pre-watermark session inserted after revokeAll, admits a later session, and never admits markers", async () => {
    const store = new WatermarkMemoryStore();
    const first = session("first", 1000);
    await store.create(first);
    await store.revokeAll(account, new Date(2000));
    const lateOld = session("late-old", 1999);
    const equal = session("equal", 2000);
    const fresh = session("fresh", 2001);
    for (const row of [lateOld, equal, fresh]) await store.create(row);
    for (const row of [first, lateOld, equal])
      expect(await store.findActive(row, new Date(3000))).toBeNull();
    expect(await store.findActive(fresh, new Date(3000))).not.toBeNull();
    expect(
      await store.findActive(
        { ...account, sessionId: fingerprintSessionWatermark(account) },
        new Date(3000),
      ),
    ).toBeNull();
  });
  it("isolates account/app bindings and never moves a watermark backwards", async () => {
    const store = new WatermarkMemoryStore();
    await store.revokeAll(account, new Date(3000));
    await store.revokeAll(account, new Date(2000));
    const old = session("old", 2500);
    const otherActor = session("other", 2500, { ...account, openId: "other" });
    const otherApp = session("other-app", 2500, {
      ...account,
      appId: "other-app",
    });
    for (const row of [old, otherActor, otherApp]) await store.create(row);
    expect(await store.findActive(old, new Date(4000))).toBeNull();
    expect(await store.findActive(otherActor, new Date(4000))).not.toBeNull();
    expect(await store.findActive(otherApp, new Date(4000))).not.toBeNull();
    expect(fingerprintSessionWatermark(account)).toMatch(/^[0-9a-f]{64}$/);
    expect(fingerprintSessionWatermark(account)).not.toBe(
      fingerprintSessionWatermark(otherApp),
    );
  });
  it("persists the pre-provider authenticatedAt explicitly and sdk revoke-all uses its own app id", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-11-11T10:00:00Z"));
    const store = new WatermarkMemoryStore();
    const sdk = new SDKServer(undefined, store);
    const authenticatedAt = Date.now() - 1000;
    const token = await sdk.createSessionToken(account.openId, {
      authenticatedAt,
    });
    expect([...store.rows.values()][0]?.createdAt.getTime()).toBe(
      authenticatedAt,
    );
    await expect(sdk.verifySession(token)).resolves.not.toBeNull();
    await sdk.revokeAllSessions(account.openId);
    await expect(sdk.verifySession(token)).resolves.toBeNull();
    expect(store.watermarks.size).toBe(1);
    expect([...store.watermarks.keys()][0]).toBe(
      `${account.openId}\0${account.appId}`,
    );
  });
  it.each([120_001, -1, Number.NaN, Number.POSITIVE_INFINITY])(
    "fails closed on invalid/stale/future authentication offset %s before inserting",
    async (offset) => {
      const store = new WatermarkMemoryStore();
      const sdk = new SDKServer(undefined, store);
      vi.useFakeTimers();
      vi.setSystemTime(new Date("2026-11-11T10:00:00Z"));
      await expect(
        sdk.createSessionToken(account.openId, {
          authenticatedAt: Date.now() - offset,
        }),
      ).rejects.toThrow("authentication time was not accepted");
      expect(store.rows.size).toBe(0);
    },
  );
  it("rejects an in-flight old-password session through the actual SDK admission path", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-11-11T10:00:00Z"));
    const store = new WatermarkMemoryStore();
    const sdk = new SDKServer(undefined, store);
    const preProviderCheck = Date.now();
    vi.setSystemTime(new Date(preProviderCheck + 100));
    await sdk.revokeAllSessions(account.openId);
    vi.setSystemTime(new Date(preProviderCheck + 200));
    const stale = await sdk.createSessionToken(account.openId, {
      authenticatedAt: preProviderCheck,
    });
    await expect(sdk.verifySession(stale)).resolves.toBeNull();
    const fresh = await sdk.createSessionToken(account.openId, {
      authenticatedAt: Date.now(),
    });
    await expect(sdk.verifySession(fresh)).resolves.not.toBeNull();
  });
});

const { issueOAuthSessionForActor } = await import("../server/_core/oauth");

describe("email auth v1 retained the previous platform link revocation cutoff", () => {
  it("rejects a the previous platform link whose provider check began before revoke-all and admits one that began after", async () => {
    vi.useFakeTimers();
    const start = Date.parse("2026-11-11T10:00:00Z");
    vi.setSystemTime(start);
    const store = new WatermarkMemoryStore();
    const sdk = new SDKServer(undefined, store);
    const actor = { openId: account.openId, id: 7 };
    const userInfo = { openId: account.openId, name: "Member" };
    // completeOAuthLogin captures this before its provider code exchange; the
    // exchange is still in flight when account-wide revocation commits.
    const providerCheckStartedAt = Date.now();
    vi.setSystemTime(start + 100);
    await sdk.revokeAllSessions(account.openId);
    vi.setSystemTime(start + 200);
    const stale = await issueOAuthSessionForActor(
      sdk,
      userInfo,
      actor,
      providerCheckStartedAt,
    );
    expect([...store.rows.values()][0]?.createdAt.getTime()).toBe(start);
    await expect(sdk.verifySession(stale)).resolves.toBeNull();

    const fresh = await issueOAuthSessionForActor(
      sdk,
      userInfo,
      actor,
      Date.now(),
    );
    await expect(sdk.verifySession(fresh)).resolves.toMatchObject({
      openId: account.openId,
    });
  });
});

import { beforeEach, describe, expect, it, vi } from "vitest";
const fixture = vi.hoisted(() => ({
  storage: new Map<string, string>(),
  generation: 0,
  admitted: true,
}));
vi.mock("react-native", () => ({ Platform: { OS: "ios" } }));
vi.mock("expo-secure-store", () => ({
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: 1,
  getItemAsync: async (key: string) => fixture.storage.get(key) ?? null,
  setItemAsync: async (key: string, value: string) => {
    fixture.storage.set(key, value);
  },
  deleteItemAsync: async (key: string) => {
    fixture.storage.delete(key);
  },
}));
vi.mock("../lib/credential-admission", () => ({
  credentialAdmission: {
    getSnapshot: () => ({ generation: fixture.generation }),
    isGenerationAdmitted: (generation: number) =>
      fixture.admitted && generation === fixture.generation,
  },
}));
const { parseInviteIntent, rememberInviteAuthIntent, takeInviteAuthReturn } =
  await import("../lib/invite-intent");
const { saveGoogleCallbackReturn, takeGoogleCallbackReturn } =
  await import("../lib/google-callback-return");
const { captureErasureReceipt, receiveErasureReceipt } =
  await import("../lib/erasure-receipt-handoff");
const token = "a".repeat(43),
  receipt = {
    receipt: "r".repeat(43),
    localDeleted: true as const,
    upstream: "pending" as const,
    retryAvailable: true,
    retryAfterSeconds: null,
  };
beforeEach(() => {
  fixture.storage.clear();
  fixture.generation = 0;
  fixture.admitted = true;
});
describe("invite auth intent capability storage (mocked SecureStore, not device proof)", () => {
  it("rejects invalid, expired, oversized and foreign grammar", () => {
    expect(parseInviteIntent(null)).toBeNull();
    expect(parseInviteIntent("x".repeat(513))).toBeNull();
    expect(
      parseInviteIntent(
        JSON.stringify({
          token,
          actorId: null,
          credentialGeneration: 0,
          expiresAt: Date.now() - 1,
        }),
      ),
    ).toBeNull();
  });
  it("returns a deliberate guest invite only for its exact Google sign-in generation", async () => {
    await rememberInviteAuthIntent(token, null, () => true);
    expect(
      await takeInviteAuthReturn(
        { purpose: "link", actorId: null, credentialGeneration: 0 },
        () => true,
      ),
    ).toBeNull();
    expect(
      await takeInviteAuthReturn(
        { purpose: "sign_in", actorId: null, credentialGeneration: 1 },
        () => true,
      ),
    ).toBeNull();
    expect(
      await takeInviteAuthReturn(
        { purpose: "sign_in", actorId: null, credentialGeneration: 0 },
        () => true,
      ),
    ).toBe(`/invite/${token}`);
    expect(
      await takeInviteAuthReturn(
        { purpose: "sign_in", actorId: null, credentialGeneration: 0 },
        () => true,
      ),
    ).toBeNull();
  });
  it("never adopts an old-actor or unmounted callback", async () => {
    await rememberInviteAuthIntent(token, 7, () => true);
    expect(
      await takeInviteAuthReturn(
        { purpose: "sign_in", actorId: null, credentialGeneration: 0 },
        () => true,
      ),
    ).toBeNull();
    expect(
      await takeInviteAuthReturn(
        { purpose: "sign_in", actorId: null, credentialGeneration: 0 },
        () => false,
      ),
    ).toBeNull();
  });
});
describe("Google callback navigation-only remount record", () => {
  it("waits for the expected validated actor and is one use", async () => {
    await saveGoogleCallbackReturn(7, `/invite/${token}`, 0, () => true);
    expect(await takeGoogleCallbackReturn(null, () => true)).toBeNull();
    expect(await takeGoogleCallbackReturn(7, () => true)).toBe(
      `/invite/${token}`,
    );
    expect(await takeGoogleCallbackReturn(7, () => true)).toBeNull();
  });
  it("never navigates a replacement actor or arbitrary URL", async () => {
    await saveGoogleCallbackReturn(7, "https://evil.invalid", 0, () => true);
    expect(await takeGoogleCallbackReturn(7, () => true)).toBeNull();
    await saveGoogleCallbackReturn(7, "/account/security", 0, () => true);
    expect(await takeGoogleCallbackReturn(8, () => true)).toBeNull();
    expect(await takeGoogleCallbackReturn(7, () => true)).toBeNull();
  });
  it("rejects revoked credential generation and unmounted continuation", async () => {
    await saveGoogleCallbackReturn(7, "/(tabs)", 0, () => true);
    fixture.generation = 1;
    expect(await takeGoogleCallbackReturn(7, () => true)).toBeNull();
    await saveGoogleCallbackReturn(7, "/(tabs)", 1, () => false);
    expect(await takeGoogleCallbackReturn(7, () => true)).toBeNull();
  });
});
describe("erasure receipt actor-to-guest handoff", () => {
  it("captures before logout, refuses the signed-in actor and delivers to only the immediate guest generation", async () => {
    await captureErasureReceipt(receipt, 7, 0, () => true);
    expect(await receiveErasureReceipt(7, 0, () => true)).toBeNull();
    expect(await receiveErasureReceipt(null, 1, () => true)).toEqual(receipt);
    expect(await receiveErasureReceipt(null, 1, () => true)).toBeNull();
  });
  it("never delivers A's receipt to B or after a later logout", async () => {
    await captureErasureReceipt(receipt, 7, 0, () => true);
    expect(await receiveErasureReceipt(8, 0, () => true)).toBeNull();
    expect(await receiveErasureReceipt(null, 1, () => true)).toBeNull();
    await captureErasureReceipt(receipt, 7, 0, () => true);
    expect(await receiveErasureReceipt(null, 2, () => true)).toBeNull();
  });
  it("refuses capture after account replacement", async () => {
    await expect(
      captureErasureReceipt(receipt, 7, 0, () => false),
    ).rejects.toThrow("unavailable");
    expect(fixture.storage.size).toBe(0);
  });
});

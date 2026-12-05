import { beforeEach, describe, expect, it, vi } from "vitest";
const fixture = vi.hoisted(() => ({
  raw: null as string | null,
  actor: null as number | null,
  mounted: true,
  credentialGeneration: 0,
  admitted: true,
  api: vi.fn(),
  open: vi.fn(),
  tokens: [] as string[],
  failStorage: false,
  observePersistedActor: false,
}));
vi.mock("react-native", () => ({ Platform: { OS: "ios" } }));
vi.mock("expo-crypto", () => ({ randomUUID: () => "synthetic-flow-id" }));
vi.mock("expo-linking", () => ({ openURL: fixture.open }));
vi.mock("expo-secure-store", () => ({
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: 1,
  getItemAsync: async () => fixture.raw,
  setItemAsync: async (_key: string, value: string) => {
    if (fixture.failStorage) throw new Error("storage failure");
    fixture.raw = value;
  },
  deleteItemAsync: async () => {
    fixture.raw = null;
  },
}));
vi.mock("../lib/_core/api", () => ({ apiCall: fixture.api }));
vi.mock("../lib/_core/auth", () => ({
  initializeCredentialAdmission: async () => {},
  setSessionToken: async (token: string) => {
    fixture.tokens.push(token);
    if (fixture.observePersistedActor) fixture.actor = 42;
  },
}));
vi.mock("../constants/oauth", () => ({
  getApiBaseUrl: () => "https://auth.synthetic.invalid",
}));
vi.mock("../lib/credential-admission", () => ({
  credentialAdmission: {
    getSnapshot: () => ({ generation: fixture.credentialGeneration }),
    isGenerationAdmitted: (value: number) =>
      fixture.admitted && value === fixture.credentialGeneration,
  },
}));
vi.mock("../lib/email-auth-client", () => ({
  cancelAndDrainEmailAuthRequests: async () => {},
}));
const {
  startGoogleAuth,
  readGoogleFlow,
  completeNativeGoogleAuth,
  cancelAndDrainGoogleAuth,
} = await import("../lib/google-auth-client");
const boundary = {
  getActor: () => fixture.actor,
  isMounted: () => fixture.mounted,
};
const preparation = {
  authorizationOrigin: "https://auth.synthetic.invalid",
  authorizationUrl:
    "https://auth.synthetic.invalid/api/auth/google/authorize?state=" +
    "s".repeat(43),
  deviceSecret: "d".repeat(43),
};
beforeEach(async () => {
  await cancelAndDrainGoogleAuth();
  fixture.actor = null;
  fixture.mounted = true;
  fixture.admitted = true;
  fixture.credentialGeneration = 0;
  fixture.tokens.length = 0;
  fixture.failStorage = false;
  fixture.observePersistedActor = false;
  fixture.api.mockReset();
  fixture.open.mockReset();
});
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
describe("Google native client helpers with mocked storage/HTTP (not device persistence proof)", () => {
  it("does not persist or open A's late preparation after B replaces the actor", async () => {
    fixture.actor = 7;
    const reply = deferred<typeof preparation>();
    fixture.api.mockReturnValue(reply.promise);
    const start = startGoogleAuth("link", boundary);
    await Promise.resolve();
    fixture.actor = 8;
    reply.resolve(preparation);
    await start;
    expect(fixture.raw).toBeNull();
    expect(fixture.open).not.toHaveBeenCalled();
  });
  it("does not adopt a late session after credential generation/account change", async () => {
    fixture.api.mockResolvedValueOnce(preparation);
    await startGoogleAuth("sign_in", boundary);
    const flow = await readGoogleFlow(boundary);
    expect(flow).not.toBeNull();
    const reply = deferred<{
      purpose: "sign_in";
      sessionToken: string;
      userId: number;
    }>();
    fixture.api.mockReturnValueOnce(reply.promise);
    const done = completeNativeGoogleAuth("h".repeat(43), flow!, boundary);
    await Promise.resolve();
    fixture.credentialGeneration++;
    reply.resolve({
      purpose: "sign_in",
      sessionToken: "synthetic-circles-session",
      userId: 42,
    });
    expect(await done).toBeNull();
    expect(fixture.tokens).toHaveLength(0);
  });
  it("requires durable native pending storage before opening browser and surfaces storage failure", async () => {
    fixture.api.mockResolvedValueOnce(preparation);
    fixture.failStorage = true;
    await expect(startGoogleAuth("sign_in", boundary)).rejects.toThrow(
      "storage failure",
    );
    expect(fixture.open).not.toHaveBeenCalled();
  });
  it("cancellation removes only owned Google state and never clears a replacement session", async () => {
    fixture.api.mockResolvedValueOnce(preparation);
    await startGoogleAuth("sign_in", boundary);
    expect(fixture.raw).not.toBeNull();
    await cancelAndDrainGoogleAuth();
    expect(fixture.raw).toBeNull();
    expect(fixture.tokens).toHaveLength(0);
    expect(await readGoogleFlow(boundary)).toBeNull();
  });
  it("retains only the validated native return actor before its bearer becomes visible to polling", async () => {
    fixture.api.mockResolvedValueOnce(preparation);
    await startGoogleAuth("sign_in", boundary);
    const flow = await readGoogleFlow(boundary);
    expect(flow).not.toBeNull();
    let expected: number | null = null;
    fixture.observePersistedActor = true;
    fixture.api.mockResolvedValueOnce({
      purpose: "sign_in",
      sessionToken: "synthetic-owned-bearer",
      userId: 42,
    });
    const result = await completeNativeGoogleAuth(
      "h".repeat(43),
      flow!,
      {
        getActor: () => null,
        isMounted: () =>
          fixture.mounted &&
          (fixture.actor === null || fixture.actor === expected),
      },
      (actor) => {
        expected = actor;
      },
    );
    expect(result).toMatchObject({ purpose: "sign_in", userId: 42 });
    expect(fixture.actor).toBe(42);
    expect(fixture.tokens).toEqual(["synthetic-owned-bearer"]);
  });
});

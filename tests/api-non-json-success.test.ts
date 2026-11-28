import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getApiRequestUrl: vi.fn((path: string) => `https://api.example.test${path}`),
}));

vi.mock("react-native", () => ({ Platform: { OS: "ios" } }));
vi.mock("@/constants/oauth", () => ({
  getApiRequestUrl: mocks.getApiRequestUrl,
}));
vi.mock("../lib/_core/auth", () => ({
  getSessionToken: vi.fn(async () => "session-token"),
  initializeCredentialAdmission: vi.fn(async () => undefined),
}));
vi.mock("../lib/credential-admission", () => ({
  credentialAdmission: {
    prepareRequest: (options: RequestInit = {}) => options,
  },
}));

const { apiCall } = await import("../lib/_core/api");

function respondWith(body: string, contentType: string) {
  vi.stubGlobal(
    "fetch",
    vi.fn(
      async () =>
        new Response(body, {
          status: 200,
          headers: { "content-type": contentType },
        }),
    ),
  );
}

describe("API client success responses", () => {
  beforeEach(() => {
    mocks.getApiRequestUrl.mockClear();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("parses a JSON body when the content type says JSON", async () => {
    respondWith('{"ok":true}', "application/json");
    await expect(apiCall("/api/things")).resolves.toEqual({ ok: true });
  });

  it("still parses valid JSON when the content type is missing or wrong", async () => {
    respondWith('{"ok":true}', "text/plain");
    await expect(apiCall("/api/things")).resolves.toEqual({ ok: true });
  });

  it("returns an empty object for an empty success body", async () => {
    respondWith("", "application/json");
    await expect(apiCall("/api/things")).resolves.toEqual({});
  });

  it("rejects a non-JSON success body with a descriptive Error, not a raw SyntaxError", async () => {
    respondWith("<!doctype html><h1>Proxy error</h1>", "text/html");

    const error = await apiCall("/api/things").catch(
      (failure: unknown) => failure,
    );

    expect(error).toBeInstanceOf(Error);
    expect(error).not.toBeInstanceOf(SyntaxError);
    expect((error as Error).message).toContain("/api/things");
    expect((error as Error).message).toContain("HTTP 200");
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { eraseProviderIdentity } from "../server/account-service";

const ENV_KEYS = [
  "CIRCLES_EMAIL_AUTH_ENABLED",
  "SUPABASE_AUTH_URL",
  "SUPABASE_AUTH_PUBLISHABLE_KEY",
  "CIRCLES_SUPABASE_SERVICE_ROLE_KEY",
] as const;

describe("provider identity erasure request bounds", () => {
  const saved: Record<string, string | undefined> = {};

  beforeEach(() => {
    for (const key of ENV_KEYS) saved[key] = process.env[key];
    process.env.CIRCLES_EMAIL_AUTH_ENABLED = "true";
    process.env.SUPABASE_AUTH_URL = "https://abcdefghijklmnopqrst.supabase.co";
    process.env.SUPABASE_AUTH_PUBLISHABLE_KEY =
      "sb_publishable_synthetic0000000000";
    process.env.CIRCLES_SUPABASE_SERVICE_ROLE_KEY =
      "synthetic-service-role-value";
    vi.spyOn(console, "error").mockImplementation(() => undefined);
  });

  afterEach(() => {
    for (const key of ENV_KEYS) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("sends an abort signal so a stalled provider cannot hold the request open", async () => {
    const fetchMock = vi.fn(
      async (_url: string, _init?: RequestInit) =>
        new Response(null, { status: 204 }),
    );
    vi.stubGlobal("fetch", fetchMock);

    await expect(eraseProviderIdentity("supabase:subject-1")).resolves.toBe(
      true,
    );

    const init = fetchMock.mock.calls[0]?.[1];
    expect(init?.signal).toBeInstanceOf(AbortSignal);
  });

  it("reports the erasure as outstanding when the request is aborted", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new DOMException("The operation timed out.", "TimeoutError");
      }),
    );

    await expect(eraseProviderIdentity("supabase:subject-1")).resolves.toBe(
      false,
    );
  });

  it("does not call the provider for non-provider identities", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    await expect(eraseProviderIdentity("local:abc")).resolves.toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

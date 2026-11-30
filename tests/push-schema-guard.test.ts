import { describe, expect, it, vi } from "vitest";

// The database handle is the only external edge. Everything else in push registration runs real.
const dbMocks = vi.hoisted(() => ({ requireDb: vi.fn() }));
vi.mock("../server/require-db", () => ({ requireDb: dbMocks.requireDb }));

const {
  isPushSchemaMissing,
  registerDevicePushToken,
  unregisterDevicePushToken,
} = await import("../server/push-notifications");

// Drizzle wraps the driver error, so the PostgreSQL code sits one level down in `cause`.
function missingColumnError() {
  return Object.assign(
    new Error("Failed query: insert into devicePushTokens"),
    {
      cause: Object.assign(
        new Error('column "installationSecretHash" does not exist'),
        {
          code: "42703",
        },
      ),
    },
  );
}

describe("push registration before migration 0051 is applied", () => {
  it("recognises an undefined-column error at any depth of the cause chain", () => {
    expect(isPushSchemaMissing(missingColumnError())).toBe(true);
    expect(
      isPushSchemaMissing(Object.assign(new Error("x"), { code: "42703" })),
    ).toBe(true);
  });

  it("does not treat other database errors as a missing schema", () => {
    expect(
      isPushSchemaMissing(Object.assign(new Error("x"), { code: "23505" })),
    ).toBe(false);
    expect(isPushSchemaMissing(new Error("connection reset"))).toBe(false);
    expect(isPushSchemaMissing(null)).toBe(false);
  });

  it("returns a retryable service error from registration instead of raw SQL", async () => {
    dbMocks.requireDb.mockRejectedValueOnce(missingColumnError());
    await expect(
      registerDevicePushToken(7, {
        token: "ExponentPushToken[abc]",
        platform: "ios",
        installationSecret: "a".repeat(32),
      }),
    ).rejects.toMatchObject({ code: "SERVICE_UNAVAILABLE" });
  });

  it("returns the same retryable error from unregistration", async () => {
    dbMocks.requireDb.mockRejectedValueOnce(missingColumnError());
    await expect(
      unregisterDevicePushToken(7, "ExponentPushToken[abc]", "a".repeat(32)),
    ).rejects.toMatchObject({ code: "SERVICE_UNAVAILABLE" });
  });

  it("lets unrelated failures through unchanged", async () => {
    const boom = new Error("database unavailable");
    dbMocks.requireDb.mockRejectedValueOnce(boom);
    await expect(
      registerDevicePushToken(7, {
        token: "ExponentPushToken[abc]",
        platform: "ios",
        installationSecret: "a".repeat(32),
      }),
    ).rejects.toBe(boom);
  });
});

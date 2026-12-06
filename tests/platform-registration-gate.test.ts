import { TRPCError } from "@trpc/server";
import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { upsertUser } from "../server/db";

const mocks = vi.hoisted(() => {
  const transaction = vi.fn();
  const database = { transaction };
  return {
    assertPlatformFeature: vi.fn(),
    createRuntimeRolePool: vi.fn(() => ({})),
    database,
    drizzle: vi.fn(() => database),
    getPostgresConnectionOptions: vi.fn(() => ({})),
    transaction,
  };
});
vi.mock("../server/platform-settings", () => ({
  assertPlatformFeature: mocks.assertPlatformFeature,
}));
vi.mock("../server/runtime-role-pool", () => ({
  createRuntimeRolePool: mocks.createRuntimeRolePool,
}));
vi.mock("../server/_core/postgres-config.mjs", () => ({
  getPostgresConnectionOptions: mocks.getPostgresConnectionOptions,
}));
vi.mock("drizzle-orm/node-postgres", async () => {
  const actual = await vi.importActual<
    typeof import("drizzle-orm/node-postgres")
  >("drizzle-orm/node-postgres");
  return { ...actual, drizzle: mocks.drizzle };
});
function transactionForExistingUser(existing: boolean) {
  const execute = vi
    .fn<(statement: SQL) => Promise<void>>()
    .mockResolvedValue(undefined);
  const limit = vi.fn().mockResolvedValue(existing ? [{ id: 71 }] : []);
  const lock = vi.fn(() => ({ limit }));
  const where = vi.fn(() => ({ for: lock }));
  const from = vi.fn(() => ({ where }));
  const select = vi.fn(() => ({ from }));
  return { execute, select };
}
function userInserts(tx: ReturnType<typeof transactionForExistingUser>) {
  return tx.execute.mock.calls
    .map(([statement]) => new PgDialect().sqlToQuery(statement))
    .filter((query) =>
      query.sql.trimStart().startsWith("INSERT INTO circles_app.users"),
    );
}
beforeEach(() => {
  mocks.assertPlatformFeature.mockReset();
  mocks.transaction.mockReset();
  mocks.drizzle.mockReturnValue(mocks.database);
});
afterEach(() => vi.clearAllMocks());
describe("platform registration admission", () => {
  it("allows an existing OAuth identity through the old-column parameterized upsert when settings are unavailable", async () => {
    const tx = transactionForExistingUser(true);
    mocks.transaction.mockImplementation(async (work) => work(tx));
    mocks.assertPlatformFeature.mockRejectedValue(
      new TRPCError({
        code: "SERVICE_UNAVAILABLE",
        message: "synthetic reader failure",
      }),
    );
    await expect(
      upsertUser({ openId: "existing-verified-oauth", name: "Existing user" }),
    ).resolves.toBeUndefined();
    expect(mocks.assertPlatformFeature).not.toHaveBeenCalled();
    const inserts = userInserts(tx);
    expect(inserts).toHaveLength(1);
    expect(inserts[0].sql).toContain('ON CONFLICT ("openId") DO UPDATE SET');
    expect(inserts[0].sql).not.toContain('"operatorVerified"');
    expect(inserts[0].params).toContain("existing-verified-oauth");
    expect(inserts[0].params).toContain("Existing user");
  });
  it("denies a first user before every compiled users INSERT when registrations are closed", async () => {
    const tx = transactionForExistingUser(false);
    mocks.transaction.mockImplementation(async (work) => work(tx));
    mocks.assertPlatformFeature.mockRejectedValue(
      new TRPCError({
        code: "FORBIDDEN",
        message: "This feature is not available.",
      }),
    );
    await expect(
      upsertUser({ openId: "new-verified-oauth", email: "new@example.test" }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(mocks.assertPlatformFeature).toHaveBeenCalledWith(
      tx,
      "registrationsOpen",
    );
    expect(userInserts(tx)).toEqual([]);
  });
});

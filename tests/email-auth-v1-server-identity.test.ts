import { PgDialect } from "drizzle-orm/pg-core";
import type { SQL } from "drizzle-orm";
import { afterEach, describe, expect, it, vi } from "vitest";
const fake = vi.hoisted(() => ({ execute: vi.fn(), getDb: vi.fn() }));
vi.mock("../server/db", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../server/db")>()),
  getDb: fake.getDb,
}));
const { EmailIdentityStore, EmailIdentityUnavailableError } =
  await import("../server/_core/email-identity");
const dialect = new PgDialect();
const subject = "4a8b4821-a2bf-4a84-8dd7-e9f2723e5eb1";
afterEach(() => {
  fake.execute.mockReset();
  fake.getDb.mockReset();
});
function store() {
  fake.getDb.mockResolvedValue({ execute: fake.execute });
  return new EmailIdentityStore();
}
function statement() {
  const query: SQL = fake.execute.mock.calls[0]![0];
  return dialect.sqlToQuery(query);
}
describe("email auth v1 read-only provider identity lookups", () => {
  it("finds a linked actor by subject with one bounded read and no allocation", async () => {
    const identityStore = store();
    fake.execute.mockResolvedValue({
      rows: [{ userId: 19, openId: "oauth:original", name: "Original" }],
    });
    expect(await identityStore.findLinkedUserBySubject(subject)).toEqual({
      userId: 19,
      openId: "oauth:original",
      name: "Original",
    });
    expect(fake.execute).toHaveBeenCalledOnce();
    expect(statement().sql).toContain("JOIN circles_app.users");
    expect(statement().sql).toContain("LIMIT 1");
    expect(statement().sql).not.toMatch(
      /INSERT|UPDATE|DELETE|FOR UPDATE|advisory/i,
    );
    expect(statement().params).toEqual([subject]);
  });
  it("returns null for an unlinked subject rather than allocating a new user", async () => {
    const identityStore = store();
    fake.execute.mockResolvedValue({ rows: [] });
    expect(await identityStore.findLinkedUserBySubject(subject)).toBeNull();
    expect(fake.execute).toHaveBeenCalledOnce();
  });
  it("lists only provider subjects for the actor with deterministic order and LIMIT 16", async () => {
    const identityStore = store();
    fake.execute.mockResolvedValue({ rows: [{ subject }] });
    expect(await identityStore.listSubjectsForUser(19)).toEqual([subject]);
    const query = statement();
    expect(query.sql).toContain("SELECT provider_subject::text AS subject");
    expect(query.sql).toContain("WHERE user_id =");
    expect(query.sql).toContain("ORDER BY provider_subject");
    expect(query.sql).toContain("LIMIT 16");
    expect(query.sql).not.toMatch(/INSERT|UPDATE|DELETE|FOR UPDATE|advisory/i);
    expect(query.params).toEqual([19]);
  });
  it.each([0, -1, 1.5, Number.NaN])(
    "refuses invalid actor %s without a database read",
    async (userId) => {
      await expect(store().listSubjectsForUser(userId)).rejects.toBeInstanceOf(
        EmailIdentityUnavailableError,
      );
      expect(fake.execute).not.toHaveBeenCalled();
    },
  );
  it.each(["lookup", "list"])(
    "fails closed when %s storage is unavailable",
    async (kind) => {
      const identityStore = store();
      fake.getDb.mockResolvedValue(null);
      await expect(
        kind === "lookup"
          ? identityStore.findLinkedUserBySubject(subject)
          : identityStore.listSubjectsForUser(19),
      ).rejects.toBeInstanceOf(EmailIdentityUnavailableError);
      expect(fake.execute).not.toHaveBeenCalled();
    },
  );
});

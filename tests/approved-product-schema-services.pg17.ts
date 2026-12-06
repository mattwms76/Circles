import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { Pool } from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import { sql } from "drizzle-orm";
import { databaseSchema, upsertUserInTransaction } from "../server/db";
import { createCircleInTransaction } from "../server/social-circles-membership";

// Test-only admission/age/upload seams. The actual user upsert, circle creator,
// SQL, PostgreSQL privileges/defaults/upserts and membership INSERT are real.
const seams = vi.hoisted(() => ({
  feature: vi.fn(async () => undefined),
  profile: vi.fn(async () => undefined),
  cover: vi.fn(async () => null),
  claim: vi.fn(async () => undefined),
}));
vi.mock("../server/platform-settings", () => ({
  assertPlatformFeature: seams.feature,
}));
vi.mock("../server/age-refusal", () => ({
  isEmailAgeRefused: async () => false,
  recordAgeRefusal: async () => undefined,
}));
vi.mock("../server/age-space", () => ({ viewerAgeBand: async () => "adult" }));
vi.mock("../server/social-core", () => ({
  ensureProfileWithDb: seams.profile,
}));
vi.mock("../server/social-posts", () => ({ claimMediaOwnership: seams.claim }));
vi.mock("../server/social-circles-core", () => ({}));
vi.mock("../server/social-circles-home", () => ({
  assertCircleCoverImageOwnership: seams.cover,
}));
vi.mock("../server/circle-governance", () => ({}));

const socket = process.env.CIRCLES_APPROVED_SCHEMA_SOCKET;
const ownerPid = process.env.CIRCLES_APPROVED_SCHEMA_OWNER_PID;
if (
  !socket ||
  !/^\/tmp\/circles-schema-b22-approved-product-schema\.[A-Za-z0-9_-]+$/.test(
    socket,
  ) ||
  resolve(socket) !== socket ||
  !ownerPid ||
  readFileSync(`${socket}/.schema-owned`, "utf8") !== `${ownerPid}\n`
) {
  throw new Error(
    "Only the newly owned finite approved-product-schema harness socket is allowed",
  );
}
const pool = new Pool({
  host: socket,
  port: 55561,
  user: "postgres",
  database: "postgres",
  max: 1,
  connectionTimeoutMillis: 2000,
  statement_timeout: 5000,
  lock_timeout: 2000,
});
const db = drizzle(pool, { schema: databaseSchema });

beforeAll(async () => {
  const verifier = new Pool({
    host: socket,
    port: 55561,
    user: "fixture_superuser",
    database: "postgres",
    max: 1,
    connectionTimeoutMillis: 2000,
    statement_timeout: 5000,
  });
  try {
    const result = await verifier.query(
      "SELECT current_setting('data_directory') AS data, current_setting('listen_addresses') AS listen, current_setting('server_version') AS version LIMIT 1",
    );
    expect(result.rows[0]).toEqual({
      data: `${socket}/data`,
      listen: "",
      version: "17.11",
    });
  } finally {
    await verifier.end();
  }
});
afterAll(async () => {
  await pool.end();
});

async function runtimeTransaction<T>(
  work: Parameters<typeof db.transaction<T>>[0],
): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`SET LOCAL ROLE circles_app_runtime`);
    const result = await tx.execute(sql`SELECT current_user AS role LIMIT 1`);
    expect(result.rows[0]?.role).toBe("circles_app_runtime");
    return work(tx);
  });
}

describe("approved-product-schema actual service INSERTs", () => {
  it("allocates a new user with database defaults and never self-approves", async () => {
    await runtimeTransaction((tx) =>
      upsertUserInTransaction(tx, {
        openId: "approved-service-new",
        name: "O'Brien $1 ; untouched",
        email: "service@example.test",
        operatorVerified: true,
      }),
    );
    const result = await pool.query(
      'SELECT id, name, role, "operatorVerified", "createdAt", "updatedAt", "lastSignedIn" FROM circles_app.users WHERE "openId"=$1 LIMIT 1',
      ["approved-service-new"],
    );
    expect(result.rows[0].id).toBeGreaterThan(0);
    expect(result.rows[0].name).toBe("O'Brien $1 ; untouched");
    expect(result.rows[0].role).toBe("user");
    expect(result.rows[0].operatorVerified).toBe(false);
    expect(result.rows[0].createdAt).toBeInstanceOf(Date);
    expect(result.rows[0].updatedAt).toBeInstanceOf(Date);
    expect(result.rows[0].lastSignedIn).toBeInstanceOf(Date);
    expect(seams.feature).toHaveBeenCalledWith(
      expect.anything(),
      "registrationsOpen",
    );
  });

  it("updates only supplied old fields without changing verified badge, ID or omitted email", async () => {
    await pool.query(
      'UPDATE circles_app.users SET "operatorVerified"=true, role=\'admin\' WHERE "openId"=$1',
      ["approved-service-new"],
    );
    const original = await pool.query(
      'SELECT id, email, "createdAt" FROM circles_app.users WHERE "openId"=$1 LIMIT 1',
      ["approved-service-new"],
    );
    seams.feature.mockClear();
    await runtimeTransaction((tx) =>
      upsertUserInTransaction(tx, {
        openId: "approved-service-new",
        name: "Updated",
        operatorVerified: false,
      }),
    );
    const result = await pool.query(
      'SELECT id, name, email, role, "operatorVerified", "createdAt" FROM circles_app.users WHERE "openId"=$1 LIMIT 1',
      ["approved-service-new"],
    );
    expect(result.rows[0]).toMatchObject({
      ...original.rows[0],
      name: "Updated",
      role: "admin",
      operatorVerified: true,
    });
    expect(seams.feature).not.toHaveBeenCalled();
  });

  it("preserves explicit null clearing, explicit role and supplied lastSignedIn upsert behavior", async () => {
    const signedIn = new Date("2021-01-01T00:00:00Z");
    await runtimeTransaction((tx) =>
      upsertUserInTransaction(tx, {
        openId: "approved-service-new",
        email: null,
        loginMethod: null,
        role: "user",
        lastSignedIn: signedIn,
      }),
    );
    const result = await pool.query(
      'SELECT email, "loginMethod", role, "lastSignedIn", "operatorVerified" FROM circles_app.users WHERE "openId"=$1 LIMIT 1',
      ["approved-service-new"],
    );
    expect(result.rows[0]).toEqual({
      email: null,
      loginMethod: null,
      role: "user",
      lastSignedIn: signedIn,
      operatorVerified: true,
    });
  });

  it("creates a circle unpaused, with trim/defaults, generated ID and owner membership", async () => {
    const circleId = await runtimeTransaction((tx) =>
      createCircleInTransaction(tx, 810001, {
        name: "  O'Brien $1 ; Circle  ",
        description: "  Private description  ",
        category: "  art  ",
        privacy: "private",
      }),
    );
    const result = await pool.query(
      'SELECT id, "ownerId", name, description, category, privacy, image, color, space, paused, "welcomeMessage", rules, "pinnedPostId", "createdAt", "updatedAt" FROM circles_app.circles WHERE id=$1 LIMIT 1',
      [circleId],
    );
    expect(result.rows[0]).toMatchObject({
      id: circleId,
      ownerId: 810001,
      name: "O'Brien $1 ; Circle",
      description: "Private description",
      category: "art",
      privacy: "private",
      image: "",
      color: "#ED604A",
      space: "adult",
      paused: false,
      welcomeMessage: "",
      rules: [],
      pinnedPostId: null,
    });
    expect(result.rows[0].createdAt).toBeInstanceOf(Date);
    expect(result.rows[0].updatedAt).toBeInstanceOf(Date);
    const membership = await pool.query(
      'SELECT "circleId", "userId", role FROM circles_app.memberships WHERE "circleId"=$1 LIMIT 1',
      [circleId],
    );
    expect(membership.rows[0]).toEqual({
      circleId,
      userId: 810001,
      role: "owner",
    });
    expect(seams.feature).toHaveBeenCalledWith(
      expect.anything(),
      "circleCreationEnabled",
    );
    expect(seams.claim).toHaveBeenCalledWith(expect.anything(), null);
  });

  it("retains explicit circle image/color values and does not change existing paused circles", async () => {
    await pool.query(
      "UPDATE circles_app.circles SET paused=true WHERE id=810101",
    );
    const circleId = await runtimeTransaction((tx) =>
      createCircleInTransaction(tx, 810001, {
        name: "Second",
        description: "",
        category: "design",
        privacy: "public",
        image: "  /image  ",
        color: "  blue  ",
      }),
    );
    const result = await pool.query(
      "SELECT image, color, paused FROM circles_app.circles WHERE id=$1 LIMIT 1",
      [circleId],
    );
    expect(result.rows[0]).toEqual({
      image: "/image",
      color: "blue",
      paused: false,
    });
    const original = await pool.query(
      "SELECT paused FROM circles_app.circles WHERE id=810101 LIMIT 1",
    );
    expect(original.rows[0].paused).toBe(true);
  });
});

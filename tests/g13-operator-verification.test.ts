import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { Pool } from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import * as schema from "../drizzle/schema";

const seam = vi.hoisted(() => ({ db: null as unknown }));
vi.mock("../server/db", () => ({ getDb: async () => seam.db }));
const { getProfile, getDisplayProfile, findProfile, updateProfile } =
  await import("../server/social-profiles");

it("keeps the consumer badge out of profile drafts and inside authorized profile identity", () => {
  const core = readFileSync(
    new URL("../server/social-core.ts", import.meta.url),
    "utf8",
  );
  const profiles = readFileSync(
    new URL("../server/social-profiles.ts", import.meta.url),
    "utf8",
  );
  const screen = readFileSync(
    new URL("../components/profile-screen.tsx", import.meta.url),
    "utf8",
  );
  expect(core).toContain("operatorVerified: users.operatorVerified");
  expect(core).toContain('typeof profile.operatorVerified === "boolean"');
  expect(
    profiles.slice(
      profiles.indexOf("export async function updateProfile"),
      profiles.indexOf("export async function toggleFollow"),
    ),
  ).not.toContain("operatorVerified");
  expect(screen).toContain(
    "<OperatorApprovedBadge operatorVerified={p.operatorVerified} />",
  );
  expect(screen.indexOf('testID="profile-identity"')).toBeLessThan(
    screen.indexOf("<OperatorApprovedBadge"),
  );
});

const socket = process.env.CIRCLES_G13_TEST_SOCKET;
if (socket && !/^\/tmp\/circles-schema-b22-g13\.[A-Za-z0-9_-]+$/.test(socket)) {
  throw new Error(
    "G13 accepts only its exclusive owned Unix socket, never a DSN",
  );
}

describe.skipIf(!socket)(
  "G13 actual runtime-role profile SQL (no HTTP/device/provider proof)",
  () => {
    let owner: Pool;
    let runtime: Pool;
    beforeAll(async () => {
      owner = new Pool({
        host: socket,
        port: 55561,
        user: "fixture_superuser",
        database: "postgres",
        max: 2,
        connectionTimeoutMillis: 2000,
        query_timeout: 5000,
      });
      runtime = new Pool({
        host: socket,
        port: 55561,
        user: "fixture_superuser",
        database: "postgres",
        max: 2,
        connectionTimeoutMillis: 2000,
        query_timeout: 5000,
        options:
          "-c role=circles_app_runtime -c statement_timeout=5000 -c lock_timeout=2000",
      });
      const identity = await owner.query(
        "SELECT current_setting('data_directory') AS directory, current_setting('server_version') AS version, current_setting('listen_addresses') AS listen LIMIT 1",
      );
      expect(identity.rows[0]).toEqual({
        directory: `${socket}/data`,
        version: "17.11",
        listen: "",
      });
      const authority = await runtime.query(
        "SELECT current_user AS actor LIMIT 1",
      );
      expect(authority.rows[0]).toEqual({
        actor: "circles_app_runtime",
      });
      seam.db = drizzle(runtime, { schema });
      await owner.query(`INSERT INTO circles_app.users(id,"openId",name,"operatorVerified") VALUES (7131,'g13-projection-viewer','Viewer',false),(7132,'g13-projection-approved','Approved',true),(7133,'g13-projection-ordinary','Ordinary',false),(7134,'g13-projection-fallback','Fallback',true),(7135,'g13-projection-teen','Teen',true);
INSERT INTO circles_app.profiles("userId",name,handle,bio,avatar) VALUES (7131,'Viewer','g13-viewer','',''),(7132,'Approved','g13-approved','',''),(7133,'Ordinary','g13-ordinary','',''),(7135,'Teen','g13-teen','','');
INSERT INTO circles_app."userAgeRecords"("userId","dateOfBirth",status,"verificationMethod","verificationStatus") VALUES (7131,'1990-01-01','accepted','self_declared','self_declared'),(7132,'1990-01-01','accepted','self_declared','self_declared'),(7133,'1990-01-01','accepted','self_declared','self_declared'),(7135,(CURRENT_DATE - interval '17 years')::date,'accepted','self_declared','self_declared');`);
    });
    afterAll(async () => {
      seam.db = null;
      await runtime?.end();
      await owner?.end();
    });

    it("projects only a public boolean without exposing age/email/role/provider data", async () => {
      const profile = await findProfile(7132, 7131);
      expect(profile).toMatchObject({ id: 7132, operatorVerified: true });
      for (const privateKey of [
        "role",
        "email",
        "verificationStatus",
        "dateOfBirth",
        "openId",
        "loginMethod",
      ])
        expect(profile).not.toHaveProperty(privateKey);
      expect(await getProfile(7133)).toMatchObject({
        id: 7133,
        operatorVerified: false,
      });
    });
    it("projects a source true in read-only author fallback without creating a profile", async () => {
      expect(await getDisplayProfile(7134)).toMatchObject({
        id: 7134,
        operatorVerified: true,
      });
      expect(
        (
          await owner.query(
            'SELECT count(*)::int AS n FROM circles_app.profiles WHERE "userId"=7134 LIMIT 1',
          )
        ).rows[0].n,
      ).toBe(0);
    });
    it("does not let a badge bypass guest, age-space, block, or suspension visibility", async () => {
      expect(await findProfile(7132, null)).toBeNull();
      expect(await findProfile(7135, 7131)).toBeNull();
      await owner.query(
        'INSERT INTO circles_app."userBlocks"("blockerId","blockedId") VALUES (7131,7132)',
      );
      expect(await findProfile(7132, 7131)).toBeNull();
      await owner.query(
        'DELETE FROM circles_app."userBlocks" WHERE "blockerId"=7131 AND "blockedId"=7132; INSERT INTO circles_app."accountSuspensions"("userId",reason) VALUES (7132,\'synthetic\')',
      );
      expect(await findProfile(7132, 7131)).toBeNull();
      await owner.query(
        'DELETE FROM circles_app."accountSuspensions" WHERE "userId"=7132',
      );
    });
    it("drops an injected consumer badge draft field and preserves source authority", async () => {
      const draft = {
        name: "Changed",
        handle: "g13-approved",
        bio: "updated",
        operatorVerified: false,
      };
      expect(await updateProfile(7132, draft)).toMatchObject({
        name: "Changed",
        operatorVerified: true,
      });
      expect(
        (
          await owner.query(
            'SELECT "operatorVerified",role::text,"loginMethod" FROM circles_app.users WHERE id=7132 LIMIT 1',
          )
        ).rows[0],
      ).toEqual({ operatorVerified: true, role: "user", loginMethod: null });
    });
    it("reflects a later approved badge removal in a fresh public read", async () => {
      await owner.query(
        'UPDATE circles_app.users SET "operatorVerified"=false WHERE id=7132',
      );
      expect(await findProfile(7132, 7131)).toMatchObject({
        id: 7132,
        operatorVerified: false,
      });
    });
  },
);

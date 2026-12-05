#!/usr/bin/env node
/** Opt-in HTTP → actual OAuth routes/SDK/store/RuntimeRolePool → disposable PG17.
 * Two child API processes, one shared DB. No remote DSN or provider is accepted.
 * Test-only esbuild module seam supplies loopback PoolConfig instead of the
 * production Supabase-only connection parser; all database/auth source is real.
 */
import assert from "node:assert/strict";
import { spawn, execFileSync } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, readFile, rm, realpath } from "node:fs/promises";
import { tmpdir } from "node:os";
import { createServer } from "node:net";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import pg from "pg";
const BIN = process.env.CIRCLES_PG17_BIN || "/usr/lib/postgresql/17/bin";
const ROOT = fileURLToPath(new URL("../", import.meta.url));
const safeEnv = () => ({
  HOME: process.env.HOME,
  TMPDIR: process.env.TMPDIR,
  PATH: process.env.PATH,
  LANG: "C.UTF-8",
  LC_ALL: "C.UTF-8",
});
async function freePort() {
  const listener = createServer();
  listener.listen(0, "127.0.0.1");
  await once(listener, "listening");
  const port = listener.address().port;
  await new Promise((resolveClose) => listener.close(resolveClose));
  assert(![3000, 8081].includes(port));
  return port;
}
function tool(name, args) {
  return execFileSync(join(BIN, name), args, {
    env: safeEnv(),
    timeout: 30000,
    stdio: "pipe",
    encoding: "utf8",
  });
}
async function startInstance(bundle) {
  const child = spawn(process.execPath, [bundle], {
    cwd: ROOT,
    env: {
      ...safeEnv(),
      NODE_ENV: "test",
      CIRCLES_OAUTH_LOCAL_PG17: "1",
      CIRCLES_PLATFORM_SETTINGS_ENABLED: "false",
      CIRCLES_APP_ID: "oauth-multi-instance-fixture",
      CIRCLES_SESSION_SECRET:
        "synthetic-local-oauth-shared-signing-key-never-production",
      CIRCLES_OAUTH_API_URL: "https://oauth.synthetic.invalid",
      CIRCLES_OAUTH_PORTAL_URL: "https://oauth.synthetic.invalid",
      // Native flows need an operator-declared server callback origin (never inferred from Host).
      OAUTH_CALLBACK_ORIGIN: "https://api.synthetic.invalid",
      FRONTEND_ORIGIN: "https://web.synthetic.invalid",
    },
    stdio: ["ignore", "ignore", "pipe", "ipc"],
  });
  // Provider/network diagnostics are never forwarded; failures are value-free.
  child.stderr.resume();
  child.on("error", () => {});
  const instance = { child, port: 0, stopped: false, providerCalls: null };
  child.on("message", (message) => {
    if (/^[0-9A-Z]{5}$/.test(message.sqlstate ?? ""))
      console.log(`Fixture SQLSTATE: ${message.sqlstate}`);
    if (message.stopped) {
      instance.stopped = true;
      instance.providerCalls = message.providerCalls;
    }
  });
  try {
    const ready = await new Promise((resolveReady, reject) => {
      const timer = setTimeout(
        () => reject(new Error("ApiStartupTimeout")),
        20000,
      );
      child.once("exit", () => {
        clearTimeout(timer);
        reject(new Error("ApiStartupFailed"));
      });
      child.once("error", () => {
        clearTimeout(timer);
        reject(new Error("ApiStartupFailed"));
      });
      child.once("message", (message) => {
        clearTimeout(timer);
        resolveReady(message);
      });
    });
    assert(
      ready.ready &&
        ready.pid === child.pid &&
        ready.role === "circles_app_runtime",
    );
    instance.port = ready.port;
    assert(
      Number.isInteger(instance.port) && ![3000, 8081].includes(instance.port),
    );
    return instance;
  } catch (error) {
    child.kill("SIGKILL");
    if (child.exitCode === null && child.signalCode === null)
      await once(child, "exit");
    throw error;
  }
}
async function stopInstance(instance) {
  if (
    !instance ||
    instance.child.exitCode !== null ||
    instance.child.signalCode !== null
  )
    return;
  const timer = setTimeout(() => instance.child.kill("SIGKILL"), 5000);
  instance.child.kill("SIGTERM");
  await once(instance.child, "exit");
  clearTimeout(timer);
  assert(instance.stopped, "ApiCleanupFailed");
}
async function request(instance, path, headers = {}, method = "GET", body) {
  assert(path.startsWith("/api/"));
  return fetch(`http://127.0.0.1:${instance.port}${path}`, {
    headers,
    method,
    body: body === undefined ? undefined : JSON.stringify(body),
    redirect: "manual",
    signal: AbortSignal.timeout(10000),
  });
}
async function nativeStart(instance) {
  const response = await request(instance, "/api/oauth/mobile/start");
  assert.equal(response.status, 200);
  const flow = await response.json();
  assert.equal(flow.expiresIn, 600);
  const state = new URL(flow.authorizationUrl).searchParams.get("state");
  assert(state && flow.flowToken);
  return { state, flowToken: flow.flowToken };
}
// Current native sign-in is two steps, both on real routes:
//   1. the provider returns to the server callback, which atomically consumes the pending
//      flow (one DELETE ... RETURNING shared by every API process) and redirects to the app
//      with a sealed `handoff` only the initiating flow can redeem;
//   2. the app posts that handoff plus the flow token to /api/oauth/mobile/exchange.
// The retired /api/oauth/mobile route (410) is no longer used.
// One-shot browser/provider callback: consumes the pending state, returns the sealed handoff.
async function nativeHandoff(instance, flow) {
  const callback = await request(
    instance,
    `/api/oauth/callback?code=synthetic-code&state=${encodeURIComponent(flow.state)}`,
  );
  const location = callback.headers.get("location");
  return location ? new URL(location).searchParams.get("handoff") : null;
}
// Redeem an existing handoff with a given flow token (the exchange step, repeatable).
async function nativeRedeem(instance, handoff, flow) {
  return request(
    instance,
    "/api/oauth/mobile/exchange",
    {
      "x-circles-oauth-flow": flow.flowToken,
      "content-type": "application/json",
    },
    "POST",
    { handoff },
  );
}
async function nativeComplete(instance, flow) {
  const callback = await request(
    instance,
    `/api/oauth/callback?code=synthetic-code&state=${encodeURIComponent(flow.state)}`,
  );
  const location = callback.headers.get("location");
  if (callback.status !== 302 || !location) return callback;
  const handoff = new URL(location).searchParams.get("handoff");
  if (!handoff) return callback;
  return request(
    instance,
    "/api/oauth/mobile/exchange",
    {
      "x-circles-oauth-flow": flow.flowToken,
      "content-type": "application/json",
    },
    "POST",
    { handoff },
  );
}
export async function runDrill() {
  const evidence = {
    suite: "oauth-two-process-local-pg17",
    passed: false,
    cases: 0,
    postgres_major: 17,
    production_access: false,
    provider: "strict-in-process-Axios-adapter",
    connection_seam: "test-bundle-loopback-PoolConfig-only",
    cleanup: {},
  };
  let directory;
  let bundleDirectory;
  let started = false;
  let admin;
  let a;
  let b;
  let a2;
  const step = async (name, work) => {
    await work();
    evidence.cases++;
    console.log(`PASS ${name}`);
  };
  try {
    assert.equal(
      process.env.CIRCLES_OAUTH_LOCAL_PG17,
      "1",
      "ExplicitOptInRequired",
    );
    assert.match(tool("initdb", ["--version"]), /PostgreSQL\) 17\./);
    directory = await mkdtemp(join(tmpdir(), "circles-oauth-shared-pg17-"));
    const data = join(directory, "data");
    const port = await freePort();
    tool("initdb", [
      "-D",
      data,
      "-A",
      "trust",
      "-U",
      "postgres",
      "--no-locale",
      "-E",
      "UTF8",
    ]);
    started = true;
    tool("pg_ctl", [
      "-D",
      data,
      "-l",
      join(directory, "postgres.log"),
      "-o",
      `-h 127.0.0.1 -p ${port} -c unix_socket_directories= -c statement_timeout=8000`,
      "-w",
      "start",
    ]);
    admin = new pg.Client({
      host: "127.0.0.1",
      port,
      user: "postgres",
      database: "postgres",
      connectionTimeoutMillis: 5000,
    });
    await admin.connect();
    const version = await admin.query(
      "SELECT current_setting('server_version_num')::integer AS version LIMIT 1",
    );
    assert(
      version.rows[0].version >= 170000 && version.rows[0].version < 180000,
    );
    await admin.query(
      "CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN;",
    );
    // Auth-only selected predecessor SQL, not the full moderation/cron/health lineage.
    // The current SDK requires database-ordered session authority, including legacy OAuth.
    await admin.query(
      "SET circles.dbpolicy_approval = 'DBPOLICY_OWNER_APPROVED_V1'",
    );
    for (const path of [
      "drizzle/postgres/0000_circles_app.sql",
      "operations/migrations/0002_circles_auth_oauth_pending.sql",
      "operations/migrations/0014_circles_email_identity.sql",
      "operations/migrations/0037_circles_age_spaces.sql",
      "operations/migrations/0062_circles_auth_age_erasure.sql",
    ])
      await admin.query(await readFile(join(ROOT, path), "utf8"));
    // Existing synthetic identity avoids unrelated onboarding/platform activation.
    await admin.query(
      `INSERT INTO circles_app.users (id, "openId", name, email, "loginMethod") VALUES (42, 'fixture-oauth-actor', 'Synthetic OAuth actor', 'oauth@example.test', 'email')`,
    );
    bundleDirectory = await mkdtemp(join(ROOT, "scripts", ".oauth-pg17-"));
    const bundle = join(bundleDirectory, "instance.mjs");
    const configPath = resolve(ROOT, "server/_core/postgres-config.mjs");
    await build({
      entryPoints: [join(ROOT, "scripts/fixtures/oauth-api-instance.mjs")],
      outfile: bundle,
      bundle: true,
      platform: "node",
      format: "esm",
      packages: "external",
      logLevel: "silent",
      plugins: [
        {
          name: "disposable-loopback-database-only",
          setup(builder) {
            builder.onLoad(
              { filter: /postgres-config\.mjs$/ },
              async ({ path }) => {
                assert.equal(resolve(path), configPath);
                return {
                  contents: `
            export const RUNTIME_ROLE = 'circles_app_runtime';
            export const PROPOSED_RUNTIME_BOOTSTRAP_PRINCIPAL = 'circles_app_login';
            export function getPostgresConnectionOptions() {
              if (process.env.CIRCLES_OAUTH_LOCAL_PG17 !== '1') throw new Error('FixtureOptInRequired');
              return {host:'127.0.0.1',port:${port},user:'postgres',database:'postgres',max:4,connectionTimeoutMillis:5000,statement_timeout:8000};
            }
          `,
                  loader: "js",
                };
              },
            );
          },
        },
      ],
    });
    a = await startInstance(bundle);
    b = await startInstance(bundle);
    assert.notEqual(a.child.pid, b.child.pid);
    assert.notEqual(a.port, b.port);
    evidence.independent_processes = true;
    let first;
    let token;
    await step(
      "native start on A persists only fingerprints in private PostgreSQL",
      async () => {
        first = await nativeStart(a);
        const rows = await admin.query(
          "SELECT state_fingerprint, flow_token_fingerprint, flow_kind FROM circles_auth.oauth_pending_states LIMIT 5",
        );
        assert.equal(rows.rows.length, 1);
        assert.equal(rows.rows[0].flow_kind, "native");
        assert.match(rows.rows[0].state_fingerprint, /^[0-9a-f]{64}$/);
        assert.match(rows.rows[0].flow_token_fingerprint, /^[0-9a-f]{64}$/);
        assert(!JSON.stringify(rows.rows).includes(first.flowToken));
      },
    );
    await step(
      "stop initiating A, finish native sign-in on B using real SDK/session store",
      async () => {
        await stopInstance(a);
        const response = await nativeComplete(b, first);
        assert.equal(response.status, 200);
        const body = await response.json();
        token = body.app_session_id;
        assert.equal(typeof token, "string");
        assert.equal(body.user.id, 42);
        assert(!JSON.stringify(body).includes("synthetic-provider-token"));
        const rows = await admin.query(
          "SELECT state_fingerprint FROM circles_auth.oauth_pending_states LIMIT 5",
        );
        assert.equal(rows.rows.length, 0);
      },
    );
    a2 = await startInstance(bundle);
    await step(
      "new A process validates B-issued persisted application session",
      async () => {
        const response = await request(a2, "/api/auth/me", {
          authorization: `Bearer ${token}`,
        });
        assert.equal(response.status, 200);
        assert.equal((await response.json()).user.id, 42);
      },
    );
    await step(
      "same native flow cannot replay on either API process",
      async () => {
        for (const instance of [a2, b])
          assert.equal((await nativeComplete(instance, first)).status, 400);
      },
    );
    await step(
      "wrong native flow token is refused at exchange and leaves the handoff usable",
      async () => {
        // The callback is one-shot per flow: it consumes the pending state and yields a sealed
        // handoff. A wrong flow token must be refused at the exchange, and the same handoff must
        // still redeem with the exact token. Re-running the callback here would consume the state.
        const flow = await nativeStart(a2);
        const handoff = await nativeHandoff(b, flow);
        assert.equal(
          (
            await nativeRedeem(b, handoff, {
              ...flow,
              flowToken: "x".repeat(43),
            })
          ).status,
          400,
        );
        assert.equal((await nativeRedeem(b, handoff, flow)).status, 200);
      },
    );
    await step(
      "expired database pending state rejected on the other process",
      async () => {
        const flow = await nativeStart(a2);
        await admin.query(
          "UPDATE circles_auth.oauth_pending_states SET created_at = now() - interval '20 minutes', expires_at = now() - interval '1 minute'",
        );
        assert.equal((await nativeComplete(b, flow)).status, 400);
      },
    );
    await step(
      "web signed cookie and continuation created on A complete once on B",
      async () => {
        const path =
          "/api/oauth/start?" +
          new URLSearchParams({
            redirectUri: "https://web.synthetic.invalid/api/oauth/callback",
            frontendOrigin: "https://web.synthetic.invalid",
            continuation: "/account/email",
          });
        const start = await request(a2, path);
        assert.equal(start.status, 302);
        const cookies = start.headers
          .getSetCookie()
          .map((cookie) => cookie.split(";")[0])
          .join("; ");
        const state = new URL(start.headers.get("location")).searchParams.get(
          "state",
        );
        const callback = `/api/oauth/callback?code=synthetic-code&state=${encodeURIComponent(state)}`;
        assert.equal((await request(b, callback)).status, 400);
        const result = await request(b, callback, { cookie: cookies });
        assert.equal(result.status, 302);
        assert.equal(
          result.headers.get("location"),
          "https://web.synthetic.invalid/account/email",
        );
        assert(
          result.headers
            .getSetCookie()
            .some(
              (cookie) =>
                cookie.includes("HttpOnly") &&
                cookie.startsWith("circles_local_session_252278368451773="),
            ),
        );
        assert.equal(
          (await request(a2, callback, { cookie: cookies })).status,
          400,
        );
      },
    );
    await step(
      "racing callbacks on A and B authorize exactly one code exchange",
      async () => {
        const flow = await nativeStart(a2);
        const responses = await Promise.all([
          nativeComplete(a2, flow),
          nativeComplete(b, flow),
        ]);
        assert.deepEqual(
          responses.map((response) => response.status).sort(),
          [200, 400],
        );
      },
    );
    await step(
      "logout revocation on A invalidates copied session immediately on B",
      async () => {
        assert.equal(
          (
            await request(
              a2,
              "/api/auth/logout",
              { authorization: `Bearer ${token}` },
              "POST",
            )
          ).status,
          200,
        );
        assert.equal(
          (
            await request(b, "/api/auth/me", {
              authorization: `Bearer ${token}`,
            })
          ).status,
          401,
        );
      },
    );
    await step(
      "actual private OAuth migration denies public roles and runtime UPDATE",
      async () => {
        const result = await admin.query(`SELECT
        has_schema_privilege('anon', 'circles_auth', 'USAGE') AS anon,
        has_schema_privilege('authenticated', 'circles_auth', 'USAGE') AS authenticated,
        has_table_privilege('circles_app_runtime', 'circles_auth.oauth_pending_states', 'UPDATE') AS runtime_update,
        relrowsecurity AS rls, relforcerowsecurity AS force_rls
        FROM pg_class WHERE oid = 'circles_auth.oauth_pending_states'::regclass LIMIT 1`);
        assert.deepEqual(result.rows, [
          {
            anon: false,
            authenticated: false,
            runtime_update: false,
            rls: true,
            force_rls: true,
          },
        ]);
      },
    );
    await step(
      "32-row expiry bound and concurrent starts work without UPDATE grants",
      async () => {
        await admin.query(
          "DELETE FROM circles_auth.oauth_pending_states WHERE expires_at <= now()",
        );
        await admin.query(`INSERT INTO circles_auth.oauth_pending_states
        (state_fingerprint, flow_kind, flow_token_fingerprint, redirect_uri, nonce, created_at, expires_at)
        SELECT lpad(i::text,64,'0'), 'native', lpad(('9' || i::text),64,'0'),
          'circles:///oauth/callback', repeat('x',43),
          now() - interval '30 minutes', now() - interval '20 minutes'
        FROM generate_series(1,40) AS i`);
        await nativeStart(a2);
        const count = await admin.query(
          "SELECT count(*)::integer AS count FROM circles_auth.oauth_pending_states WHERE expires_at <= now() LIMIT 1",
        );
        assert.equal(count.rows[0].count, 8);
        const flows = await Promise.all([nativeStart(a2), nativeStart(b)]);
        assert.equal(flows.length, 2);
        const remaining = await admin.query(
          "SELECT count(*)::integer AS count FROM circles_auth.oauth_pending_states WHERE expires_at <= now() LIMIT 1",
        );
        assert.equal(remaining.rows[0].count, 0);
      },
    );
    await step(
      "missing shared state table fails closed rather than using memory",
      async () => {
        await admin.query(
          "ALTER TABLE circles_auth.oauth_pending_states RENAME TO fixture_unavailable_pending_states",
        );
        try {
          assert.equal(
            (await request(b, "/api/oauth/mobile/start")).status,
            503,
          );
        } finally {
          await admin.query(
            "ALTER TABLE circles_auth.fixture_unavailable_pending_states RENAME TO oauth_pending_states",
          );
        }
      },
    );
    await stopInstance(a2);
    await stopInstance(b);
    const totalExchanges =
      a.providerCalls.exchange +
      a2.providerCalls.exchange +
      b.providerCalls.exchange;
    assert.equal(totalExchanges, 4); // valid native, correct-token native, web, one racer
    evidence.provider_exchanges = totalExchanges;
    evidence.passed = true;
  } catch (error) {
    evidence.failure_category =
      error?.name === "AssertionError"
        ? "AssertionFailed"
        : /^[A-Za-z]+$/.test(error?.message ?? "")
          ? error.message
          : "LocalFixtureFailed";
    evidence.failure_location = error?.stack?.match(
      /run-oauth-multi-instance-pg17\.mjs:\d+:\d+/,
    )?.[0];
    if (
      typeof error?.actual === "number" &&
      typeof error?.expected === "number"
    ) {
      evidence.actual_status = error.actual;
      evidence.expected_status = error.expected;
    }
  } finally {
    try {
      for (const instance of [a, a2, b]) await stopInstance(instance);
      evidence.cleanup.api_processes_stopped = true;
    } catch {
      evidence.cleanup.api_processes_stopped = false;
    }
    try {
      await admin?.end();
    } catch {
      /* Still stop the owned cluster below. */
    }
    try {
      if (started) {
        const data = join(directory, "data");
        const pid = (
          await readFile(join(data, "postmaster.pid"), "utf8")
        ).split("\n");
        const command = (
          await readFile(`/proc/${pid[0]}/cmdline`, "utf8")
        ).split("\0");
        assert.equal(pid[1], data);
        assert(command.includes(data));
        assert.equal(
          await realpath(command[0]),
          await realpath(join(BIN, "postgres")),
        );
        tool("pg_ctl", ["-D", data, "-m", "immediate", "-w", "stop"]);
      }
      evidence.cleanup.postgres_stopped = true;
    } catch {
      evidence.cleanup.postgres_stopped = false;
    }
    try {
      if (
        evidence.cleanup.api_processes_stopped &&
        evidence.cleanup.postgres_stopped
      ) {
        if (directory) await rm(directory, { recursive: true, force: true });
        if (bundleDirectory)
          await rm(bundleDirectory, { recursive: true, force: true });
        evidence.cleanup.fixture_removed = true;
      }
    } catch {
      evidence.cleanup.fixture_removed = false;
    }
    if (!Object.values(evidence.cleanup).every(Boolean))
      evidence.passed = false;
    console.log(JSON.stringify(evidence));
  }
  return evidence.passed ? 0 : 1;
}
if (process.env.CIRCLES_OAUTH_LOCAL_PG17 !== "1")
  console.log(
    "SKIP: set CIRCLES_OAUTH_LOCAL_PG17=1 for disposable two-process PostgreSQL 17 OAuth test",
  );
else process.exitCode = await runDrill();

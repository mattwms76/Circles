import { execFile } from "node:child_process";
import {
  chmod,
  copyFile,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  stat,
  symlink,
  writeFile,
} from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { afterEach, describe, expect, it } from "vitest";
import { loadLocalApiEnvironment } from "../scripts/lib/local-bootstrap.mjs";
import {
  createDefaultServices,
  DevSupervisor,
} from "../scripts/lib/dev-supervisor-core.mjs";

const root = process.cwd();
const execute = promisify(execFile);
const directories: string[] = [];
const active = new Set<DevSupervisor>();
const syntheticEnv = [
  'CIRCLES_APP_ID="local-synthetic-app"',
  'CIRCLES_SESSION_SECRET="local-synthetic-signing-marker-never-real"',
  'CIRCLES_OAUTH_API_URL="https://oauth.synthetic.invalid"',
  'SUPABASE_DATABASE_URL="synthetic-database-do-not-connect"',
  'CIRCLES_STORAGE_SECRET="synthetic-forge-key"',
  'DATABASE_URL="synthetic-legacy-file"',
  'DRIZZLE_DATABASE_URL="synthetic-admin-file"',
  'DOTENV_CONFIG_PATH="/synthetic/must-not-be-read"',
  'OWNER_OPEN_ID=""',
].join("\n");
async function directory() {
  const dir = await mkdtemp(
    path.join(tmpdir(), "remediation11-ops-bootstrap-"),
  );
  directories.push(dir);
  await Promise.all(
    ["home", "tmp", "cache"].map((name) =>
      mkdir(path.join(dir, name), { mode: 0o700 }),
    ),
  );
  return dir;
}
function cleanEnvironment(dir: string, extra: Record<string, string> = {}) {
  return {
    PATH: `${path.dirname(process.execPath)}:/usr/bin:/bin`,
    HOME: path.join(dir, "home"),
    TMPDIR: path.join(dir, "tmp"),
    XDG_CACHE_HOME: path.join(dir, "cache"),
    NODE_ENV: "development",
    ...extra,
  };
}
async function runNode(
  dir: string,
  args: string[],
  extra: Record<string, string> = {},
) {
  const environment = cleanEnvironment(dir, extra);
  return execute(
    "/usr/bin/env",
    [
      "-i",
      ...Object.entries(environment).map(([key, value]) => `${key}=${value}`),
      process.execPath,
      ...args,
    ],
    {
      cwd: dir,
      encoding: "utf8",
      timeout: 8_000,
      killSignal: "SIGKILL",
      maxBuffer: 64 * 1024,
    },
  );
}
async function sourceFixture(dir: string, index: string) {
  await mkdir(path.join(dir, "server/_core"), { recursive: true });
  await mkdir(path.join(dir, "scripts/lib"), { recursive: true });
  for (const file of [
    "server/_core/local-dev.ts",
    "server/_core/env.ts",
    "scripts/lib/local-bootstrap.mjs",
  ]) {
    await copyFile(path.join(root, file), path.join(dir, file));
  }
  // Resolve only this worker's pinned dependencies, not Preview or another clone.
  await symlink(
    path.join(root, "node_modules"),
    path.join(dir, "node_modules"),
    "dir",
  );
  await writeFile(path.join(dir, "package.json"), '{"type":"module"}\n');
  await writeFile(path.join(dir, ".env"), syntheticEnv, { mode: 0o600 });
  await writeFile(path.join(dir, "server/_core/index.ts"), index);
}
const snapshot = `import { ENV } from './env';
const snapshot = {
  appId: ENV.appId, signing: ENV.cookieSecret, provider: ENV.oAuthServerUrl,
  database: process.env.SUPABASE_DATABASE_URL, forge: ENV.storageSecret,
  legacyAbsent: !('DATABASE_URL' in process.env) && !('DRIZZLE_DATABASE_URL' in process.env),
  eagerLegacyAbsent: ENV.databaseUrl === '', dotenvDisabled: process.env.DOTENV_CONFIG_PATH === '/dev/null',
};`;
async function freePort() {
  const listener = createServer();
  return new Promise<number>((resolve, reject) => {
    listener.once("error", reject);
    listener.listen(0, "127.0.0.1", () => {
      const address = listener.address();
      if (
        !address ||
        typeof address === "string" ||
        [3000, 8081].includes(address.port)
      ) {
        listener.close(() => reject(new Error("Unsafe synthetic port")));
        return;
      }
      listener.close((error) =>
        error ? reject(error) : resolve(address.port),
      );
    });
  });
}
async function waitFor(predicate: () => Promise<boolean>) {
  const deadline = Date.now() + 5_000;
  while (Date.now() < deadline) {
    if (await predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error("Synthetic bootstrap fixture did not become ready");
}
afterEach(async () => {
  for (const supervisor of active)
    expect(await supervisor.stop("ops_test_cleanup")).toBe(true);
  active.clear();
  for (const dir of directories.splice(0))
    await rm(dir, { recursive: true, force: true });
});

describe(
  "OPS-02 protected local development bootstrap",
  { concurrent: false },
  () => {
    it("parses pinned dotenv syntax, prioritizes injected values including empty strings, and excludes both legacy URLs", async () => {
      const dir = await directory();
      await writeFile(
        path.join(dir, ".env"),
        `${syntheticEnv}\nexport QUOTED='a # b'\nCOMMENTED=value # comment\n`,
        { mode: 0o600 },
      );
      const env: Record<string, string> = {
        CIRCLES_APP_ID: "injected-synthetic",
        CIRCLES_SESSION_SECRET: "",
        DATABASE_URL: "synthetic-inherited",
        DRIZZLE_DATABASE_URL: "synthetic-inherited-admin",
      };
      loadLocalApiEnvironment(dir, env);
      expect(env.CIRCLES_APP_ID).toBe("injected-synthetic");
      expect(env.CIRCLES_SESSION_SECRET).toBe("");
      expect(env.SUPABASE_DATABASE_URL).toBe(
        "synthetic-database-do-not-connect",
      );
      expect(env.QUOTED).toBe("a # b");
      expect(env.COMMENTED).toBe("value");
      expect(env.DATABASE_URL).toBeUndefined();
      expect(env.DRIZZLE_DATABASE_URL).toBeUndefined();
      expect(env.DOTENV_CONFIG_PATH).toBe("/dev/null");
    });
    it("permits absent local files without replacing injected configuration", async () => {
      const dir = await directory();
      const env = {
        CIRCLES_APP_ID: "injected",
        DATABASE_URL: "excluded",
        DRIZZLE_DATABASE_URL: "excluded",
      };
      loadLocalApiEnvironment(dir, env);
      expect(env).toEqual({
        CIRCLES_APP_ID: "injected",
        DOTENV_CONFIG_PATH: "/dev/null",
      });
    });
    it("accepts exactly 64 KiB of protected dotenv input", async () => {
      const dir = await directory();
      const prefix = "CIRCLES_APP_ID=cap-synthetic\n#";
      await writeFile(
        path.join(dir, ".env"),
        prefix + "x".repeat(65_536 - Buffer.byteLength(prefix)),
        { mode: 0o600 },
      );
      const env: Record<string, string> = {};
      loadLocalApiEnvironment(dir, env);
      expect(env.CIRCLES_APP_ID).toBe("cap-synthetic");
    });
    it.each(["shared", "symlink", "directory", "oversize", "fifo"])(
      "fails closed without importing a synthetic entrypoint for %s local file",
      async (kind) => {
        const dir = await directory();
        await sourceFixture(
          dir,
          `import { writeFileSync } from 'node:fs'; writeFileSync('unsafe-import-marker', 'must-not-execute');`,
        );
        const file = path.join(dir, ".env");
        if (kind === "shared") await chmod(file, 0o644);
        if (kind === "symlink") {
          await rm(file);
          await writeFile(path.join(dir, "secret-target"), syntheticEnv, {
            mode: 0o600,
          });
          await symlink(path.join(dir, "secret-target"), file);
        }
        if (kind === "directory") {
          await rm(file);
          await mkdir(file);
        }
        if (kind === "oversize") await writeFile(file, "x".repeat(65_537));
        if (kind === "fifo") {
          await rm(file);
          await execute(
            "/usr/bin/env",
            [
              "-i",
              ...Object.entries(cleanEnvironment(dir)).map(
                ([key, value]) => `${key}=${value}`,
              ),
              "/usr/bin/mkfifo",
              "-m",
              "600",
              file,
            ],
            { timeout: 2_000 },
          );
        }
        let failed = false;
        try {
          await runNode(dir, [
            path.join(root, "node_modules/tsx/dist/cli.mjs"),
            "server/_core/local-dev.ts",
          ]);
        } catch (error) {
          failed = true;
          const result = error as {
            code: number;
            stdout: string;
            stderr: string;
          };
          expect(result.code).toBe(1);
          expect(result.stdout).toBe("");
          expect(result.stderr).not.toContain(
            "local-synthetic-signing-marker-never-real",
          );
          expect(result.stderr).not.toContain(
            "synthetic-database-do-not-connect",
          );
        }
        expect(failed).toBe(true);
        await expect(
          stat(path.join(dir, "unsafe-import-marker")),
        ).rejects.toMatchObject({ code: "ENOENT" });
      },
    );
    it("executes the exact direct local entrypoint before the actual eager ENV module with synthetic settings", async () => {
      const dir = await directory();
      await sourceFixture(
        dir,
        `${snapshot}\nconsole.log(JSON.stringify(snapshot));`,
      );
      const packageJson = JSON.parse(
        await readFile(path.join(root, "package.json"), "utf8"),
      );
      expect(packageJson.scripts["dev:server"]).toBe(
        "cross-env PORT=3000 NODE_ENV=development tsx watch server/_core/local-dev.ts",
      );
      const result = await runNode(
        dir,
        [
          path.join(root, "node_modules/tsx/dist/cli.mjs"),
          "server/_core/local-dev.ts",
        ],
        {
          CIRCLES_APP_ID: "injected-synthetic-app",
          DATABASE_URL: "synthetic-inherited-legacy",
          DRIZZLE_DATABASE_URL: "synthetic-inherited-admin",
        },
      );
      expect(JSON.parse(result.stdout)).toEqual({
        appId: "injected-synthetic-app",
        signing: "local-synthetic-signing-marker-never-real",
        provider: "https://oauth.synthetic.invalid",
        database: "synthetic-database-do-not-connect",
        forge: "synthetic-forge-key",
        legacyAbsent: true,
        eagerLegacyAbsent: true,
        dotenvDisabled: true,
      });
    });
    it("starts and cleans a finite named loopback child using the actual supervisor API bootstrap command", async () => {
      const dir = await directory();
      await sourceFixture(
        dir,
        `${snapshot}
import { writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
writeFileSync('bootstrap-result.json', JSON.stringify(snapshot), { mode: 0o600 });
const server = createServer((_request, response) => { response.writeHead(200); response.end('{}'); });
server.listen(Number(process.env.PORT), '127.0.0.1');
process.once('SIGTERM', () => server.close(() => process.exit(0)));`,
      );
      const port = await freePort();
      const [api] = createDefaultServices(dir);
      expect(api.args).toEqual(["watch", "server/_core/local-dev.ts"]);
      const supervisor = new DevSupervisor({
        projectDir: dir,
        stateDir: path.join(dir, "private-supervisor"),
        services: [
          {
            ...api,
            name: "ops_bootstrap_synthetic",
            port,
            command: path.join(root, "node_modules/.bin/tsx"),
            cleanEnvironment: true,
            env: {
              ...cleanEnvironment(dir),
              PORT: String(port),
              DATABASE_URL: "synthetic-service-legacy",
              DRIZZLE_DATABASE_URL: "synthetic-service-admin",
            },
          },
        ],
        intervalMs: 50,
        probeTimeoutMs: 100,
        startupGraceMs: 10_000,
        drainTimeoutMs: 2_000,
      });
      active.add(supervisor);
      try {
        await supervisor.start();
        await waitFor(
          async () =>
            (await supervisor.status()).services[0].readiness === "ready",
        );
        const result = JSON.parse(
          await readFile(path.join(dir, "bootstrap-result.json"), "utf8"),
        );
        expect(result).toMatchObject({
          appId: "local-synthetic-app",
          signing: "local-synthetic-signing-marker-never-real",
          database: "synthetic-database-do-not-connect",
          legacyAbsent: true,
          eagerLegacyAbsent: true,
          dotenvDisabled: true,
        });
        expect((await supervisor.status()).services[0].generation).toBe(1);
        expect(await supervisor.stop("ops_test_cleanup")).toBe(true);
        active.delete(supervisor);
        expect((await supervisor.status()).services[0].child).toBeNull();
      } finally {
        if (active.has(supervisor)) {
          expect(await supervisor.stop("ops_test_finally")).toBe(true);
          active.delete(supervisor);
        }
      }
    });
  },
);

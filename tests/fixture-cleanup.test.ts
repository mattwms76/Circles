import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import { describe, expect, it } from "vitest";

async function scenario(
  mode: "success" | "timeout" | "stop-failure" | "wrong-pid" | "missing-pid",
) {
  const root = join(process.cwd(), "synthetic-owned-remediation11-social-pg");
  const data = join(root, "data");
  const bin = "/usr/lib/postgresql/16/bin";
  const calls: string[] = [];
  const removed: string[] = [];
  const handlers = new Map<string, () => void>();
  let live = false;
  const imports: Record<string, unknown> = {
    "node:child_process": {
      execFileSync(_command: string, args: string[]) {
        calls.push(args.at(-1)!);
        if (args.includes("start")) {
          live = true;
          if (mode !== "success")
            throw new Error("synthetic startup acknowledgement timeout");
        }
        if (args.includes("stop")) {
          if (mode === "stop-failure")
            throw new Error("synthetic stop failure");
          live = false;
        }
      },
    },
    "node:fs": {
      existsSync(path: string) {
        return (
          path === join(bin, "initdb") ||
          (path === join(data, "postmaster.pid") &&
            live &&
            mode !== "missing-pid")
        );
      },
      mkdtempSync: () => root,
      mkdirSync() {},
      readdirSync: () => (live ? ["4242"] : []),
      readFileSync(path: string) {
        if (path === join(data, "postmaster.pid")) return `4242\n${data}\n`;
        if (path === "/proc/4242/cmdline")
          return `${bin}/postgres\0-D\0${mode === "wrong-pid" ? "/unrelated/cluster" : data}\0`;
        return "-- synthetic schema read; no real SQL";
      },
      rmSync(path: string) {
        expect(live).toBe(false);
        removed.push(path);
      },
    },
    "node:os": { tmpdir: () => dirname(root) },
    "node:path": { join },
    "node:net": {
      createServer: () => ({
        listen(_port: number, host: string, ready: () => void) {
          expect(host).toBe("127.0.0.1");
          ready();
        },
        address: () => ({ port: 45001 }),
        close: (done: () => void) => done(),
      }),
    },
    pg: {
      Pool: class {
        async query() {
          return { rows: [{ version: "16.15" }] };
        }
        async connect() {
          return { query: async () => ({ rows: [] }), release() {} };
        }
        async end() {}
      },
    },
    "drizzle-orm/node-postgres": { drizzle: () => ({}) },
    "./helpers/safety-pg-fixture": { SAFETY_FIXTURE_MIGRATIONS: [] },
    "./helpers/migration-chain": {
      replayLocalFixtureMigration: async () => undefined,
    },
    "../drizzle/schema": {},
    "../drizzle/activity-schema": {},
  };
  const module = {
    exports: {} as {
      startSocialPostgresFixture: () => Promise<{ stop: () => Promise<void> }>;
    },
  };
  const source = readFileSync(
    new URL("./social-pg-fixture.ts", import.meta.url),
    "utf8",
  );
  runInNewContext(
    ts.transpileModule(source, {
      fileName: "fixture.ts",
      compilerOptions: {
        target: ts.ScriptTarget.ES2022,
        module: ts.ModuleKind.CommonJS,
      },
    }).outputText,
    {
      module,
      exports: module.exports,
      require(name: string) {
        if (!(name in imports))
          throw new Error(`Unexpected fixture import ${name}`);
        return imports[name];
      },
      console: { error() {} },
      process: {
        once: (name: string, fn: () => void) => handlers.set(name, fn),
        off: (name: string) => handlers.delete(name),
        exit: () => {
          throw new Error("unexpected exit");
        },
      },
    },
    { timeout: 3000 },
  );
  let error: unknown;
  try {
    const fixture = await module.exports.startSocialPostgresFixture();
    await fixture.stop();
  } catch (caught) {
    error = caught;
  }
  return { calls, removed, handlers, live, error };
}

describe("IR-04 exact owned PostgreSQL fixture failure cleanup", () => {
  it.each(["success", "timeout"] as const)(
    "stops an owned partially or fully started cluster on %s and only then removes evidence",
    async (mode) => {
      const result = await scenario(mode);
      expect(result.calls).toContain("stop");
      expect(result.live).toBe(false);
      expect(result.removed).toHaveLength(1);
      expect(result.handlers.size).toBe(0);
      if (mode === "timeout")
        expect(String(result.error)).toContain("acknowledgement timeout");
    },
  );
  it.each(["stop-failure", "wrong-pid", "missing-pid"] as const)(
    "retains ownership evidence and handlers on unconfirmed %s without signaling another cluster",
    async (mode) => {
      const result = await scenario(mode);
      expect(result.error).toBeDefined();
      expect(result.live).toBe(true);
      expect(result.removed).toEqual([]);
      expect(result.handlers.size).toBe(3);
      if (mode !== "stop-failure") expect(result.calls).not.toContain("stop");
    },
  );
});

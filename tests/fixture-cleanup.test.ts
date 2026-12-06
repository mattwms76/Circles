import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import { describe, expect, it } from "vitest";

async function scenario(
  mode: "success" | "timeout" | "stop-failure" | "wrong-pid" | "missing-pid",
) {
  const root = join(process.cwd(), "synthetic-owned-circles-safety-pg");
  const data = join(root, "data");
  const socket = join(root, "socket");
  const bin = "/usr/lib/postgresql/17/bin";
  const calls: string[] = [];
  const removed: string[] = [];
  const handlers = new Map<string, () => void>();
  const files = new Map<string, string>();
  let live = false;
  let listening = false;
  const imports: Record<string, unknown> = {
    "node:child_process": {
      execFileSync(
        _command: string,
        args: string[],
        options: { env: Record<string, string> },
      ) {
        expect(options.env.PGPASSFILE).toBe("/nonexistent/no-pgpass");
        expect(options.env.PGSERVICEFILE).toBe("/nonexistent/no-pgservice");
        calls.push(args.at(-1)!);
        if (args.includes("start")) {
          expect(args[args.indexOf("-o") + 1]).toContain(
            `-h '' -p 55561 -k ${socket}`,
          );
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
          ["initdb", "postgres", "pg_ctl", "psql"].some(
            (name) => path === join(bin, name),
          ) ||
          (path === join(data, "postmaster.pid") &&
            live &&
            mode !== "missing-pid")
        );
      },
      mkdtempSync: () => root,
      mkdirSync() {},
      writeFileSync: (path: string, value: string) => files.set(path, value),
      readdirSync: () => (live ? ["4242"] : []),
      realpathSync: (path: string) =>
        path === "/proc/4242/exe" ? join(bin, "postgres") : path,
      readFileSync(path: string) {
        if (path === join(data, "postmaster.pid"))
          return `4242\n${data}\n0\n55561\n${socket}\n`;
        if (path === "/proc/4242/cmdline")
          return `${bin}/postgres\0-D\0${mode === "wrong-pid" ? "/unrelated/cluster" : data}\0`;
        return files.get(path) ?? "-- synthetic schema read; no real SQL";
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
        once() {},
        get listening() {
          return listening;
        },
        listen(_port: number, host: string, ready: () => void) {
          expect(host).toBe("127.0.0.1");
          listening = true;
          ready();
        },
        address: () => ({ port: 55561 }),
        close: (done: () => void) => {
          listening = false;
          done();
        },
      }),
    },
    pg: {
      Pool: class {
        on() {}
        async query() {
          return { rows: [{ version: "17.11", directory: data }] };
        }
        async end() {}
      },
    },
    "drizzle-orm/node-postgres": { drizzle: () => ({}) },
    "../../drizzle/schema": {},
    "../../drizzle/activity-schema": {},
    "../../drizzle/live-schema": {},
    "../../drizzle/safety-schema": {},
    "./safety-source-cohort": {},
    "./approved-products-source-fixture": {
      fixturePostgresEnvironment: () => ({
        PGPASSFILE: "/nonexistent/no-pgpass",
        PGSERVICEFILE: "/nonexistent/no-pgservice",
      }),
    },
  };
  const module = {
    exports: {} as {
      startSafetyPostgres: () => Promise<{ stop: () => Promise<void> }>;
    },
  };
  const source = readFileSync(
    new URL("./helpers/safety-pg-fixture.ts", import.meta.url),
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
      setTimeout,
      clearTimeout,
      process: {
        pid: 9001,
        env: {},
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
    const fixture = await module.exports.startSafetyPostgres();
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

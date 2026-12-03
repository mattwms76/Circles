import { readFileSync, statSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  hasLocalPostgres,
  nodeVersionOk,
  verifySteps,
} from "../scripts/verify.mjs";

const pkg = JSON.parse(readFileSync("package.json", "utf8")) as {
  scripts: Record<string, string>;
  engines: { node: string };
};

describe("local verify gate", () => {
  it("runs format, types and lint in the quick gate", () => {
    expect(verifySteps({ quick: true }).map(([, args]) => args[0])).toEqual([
      "format:check",
      "check",
      "lint:ci",
    ]);
  });

  it("mirrors the main CI job in the full gate and requires PostgreSQL suites when available", () => {
    const scripts = verifySteps({ postgres: true }).map(([, args]) => args[0]);
    expect(scripts).toEqual([
      "format:check",
      "check:env",
      "check",
      "lint:ci",
      "test:ci",
      "test:database-remediation",
      "build",
    ]);
    expect(
      verifySteps({ postgres: false }).map(([, args]) => args[0]),
    ).toContain("test");
    for (const script of scripts) expect(pkg.scripts[script]).toBeTruthy();
  });

  it("keeps lint at zero warnings", () => {
    const lint = verifySteps({ quick: true }).find(
      ([, a]) => a[0] === "lint:ci",
    );
    expect(lint?.[1]).toContain("--max-warnings=0");
  });

  it("refuses Node versions below the engines floor", () => {
    expect(pkg.engines.node).toBe(">=22.12.0");
    expect(nodeVersionOk("20.19.0")).toBe(false);
    expect(nodeVersionOk("22.11.9")).toBe(false);
    expect(nodeVersionOk("22.12.0")).toBe(true);
    expect(nodeVersionOk("24.1.0")).toBe(true);
  });

  it("detects a local PostgreSQL plus age and honours the skip switch", () => {
    const yes = () => true;
    const env = { PATH: "/usr/bin" } as unknown as NodeJS.ProcessEnv;
    expect(hasLocalPostgres(env, yes)).toBe(true);
    // PostgreSQL without the `age` CLI cannot run test:ci.
    expect(hasLocalPostgres(env, (p) => !String(p).endsWith("/age"))).toBe(
      false,
    );
    expect(
      hasLocalPostgres(
        {
          CIRCLES_VERIFY_SKIP_POSTGRES: "1",
          PATH: "/usr/bin",
        } as unknown as NodeJS.ProcessEnv,
        yes,
      ),
    ).toBe(false);
    expect(hasLocalPostgres({} as NodeJS.ProcessEnv, () => false)).toBe(false);
  });

  it("ships an executable pre-push hook that runs the quick gate", () => {
    const hook = readFileSync(".githooks/pre-push", "utf8");
    expect(hook).toContain("node scripts/verify.mjs --quick");
    expect(statSync(".githooks/pre-push").mode & 0o111).not.toBe(0);
    expect(pkg.scripts["hooks:install"]).toBe(
      "git config core.hooksPath .githooks",
    );
    expect(pkg.scripts.verify).toBe("node scripts/verify.mjs");
  });
});

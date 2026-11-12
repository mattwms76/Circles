import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

const root = path.resolve(import.meta.dirname, "..");
const scriptPath = path.join(root, "scripts/build-published-web.sh");
const originalSetting = process.env.CIRCLES_WEB_OUTPUT;

async function loadWebOutput(setting: string | undefined) {
  if (setting === undefined) {
    delete process.env.CIRCLES_WEB_OUTPUT;
  } else {
    process.env.CIRCLES_WEB_OUTPUT = setting;
  }
  vi.resetModules();
  const loaded = await import("../app.config");
  return loaded.default.web?.output;
}

afterEach(() => {
  if (originalSetting === undefined) {
    delete process.env.CIRCLES_WEB_OUTPUT;
  } else {
    process.env.CIRCLES_WEB_OUTPUT = originalSetting;
  }
  vi.resetModules();
});

describe("published web build", () => {
  it("keeps static output for Preview and selects single output only when asked", async () => {
    expect(await loadWebOutput(undefined)).toBe("static");
    expect(await loadWebOutput("")).toBe("static");
    expect(await loadWebOutput("static")).toBe("static");
    expect(await loadWebOutput("single")).toBe("single");
  });

  it("rejects an unknown output setting instead of guessing", async () => {
    await expect(loadWebOutput("server")).rejects.toThrow(
      'CIRCLES_WEB_OUTPUT must be "single" or "static" when set.',
    );
  });

  it("installs the locked dependencies with the pinned pnpm and exports one root document", () => {
    const script = readFileSync(scriptPath, "utf8");
    const packageManager = JSON.parse(
      readFileSync(path.join(root, "package.json"), "utf8"),
    ).packageManager as string;

    expect(packageManager).toBe(
      `pnpm@${/PNPM_VERSION="([^"]+)"/.exec(script)?.[1]}`,
    );
    expect(script).toMatch(/^set -eu$/m);
    expect(script).toContain("install --frozen-lockfile");
    expect(script).toContain("CIRCLES_WEB_OUTPUT=single");
    expect(script).toContain("--platform web");
    expect(script).toContain('OUTPUT_DIR="dist-web"');
    expect(script).toContain('[ ! -f "$OUTPUT_DIR/index.html" ]');
    expect(readFileSync(path.join(root, ".gitignore"), "utf8")).toMatch(
      /^\/dist-web\/$/m,
    );
    // Generated output must not fail `pnpm lint` / formatting after a local publish build.
    expect(
      readFileSync(path.join(root, "eslint.config.mjs"), "utf8"),
    ).toContain('"dist-web/**"');
    expect(readFileSync(path.join(root, ".prettierignore"), "utf8")).toMatch(
      /^dist-web\/$/m,
    );
    execFileSync("sh", ["-n", scriptPath]);
  });
});

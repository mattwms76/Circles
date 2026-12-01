import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { needsShellBackControl } from "../lib/app-navigation-state";

/**
 * Messages and Live are reached from the shell but are not bottom tabs, so on a narrow layout the
 * tab bar is hidden and there was no way back. The shell header owns that exit now.
 */
const root = path.resolve(import.meta.dirname, "..");
const read = (rel: string) => readFileSync(path.join(root, rel), "utf8");

describe("narrow-layout escape routes", () => {
  it("needs a back control on routes that hide the tab bar", () => {
    for (const route of [
      "/messages",
      "/chat/12",
      "/live",
      "/live/9",
      "/updates",
    ]) {
      expect(needsShellBackControl(route), route).toBe(true);
    }
  });

  it("does not add one to the four tab destinations", () => {
    for (const route of ["/", "/discover", "/circles", "/profile"]) {
      expect(needsShellBackControl(route), route).toBe(false);
    }
  });

  it("ignores query strings and trailing slashes", () => {
    expect(needsShellBackControl("/messages?filter=All")).toBe(true);
    expect(needsShellBackControl("/live/")).toBe(true);
    expect(needsShellBackControl(null)).toBe(false);
  });

  it("renders the control only on narrow layouts", () => {
    const shell = read("components/app-shell.tsx");
    expect(shell).toContain(
      "const showShellBack = !wide && needsShellBackControl(path);",
    );
    // Falls back to home when there is no history to pop, so it is never a dead button.
    expect(shell).toContain(
      'router.canGoBack() ? router.back() : router.replace("/")',
    );
    // And it is announced.
    expect(shell).toContain('label="Go back"');
  });
});

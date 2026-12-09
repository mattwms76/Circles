import { describe, expect, it } from "vitest";
import path from "node:path";
import {
  needsShellBackControl,
  shellBackFallback,
} from "../lib/app-navigation-state";
import { readLocalizedSource } from "./helpers/localized-source";

/**
 * Messages and Live are reached from the shell but are not bottom tabs, so on a narrow layout the
 * tab bar is hidden and there was no way back. The shell header owns that exit now.
 */
const root = path.resolve(import.meta.dirname, "..");
const read = (rel: string) => readLocalizedSource(path.join(root, rel), "utf8");

describe("narrow-layout escape routes", () => {
  it("needs a back control on routes that hide the tab bar", () => {
    for (const route of [
      "/messages",
      "/chat/12",
      "/live",
      "/live/9",
      "/updates",
      "/invite/Abcd1234",
      "/account/security",
      "/account/confirmed",
      "/account/graduation",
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

  it("falls back to the screen that would have opened each pushed route", () => {
    expect(shellBackFallback("/chat/12")).toBe("/messages");
    expect(shellBackFallback("/updates/preferences")).toBe("/updates");
    expect(shellBackFallback("/updates")).toBe("/");
    expect(shellBackFallback("/live/9")).toBe("/live");
    expect(shellBackFallback("/circle/4")).toBe("/circles");
    expect(shellBackFallback("/invite/Abcd1234")).toBe("/circles");
    expect(shellBackFallback("/person/2")).toBe("/discover");
    expect(shellBackFallback("/moderation/4")).toBe("/circle/4");
    expect(shellBackFallback("/account/security")).toBe("/profile");
    expect(shellBackFallback("/messages")).toBe("/");
  });

  it("renders the control only on narrow layouts", () => {
    const shell = read("components/app-shell.tsx");
    expect(shell).toContain(
      "const showShellBack = !wide && needsShellBackControl(path);",
    );
    // Falls back to the route's parent when there is no history to pop, so it is never a dead
    // button.
    expect(shell).toContain(
      ": router.replace(shellBackFallback(path) as Href)",
    );
    // And it is announced.
    expect(shell).toContain('label="Go back"');
  });
});

import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  canUseWindowEvents,
  dispatchWindowEvent,
  subscribeWindowEvent,
} from "../lib/window-events";

afterEach(() => vi.unstubAllGlobals());

describe("window event guard", () => {
  it("does not throw on React Native, where window exists without addEventListener", () => {
    // RN's global `window` is the JS global object: defined, but with no DOM event API.
    vi.stubGlobal("window", {});
    expect(canUseWindowEvents("ios")).toBe(false);
    expect(canUseWindowEvents("web")).toBe(false);
    const off = subscribeWindowEvent("web", "x", () => {});
    expect(() => off()).not.toThrow();
    expect(() =>
      subscribeWindowEvent("android", "x", () => {})(),
    ).not.toThrow();
    expect(dispatchWindowEvent("ios", "x")).toBe(false);
    expect(dispatchWindowEvent("web", "x")).toBe(false);
  });

  it("never touches window on native even when a polyfill adds the methods", () => {
    const add = vi.fn();
    vi.stubGlobal("window", {
      addEventListener: add,
      removeEventListener: vi.fn(),
    });
    subscribeWindowEvent("ios", "x", () => {});
    expect(add).not.toHaveBeenCalled();
  });

  it("subscribes, delivers, and unsubscribes on web", () => {
    const target = new EventTarget();
    vi.stubGlobal("window", {
      addEventListener: target.addEventListener.bind(target),
      removeEventListener: target.removeEventListener.bind(target),
      dispatchEvent: target.dispatchEvent.bind(target),
    });
    const handler = vi.fn();
    const off = subscribeWindowEvent("web", "circles:test", handler);
    expect(dispatchWindowEvent("web", "circles:test")).toBe(true);
    expect(handler).toHaveBeenCalledTimes(1);
    off();
    dispatchWindowEvent("web", "circles:test");
    expect(handler).toHaveBeenCalledTimes(1);
  });
});

function clientFiles(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) clientFiles(path, out);
    else if (/\.tsx?$/.test(name) && !/\.web\.tsx?$/.test(name)) out.push(path);
  }
  return out;
}

describe("client window-event call sites", () => {
  it("never call window add/remove/dispatchEvent directly in shared (native-bundled) code", () => {
    const offenders = ["app", "components", "hooks"]
      .flatMap((d) => clientFiles(d))
      .filter((file) =>
        /window\.(addEventListener|removeEventListener|dispatchEvent)\(/.test(
          readFileSync(file, "utf8"),
        ),
      );
    expect(offenders).toEqual([]);
  });

  it("discover subscribes through the platform-aware helper", () => {
    const source = readFileSync("app/(tabs)/discover.tsx", "utf8");
    expect(source).toContain("subscribeWindowEvent(Platform.OS");
    expect(source).not.toContain('typeof window === "undefined"');
  });
});

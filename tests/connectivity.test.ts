import { afterEach, describe, expect, it, vi } from "vitest";
import {
  getConnectivity,
  probeConnectivity,
  resetConnectivityForTests,
  startConnectivityProbe,
  subscribeConnectivity,
} from "../lib/connectivity";

/** The offline hint must be honest: never claim offline before a probe has failed. */
afterEach(() => {
  resetConnectivityForTests();
  vi.unstubAllGlobals();
});

describe("connectivity probe", () => {
  it("starts as unknown, which must never read as offline", () => {
    expect(getConnectivity()).toBe("unknown");
  });

  it("reports online when the API answers", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: true })),
    );
    startConnectivityProbe("https://api.example.test");
    await vi.waitFor(() => expect(getConnectivity()).toBe("online"));
  });

  it("reports offline when the API is unreachable", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new Error("network down");
      }),
    );
    startConnectivityProbe("https://api.example.test");
    await vi.waitFor(() => expect(getConnectivity()).toBe("offline"));
  });

  it("notifies subscribers only on a real change", async () => {
    const seen: string[] = [];
    subscribeConnectivity((s) => seen.push(s));
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: true })),
    );
    startConnectivityProbe("https://api.example.test");
    await vi.waitFor(() => expect(seen).toEqual(["online"]));
    // A second successful probe is not a change.
    await probeConnectivity();
    expect(seen).toEqual(["online"]);
  });

  it("does not probe before a URL is known", async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    await probeConnectivity();
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(getConnectivity()).toBe("unknown");
  });
});

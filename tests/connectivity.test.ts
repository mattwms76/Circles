import { afterEach, describe, expect, it, vi } from "vitest";
import {
  connectivityProbeUrl,
  getConnectivity,
  isNetworkError,
  reportRequestFailure,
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

describe("connectivity re-probing and degraded state", () => {
  it("treats a 5xx from the API as reachable-but-degraded, not offline", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: false, status: 503 })),
    );
    startConnectivityProbe("https://api.example.test/api/health");
    await vi.waitFor(() => expect(getConnectivity()).toBe("degraded"));
  });

  it("treats a 4xx as online (the API answered)", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: false, status: 404 })),
    );
    startConnectivityProbe("https://api.example.test/api/health");
    await vi.waitFor(() => expect(getConnectivity()).toBe("online"));
  });

  it("probes the API health route, not the page root", () => {
    expect(connectivityProbeUrl("https://app.example.test/")).toBe(
      "https://app.example.test/api/health",
    );
    expect(connectivityProbeUrl("https://api.example.test")).toBe(
      "https://api.example.test/api/health",
    );
  });

  it("re-probes when the native app returns to the foreground", async () => {
    let onChange: ((s: string) => void) | undefined;
    const remove = vi.fn();
    const appState = {
      addEventListener: (_t: "change", l: (s: string) => void) => {
        onChange = l;
        return { remove };
      },
    };
    const fetchSpy = vi.fn(async () => ({ ok: true, status: 200 }));
    vi.stubGlobal("fetch", fetchSpy);
    startConnectivityProbe("https://api.example.test/api/health", { appState });
    await vi.waitFor(() => expect(getConnectivity()).toBe("online"));
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    onChange?.("background");
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    fetchSpy.mockImplementation(async () => {
      throw new TypeError("Network request failed");
    });
    onChange?.("active");
    await vi.waitFor(() => expect(getConnectivity()).toBe("offline"));
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    resetConnectivityForTests();
    expect(remove).toHaveBeenCalled();
  });

  it("re-probes when a request fails with a network error, rate limited", async () => {
    const fetchSpy = vi.fn(async () => ({ ok: true, status: 200 }));
    vi.stubGlobal("fetch", fetchSpy);
    startConnectivityProbe("https://api.example.test/api/health");
    await vi.waitFor(() => expect(getConnectivity()).toBe("online"));
    fetchSpy.mockImplementation(async () => {
      throw new TypeError("Failed to fetch");
    });
    reportRequestFailure(new TypeError("Failed to fetch"));
    reportRequestFailure(new TypeError("Failed to fetch"));
    await vi.waitFor(() => expect(getConnectivity()).toBe("offline"));
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it("ignores server errors that carry an HTTP status or tRPC code", async () => {
    const fetchSpy = vi.fn(async () => ({ ok: true, status: 200 }));
    vi.stubGlobal("fetch", fetchSpy);
    startConnectivityProbe("https://api.example.test/api/health");
    await vi.waitFor(() => expect(getConnectivity()).toBe("online"));
    reportRequestFailure({
      message: "Failed to fetch",
      data: { httpStatus: 500, code: "INTERNAL_SERVER_ERROR" },
    });
    reportRequestFailure(new Error("Too many requests"));
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(
      isNetworkError({ message: "x", cause: new TypeError("fetch failed") }),
    ).toBe(true);
  });

  it("never reports offline from unknown without a probe URL, even after failures", async () => {
    reportRequestFailure(new TypeError("Failed to fetch"));
    expect(await probeConnectivity()).toBe("unknown");
  });
});

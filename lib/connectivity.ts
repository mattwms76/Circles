/**
 * Connectivity awareness without a native dependency.
 *
 * The app had no offline signal at all: every screen showed an error state when the network
 * dropped, even when it had content to show. `@react-native-community/netinfo` would be the
 * obvious answer, but adding a native module means a lockfile change and a rebuild, and the
 * signal we actually need is "can we reach the API", which is what the failures are about.
 *
 * So this module keeps a single shared probe:
 *   - web listens to the browser's own online/offline events
 *   - native re-probes when the app returns to the foreground (AppState -> active)
 *   - any query/mutation that fails with a network-shaped error re-probes (see
 *     `reportRequestFailure`, wired into the react-query caches)
 *   - every platform re-probes on a slow interval while offline/degraded, so recovery is
 *     detected even where no event exists
 *   - a probe is a HEAD request to the API health route (`/api/health`) with a short timeout.
 *     On web that is the same `/api` path tRPC uses, never the page root (which is served by
 *     the static host / Metro and says nothing about the API)
 *   - a 5xx answer means the API is reachable but degraded, not offline
 *
 * It is deliberately a hint, not an authority: nothing is gated on it. Screens may use it to say
 * "you're offline" instead of "something went wrong", and to keep showing cached content.
 */

export type ConnectivityState = "online" | "degraded" | "offline" | "unknown";

/** Minimal AppState surface so this module stays free of react-native imports (node tests). */
export type AppStateLike = {
  addEventListener(
    type: "change",
    listener: (state: string) => void,
  ): { remove(): void } | undefined;
};

export const CONNECTIVITY_PROBE_PATH = "/api/health";
const FAILURE_REPROBE_MIN_INTERVAL_MS = 2_000;

type Listener = (state: ConnectivityState) => void;

const PROBE_TIMEOUT_MS = 4_000;
const OFFLINE_RETRY_MS = 15_000;

let state: ConnectivityState = "unknown";
let listeners = new Set<Listener>();
let retryTimer: ReturnType<typeof setTimeout> | null = null;
let started = false;
let probeUrl = "";
let inFlight: Promise<ConnectivityState> | null = null;
let lastFailureProbeAt = 0;
let appStateSubscription: { remove(): void } | undefined;

function emit(next: ConnectivityState) {
  if (next === state) return;
  state = next;
  for (const listener of [...listeners]) {
    try {
      listener(next);
    } catch {
      // A broken subscriber never blocks the others.
    }
  }
}

function scheduleRetry() {
  if (retryTimer !== null) clearTimeout(retryTimer);
  retryTimer = setTimeout(() => {
    retryTimer = null;
    void probeConnectivity();
  }, OFFLINE_RETRY_MS);
}

function clearRetry() {
  if (retryTimer !== null) clearTimeout(retryTimer);
  retryTimer = null;
}

/** Builds the health URL from an API base (origin, or "" for same-origin relative on web). */
export function connectivityProbeUrl(apiBase: string): string {
  return `${apiBase.replace(/\/+$/, "")}${CONNECTIVITY_PROBE_PATH}`;
}

async function runProbe(): Promise<ConnectivityState> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS);
  try {
    const response = await fetch(probeUrl, {
      method: "HEAD",
      signal: controller.signal,
      cache: "no-store",
    });
    const status =
      response && typeof response.status === "number" ? response.status : 200;
    if (status >= 500) {
      // The API answered: the network is fine, the backend is not. Not "offline".
      emit("degraded");
      scheduleRetry();
    } else {
      emit("online");
      clearRetry();
    }
  } catch {
    emit("offline");
    scheduleRetry();
  } finally {
    clearTimeout(timer);
  }
  return state;
}

/** One reachability check. Never throws; a transport failure means offline. Concurrent calls share one probe. */
export function probeConnectivity(): Promise<ConnectivityState> {
  if (!probeUrl) {
    // Never claim offline without a probe; stay (or return to) unknown.
    if (state !== "unknown") emit("unknown");
    return Promise.resolve(state);
  }
  if (inFlight) return inFlight;
  inFlight = runProbe().finally(() => {
    inFlight = null;
  });
  return inFlight;
}

/**
 * True for errors that look like the request never reached a server (fetch TypeError,
 * RN "Network request failed", aborts, a TRPCClientError without an HTTP status).
 * Server-side errors (anything carrying an HTTP status / tRPC code) are not network errors.
 */
export function isNetworkError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const e = error as {
    name?: unknown;
    message?: unknown;
    data?: { httpStatus?: unknown; code?: unknown } | null;
    shape?: unknown;
    cause?: unknown;
  };
  if (e.data && (typeof e.data.httpStatus === "number" || e.data.code))
    return false;
  if (e.shape) return false;
  const message = typeof e.message === "string" ? e.message : "";
  if (
    /failed to fetch|network request failed|networkerror|load failed|network error|fetch failed|ECONNREFUSED|ENOTFOUND|ETIMEDOUT/i.test(
      message,
    )
  )
    return true;
  if (e.name === "AbortError") return true;
  if (e.cause && e.cause !== error) return isNetworkError(e.cause);
  return false;
}

/**
 * Hook for react-query's QueryCache/MutationCache `onError`: a network-shaped failure triggers a
 * (rate-limited) re-probe so the hint flips to offline promptly instead of on the next timer.
 */
export function reportRequestFailure(error: unknown): void {
  if (!isNetworkError(error)) return;
  const now = Date.now();
  if (now - lastFailureProbeAt < FAILURE_REPROBE_MIN_INTERVAL_MS) return;
  lastFailureProbeAt = now;
  void probeConnectivity();
}

/**
 * Starts the shared probe once. `apiUrl` is the full probe URL (see `connectivityProbeUrl`).
 * Safe to call repeatedly; only the first call wires listeners. Pass react-native's `AppState`
 * on native so returning to the foreground re-probes.
 */
export function startConnectivityProbe(
  apiUrl: string,
  options: { appState?: AppStateLike } = {},
): void {
  probeUrl = apiUrl;
  if (started) return;
  started = true;
  if (options.appState) {
    try {
      appStateSubscription = options.appState.addEventListener(
        "change",
        (next) => {
          if (next === "active") void probeConnectivity();
        },
      );
    } catch {
      // A hint; never let wiring break the shell.
    }
  }
  if (
    typeof window !== "undefined" &&
    typeof window.addEventListener === "function"
  ) {
    window.addEventListener("online", () => void probeConnectivity());
    window.addEventListener("offline", () => emit("offline"));
  }
  void probeConnectivity();
}

export function getConnectivity(): ConnectivityState {
  return state;
}

export function subscribeConnectivity(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Test hook: reset module state between cases. */
export function resetConnectivityForTests(): void {
  state = "unknown";
  listeners = new Set();
  clearRetry();
  started = false;
  probeUrl = "";
  inFlight = null;
  lastFailureProbeAt = 0;
  appStateSubscription?.remove();
  appStateSubscription = undefined;
}

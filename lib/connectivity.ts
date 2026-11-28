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
 *   - every platform re-probes on a slow interval while offline, so recovery is detected even
 *     where no event exists
 *   - a probe is a HEAD request to the API origin with a short timeout
 *
 * It is deliberately a hint, not an authority: nothing is gated on it. Screens may use it to say
 * "you're offline" instead of "something went wrong", and to keep showing cached content.
 */

export type ConnectivityState = "online" | "offline" | "unknown";

type Listener = (state: ConnectivityState) => void;

const PROBE_TIMEOUT_MS = 4_000;
const OFFLINE_RETRY_MS = 15_000;

let state: ConnectivityState = "unknown";
let listeners = new Set<Listener>();
let retryTimer: ReturnType<typeof setTimeout> | null = null;
let started = false;
let probeUrl = "";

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

/** One reachability check. Never throws; a failure means offline. */
export async function probeConnectivity(): Promise<ConnectivityState> {
  if (!probeUrl) {
    emit("unknown");
    return state;
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS);
  try {
    await fetch(probeUrl, {
      method: "HEAD",
      signal: controller.signal,
      cache: "no-store",
    });
    emit("online");
  } catch {
    emit("offline");
    scheduleRetry();
  } finally {
    clearTimeout(timer);
  }
  return state;
}

/**
 * Starts the shared probe once. `apiUrl` is the API origin (or any cheap endpoint on it).
 * Safe to call repeatedly; only the first call wires listeners.
 */
export function startConnectivityProbe(apiUrl: string): void {
  probeUrl = apiUrl;
  if (started) return;
  started = true;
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
  if (retryTimer !== null) clearTimeout(retryTimer);
  retryTimer = null;
  started = false;
  probeUrl = "";
}

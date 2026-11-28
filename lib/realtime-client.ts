import * as Auth from "@/lib/_core/auth";
import type { RealtimeEvent } from "../server/realtime-bus";
import { parseSseEvents } from "./sse-parser";

export { parseSseEvents };

/**
 * React Native sets `navigator.product` to "ReactNative". We sniff that rather
 * than importing react-native here: this module is loaded by node test graphs
 * and by the web bundle, where pulling in the native module graph breaks
 * transforms.
 */
function isReactNativeRuntime(): boolean {
  return (
    typeof navigator !== "undefined" &&
    (navigator as { product?: string }).product === "ReactNative"
  );
}

/**
 * Streaming realtime connection. Two transports, same contract:
 *
 *  - `fetch` with a readable body (web, and any runtime that supports it)
 *  - `XMLHttpRequest` incremental `responseText` (React Native, whose fetch
 *    cannot stream a response body reliably)
 *
 * Both use the session bearer token in the Authorization header — never in the
 * URL. Returns a close function; on any failure it simply gives up and the
 * caller's polling fallback remains. onStateChange, when given, reports the
 * stream's health (true once the event body is live, false when it ends or
 * fails) so callers can tighten their polling fallback while connected and
 * fall back to the fast cadence when it drops.
 */
export function connectRealtime(
  onEvent: (event: RealtimeEvent) => void,
  onStateChange?: (connected: boolean) => void,
): {
  close: () => void;
} {
  const controller = new AbortController();
  let closed = false;
  let closeTransport: () => void = () => controller.abort();

  // The stream only runs while the caller wants it. A close() that lands while
  // the dynamic import or session-token lookup is still pending must stop the
  // connection from being opened at all: closing only the controller afterwards
  // would leave a live XHR fetch running with no way to stop it.
  const isClosed = () => closed || controller.signal.aborted;

  void (async () => {
    try {
      // Lazy: constants/oauth pulls in Expo native modules that must not load
      // in tests or other non-app graphs that import this client statically.
      const { getApiRequestUrl } = await import("../constants/oauth");
      const token = await Auth.getSessionToken();
      if (isClosed()) return;
      const url = getApiRequestUrl("/api/realtime/events");
      if (isReactNativeRuntime()) {
        if (isClosed()) return;
        closeTransport = openBoundedXhrStream(
          url,
          token,
          onEvent,
          onStateChange,
        );
        return;
      }
      if (isClosed()) return;
      const response = await fetch(url, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        signal: controller.signal,
      });
      if (!response.ok || !response.body) return;
      onStateChange?.(true);
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const parsed = parseSseEvents(buffer);
        buffer = parsed.rest;
        for (const event of parsed.events) onEvent(event);
      }
      onStateChange?.(false);
    } catch {
      // Closed or unreachable: polling continues to keep the UI fresh.
      onStateChange?.(false);
    }
  })();

  return {
    close: () => {
      closed = true;
      controller.abort();
      closeTransport();
    },
  };
}

/**
 * How long one XHR stream may stay open before it is renewed.
 *
 * XHR accumulates the entire response body in `responseText` and offers no way
 * to reset it, so a connection held open for hours grows without bound inside a
 * long-lived mobile process. Renewing on a fixed interval drops the consumed
 * transcript and starts a fresh request. Polling covers the gap.
 */
export const XHR_STREAM_MAX_LIFETIME_MS = 30 * 60 * 1000;

/**
 * Opens the native transport and renews it before its buffer can grow without
 * bound. Renewal is invisible to the caller: the stream stays healthy across
 * the swap, and only a genuine drop reports false.
 */
function openBoundedXhrStream(
  url: string,
  token: string | null,
  onEvent: (event: RealtimeEvent) => void,
  onStateChange?: (connected: boolean) => void,
): () => void {
  let closed = false;
  let closeCurrent: (() => void) | null = null;
  let renewTimer: ReturnType<typeof setTimeout> | null = null;

  const clearRenewal = () => {
    if (renewTimer !== null) {
      clearTimeout(renewTimer);
      renewTimer = null;
    }
  };

  // Emit only on a real transition: teardown and renewal both report a drop, and
  // a duplicated `false` is noise the caller would have to defend against.
  let reportedHealthy: boolean | null = null;
  const reportHealth = (connected: boolean) => {
    if (reportedHealthy === connected) return;
    reportedHealthy = connected;
    onStateChange?.(connected);
  };

  const open = () => {
    if (closed) return;
    closeCurrent = openXhrStream(url, token, onEvent, (connected) => {
      // A drop ends this attempt's renewal deadline.
      if (!connected) clearRenewal();
      reportHealth(connected);
    });
    clearRenewal();
    renewTimer = setTimeout(() => {
      renewTimer = null;
      if (closed) return;
      // Renewal genuinely loses events: the old request is torn down before the
      // replacement has headers, so anything the server sends in the swap is
      // gone. Report the gap as unhealthy so the caller's fallback poll tightens
      // to its fast cadence for the duration instead of coasting on the backoff.
      // The new attempt reports healthy as soon as its headers arrive.
      closeCurrent?.();
      closeCurrent = null;
      reportHealth(false);
      open();
    }, XHR_STREAM_MAX_LIFETIME_MS);
  };

  open();

  return () => {
    closed = true;
    clearRenewal();
    closeCurrent?.();
    closeCurrent = null;
  };
}

/**
 * A single React Native connection attempt. XHR exposes partial `responseText`
 * as bytes arrive via onprogress, which is the only streaming primitive RN
 * reliably provides. We keep a consumed offset so each progress tick only parses
 * newly arrived text, and we hand the unconsumed remainder to the shared SSE
 * parser. Lifetime is bounded by openBoundedXhrStream above.
 */
function openXhrStream(
  url: string,
  token: string | null,
  onEvent: (event: RealtimeEvent) => void,
  onStateChange?: (connected: boolean) => void,
): () => void {
  const xhr = new XMLHttpRequest();
  let consumed = 0;
  // Unconsumed SSE bytes carried across progress ticks (see onprogress).
  let pending = "";
  let closed = false;
  let finished = false;

  const finish = () => {
    if (finished) return;
    finished = true;
    onStateChange?.(false);
  };

  xhr.open("GET", url, true);
  xhr.setRequestHeader("Accept", "text/event-stream");
  if (token) xhr.setRequestHeader("Authorization", `Bearer ${token}`);

  // Literal readyState values: 2 = HEADERS_RECEIVED, 4 = DONE. Reading the
  // XMLHttpRequest class constants breaks under a stubbed constructor in tests.
  const HEADERS_RECEIVED = 2;
  const DONE = 4;

  xhr.onreadystatechange = () => {
    // Headers are in as soon as we leave UNSENT/OPENED: the stream is live. A
    // finished attempt must never report healthy again: when a connection dies,
    // onerror/onabort reports false and the DONE readystatechange still fires with
    // status 200 (headers had arrived), which would resurrect the stream and lock
    // the caller's fallback poll at its slow cadence forever.
    if (
      !closed &&
      !finished &&
      xhr.readyState >= HEADERS_RECEIVED &&
      xhr.status === 200
    ) {
      onStateChange?.(true);
    }
    if (xhr.readyState === DONE) finish();
  };

  xhr.onprogress = () => {
    if (closed) return;
    const text = xhr.responseText ?? "";
    if (text.length <= consumed) return;
    // Prepend any bytes left over from the previous tick: an SSE frame can be
    // split across progress notifications, and dropping the partial tail here
    // would lose that event permanently (the next chunk does not repeat its
    // `data: ` prefix). consumed tracks the XHR text we still owe the parser.
    const chunk = pending + text.slice(consumed);
    consumed = text.length;
    const parsed = parseSseEvents(chunk);
    pending = parsed.rest;
    for (const event of parsed.events) onEvent(event);
  };

  // No timeout handler: a streaming request must not be cut short by a client
  // request timeout, and XHR only fires ontimeout when `xhr.timeout` is a
  // positive number, which it deliberately is not here. A hung connection is
  // bounded by the renewal deadline instead.
  xhr.onerror = finish;
  xhr.onabort = finish;

  try {
    xhr.send();
  } catch {
    finish();
  }

  return () => {
    closed = true;
    try {
      xhr.abort();
    } catch {
      // Already closed.
    }
    finish();
  };
}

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
        closeTransport = openXhrStream(url, token, onEvent, onStateChange);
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
 * React Native transport. XHR exposes partial `responseText` as bytes arrive via
 * onprogress, which is the only streaming primitive RN reliably provides. We
 * keep a consumed offset so each progress tick only parses newly arrived text,
 * and we hand the unconsumed remainder to the shared SSE parser.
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
    // Headers are in as soon as we leave UNSENT/OPENED: the stream is live.
    if (!closed && xhr.readyState >= HEADERS_RECEIVED && xhr.status === 200) {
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

  xhr.onerror = finish;
  xhr.onabort = finish;
  xhr.ontimeout = finish;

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

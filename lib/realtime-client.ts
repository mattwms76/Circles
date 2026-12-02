import * as Auth from "@/lib/_core/auth";
import type { RealtimeEvent } from "../server/realtime-bus";
import { parseSseEvents } from "./sse-parser";

export { parseSseEvents };

const BASE_RETRY_DELAY_MS = 1_000;
const MAX_RETRY_DELAY_MS = 30_000;

function retryDelay(attempt: number): number {
  const exponentialDelay = Math.min(
    MAX_RETRY_DELAY_MS,
    BASE_RETRY_DELAY_MS * 2 ** Math.min(attempt, 30),
  );
  const jitteredDelay = exponentialDelay * (0.5 + Math.random());
  return Math.min(MAX_RETRY_DELAY_MS, Math.round(jitteredDelay));
}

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
 * URL. Failed or ended streams retry with capped exponential backoff and jitter,
 * looking up a fresh token each time. Polling remains the correctness fallback.
 * onStateChange reports stream health so callers can tune their poll cadence.
 */
export function connectRealtime(
  onEvent: (event: RealtimeEvent) => void,
  onStateChange?: (connected: boolean) => void,
): {
  close: () => void;
} {
  let closed = false;
  let activeController: AbortController | null = null;
  let closeTransport: (() => void) | null = null;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  let cancelRetry: (() => void) | null = null;
  let lastState: boolean | undefined;

  const reportState = (connected: boolean) => {
    if (lastState === connected) return;
    lastState = connected;
    onStateChange?.(connected);
  };
  const deliverEvent = (event: RealtimeEvent) => {
    if (!closed) onEvent(event);
  };
  const stopTransport = () => {
    const stop = closeTransport;
    closeTransport = null;
    stop?.();
  };
  const waitBeforeRetry = (delay: number): Promise<boolean> =>
    new Promise((resolve) => {
      if (closed) {
        resolve(false);
        return;
      }
      retryTimer = setTimeout(() => {
        retryTimer = null;
        cancelRetry = null;
        resolve(!closed);
      }, delay);
      cancelRetry = () => {
        if (retryTimer !== null) clearTimeout(retryTimer);
        retryTimer = null;
        cancelRetry = null;
        resolve(false);
      };
    });

  void (async () => {
    let attempt = 0;
    while (!closed) {
      const controller = new AbortController();
      activeController = controller;
      try {
        // Lazy: constants/oauth pulls in Expo native modules that must not load
        // in tests or other non-app graphs that import this client statically.
        const { getApiRequestUrl } = await import("../constants/oauth");
        const token = await Auth.getSessionToken();
        // close() while either lookup is pending must prevent opening any transport.
        if (closed || controller.signal.aborted) break;
        const url = getApiRequestUrl("/api/realtime/events");
        if (isReactNativeRuntime()) {
          await new Promise<void>((resolve) => {
            const closeNative = openBoundedXhrStream(
              url,
              token,
              deliverEvent,
              (connected) => {
                if (connected) attempt = 0;
                if (!closed) reportState(connected);
                if (!connected) resolve();
              },
            );
            closeTransport = () => {
              closeNative();
              resolve();
            };
            // Native callbacks can run synchronously during send(), including a
            // caller closing from onEvent/onStateChange before assignment above.
            if (closed) closeTransport();
          });
        } else {
          const response = await fetch(url, {
            headers: token ? { Authorization: `Bearer ${token}` } : {},
            signal: controller.signal,
          });
          if (closed) break;
          const mediaType = response.headers
            .get("content-type")
            ?.split(";", 1)[0]
            ?.trim()
            .toLowerCase();
          if (
            !response.ok ||
            !response.body ||
            mediaType !== "text/event-stream"
          ) {
            throw new Error("Realtime stream could not be established");
          }
          reportState(true);
          const reader = response.body.getReader();
          const decoder = new TextDecoder();
          let buffer = "";
          for (;;) {
            const { done, value } = await reader.read();
            if (done || closed) break;
            if (value && value.byteLength > 0) attempt = 0;
            buffer += decoder.decode(value, { stream: true });
            const parsed = parseSseEvents(buffer);
            buffer = parsed.rest;
            for (const event of parsed.events) {
              if (closed) break;
              deliverEvent(event);
            }
          }
        }
        if (!closed) reportState(false);
      } catch {
        // A failed or unreachable stream is retried; polling remains the fallback.
        if (!closed) reportState(false);
      } finally {
        // Retire the old request before retrying, including rejected non-SSE bodies.
        controller.abort();
        stopTransport();
        if (activeController === controller) activeController = null;
      }

      if (closed) break;
      const shouldRetry = await waitBeforeRetry(retryDelay(attempt));
      attempt += 1;
      if (!shouldRetry) break;
    }
  })();

  return {
    close: () => {
      if (closed) return;
      closed = true;
      cancelRetry?.();
      activeController?.abort();
      stopTransport();
      if (lastState === true) reportState(false);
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
 * the swap, and only a genuine drop reports false (and triggers a retry).
 */
function openBoundedXhrStream(
  url: string,
  initialToken: string | null,
  onEvent: (event: RealtimeEvent) => void,
  onStateChange?: (connected: boolean) => void,
): () => void {
  let closed = false;
  let currentToken = initialToken;
  // True for the synchronous span in which renewal tears the old request down.
  // Without it the teardown's `false` would briefly relax the poll cadence.
  let renewing = false;
  let closeCurrent: (() => void) | null = null;
  let renewTimer: ReturnType<typeof setTimeout> | null = null;

  const clearRenewal = () => {
    if (renewTimer !== null) {
      clearTimeout(renewTimer);
      renewTimer = null;
    }
  };

  const open = () => {
    if (closed) return;
    let ended = false;
    closeCurrent = openXhrStream(url, currentToken, onEvent, (connected) => {
      // A drop ends this attempt's renewal deadline; renewal itself is not a
      // drop and must stay silent.
      if (!connected) {
        clearRenewal();
        if (renewing) return;
        ended = true;
      }
      onStateChange?.(connected);
    });
    clearRenewal();
    // send() can fail synchronously: do not leave a renewal behind for a dead attempt.
    if (closed || ended) {
      closeCurrent();
      closeCurrent = null;
      return;
    }
    renewTimer = setTimeout(() => {
      renewTimer = null;
      if (closed) return;
      void Promise.resolve(Auth.getSessionToken())
        .catch(() => currentToken)
        .then((freshToken) => {
          if (closed) return;
          if (freshToken !== undefined) currentToken = freshToken;
          renewing = true;
          closeCurrent?.();
          closeCurrent = null;
          renewing = false;
          open();
        });
    }, XHR_STREAM_MAX_LIFETIME_MS);
  };

  open();

  return () => {
    if (closed) return;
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

  // Literal values: 2 = HEADERS_RECEIVED, 4 = DONE. Class constants break under stubs.
  const HEADERS_RECEIVED = 2;
  const DONE = 4;

  xhr.onreadystatechange = () => {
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
    if (closed || finished) return;
    const text = xhr.responseText ?? "";
    if (text.length <= consumed) return;
    // Keep a frame split across progress ticks, not just the newly arrived text.
    const chunk = pending + text.slice(consumed);
    consumed = text.length;
    const parsed = parseSseEvents(chunk);
    pending = parsed.rest;
    for (const event of parsed.events) {
      if (closed || finished) break;
      onEvent(event);
    }
  };

  // No request timeout: a streaming request is bounded by the renewal deadline.
  xhr.onerror = finish;
  xhr.onabort = finish;

  try {
    xhr.send();
  } catch {
    finish();
  }

  return () => {
    if (closed) return;
    closed = true;
    try {
      xhr.abort();
    } catch {
      // Already closed.
    }
    finish();
  };
}

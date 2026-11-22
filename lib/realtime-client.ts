import * as Auth from "@/lib/_core/auth";
import type { RealtimeEvent } from "../server/realtime-bus";
import { parseSseEvents } from "./sse-parser";

export { parseSseEvents };

/**
 * Streaming realtime connection (web and any runtime with streaming fetch). Uses the
 * session bearer token in the Authorization header — never in the URL. Returns a close
 * function; on any failure it simply gives up and the caller's polling fallback remains.
 * React Native's fetch cannot stream response bodies reliably, so callers gate this to web.
 * onStateChange, when given, reports the stream's health (true once the SSE body is
 * live, false when it ends or fails) so callers can tighten their polling fallback
 * while connected and fall back to the fast cadence when it drops.
 */
export function connectRealtime(
  onEvent: (event: RealtimeEvent) => void,
  onStateChange?: (connected: boolean) => void,
): {
  close: () => void;
} {
  const controller = new AbortController();
  void (async () => {
    try {
      // Lazy: constants/oauth pulls in Expo native modules that must not load
      // in tests or other non-app graphs that import this client statically.
      const { getApiRequestUrl } = await import("../constants/oauth");
      const token = await Auth.getSessionToken();
      const response = await fetch(getApiRequestUrl("/api/realtime/events"), {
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
    close: () => controller.abort(),
  };
}

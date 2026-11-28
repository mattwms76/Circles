import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  CHAT_THREAD_ACTIVE_POLL_MS,
  CHAT_THREAD_STREAMING_BACKOFF_MS,
  activeChatConversationId,
  chatThreadRefetchIntervalMs,
  setActiveChatConversation,
  shouldRefreshActiveChatThread,
} from "../lib/live-chat-refresh";
import { connectRealtime, parseSseEvents } from "../lib/realtime-client";
import type { RealtimeEvent } from "../server/realtime-bus";

const root = path.resolve(import.meta.dirname, "..");
const read = (rel: string) => readFileSync(path.join(root, rel), "utf-8");

// The unit project has no "@/" resolve alias: it intercepts these specifiers
// by string, matching how lib/realtime-client.ts imports the auth module.
vi.mock("@/lib/_core/auth", () => ({
  getSessionToken: async () => "session-token",
}));
vi.mock("../constants/oauth", () => ({
  getApiRequestUrl: (p: string) => `https://api.example.test${p}`,
}));

afterEach(() => {
  setActiveChatConversation(null);
  vi.unstubAllGlobals();
});

describe("active chat registry", () => {
  it("tracks the on-screen conversation and clears on unmount", () => {
    expect(activeChatConversationId()).toBeNull();
    setActiveChatConversation(3);
    expect(activeChatConversationId()).toBe(3);
    setActiveChatConversation(null);
    expect(activeChatConversationId()).toBeNull();
  });
});

describe("thread refresh decisions", () => {
  const message = (conversationId: number): RealtimeEvent => ({
    type: "message",
    conversationId,
    messageId: 1,
  });

  it("refreshes the thread only for the active conversation", () => {
    expect(shouldRefreshActiveChatThread(message(3), 3)).toBe(true);
    expect(shouldRefreshActiveChatThread(message(4), 3)).toBe(false);
    expect(shouldRefreshActiveChatThread(message(3), null)).toBe(false);
    expect(shouldRefreshActiveChatThread({ type: "activity" }, 3)).toBe(false);
  });

  it("polls fast while the stream is down and backs off while live", () => {
    expect(chatThreadRefetchIntervalMs(false)).toBe(CHAT_THREAD_ACTIVE_POLL_MS);
    expect(chatThreadRefetchIntervalMs(false)).toBe(2000);
    expect(chatThreadRefetchIntervalMs(true)).toBe(
      CHAT_THREAD_STREAMING_BACKOFF_MS,
    );
    expect(chatThreadRefetchIntervalMs(true)).toBeGreaterThan(2000);
  });
});

describe("realtime client stream health", () => {
  function sseBody(frames: string[]): ReadableStream<Uint8Array> {
    const encoder = new TextEncoder();
    let i = 0;
    return new ReadableStream<Uint8Array>({
      pull(controller) {
        if (i >= frames.length) {
          controller.close();
          return;
        }
        controller.enqueue(encoder.encode(frames[i++]));
      },
    });
  }

  it("reports healthy once the stream is live and unhealthy when it ends", async () => {
    const events: RealtimeEvent[] = [];
    const states: boolean[] = [];
    const originalFetch = globalThis.fetch;
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        body: sseBody([
          'data: {"type":"message","conversationId":3,"messageId":9}\n\n',
        ]),
      })),
    );
    const connection = connectRealtime(
      (event) => events.push(event),
      (connected) => states.push(connected),
    );
    await vi.waitFor(() => expect(states).toContain(true));
    connection.close();
    await vi.waitFor(() => expect(states.at(-1)).toBe(false));
    expect(events).toEqual([
      { type: "message", conversationId: 3, messageId: 9 },
    ]);
    globalThis.fetch = originalFetch;
  });

  it("streams over XHR on a React Native runtime", async () => {
    // React Native marks itself via navigator.product and cannot stream a
    // fetch body, so the client must use the XHR incremental-text transport.
    const events: RealtimeEvent[] = [];
    const states: boolean[] = [];
    const originalNavigator = Object.getOwnPropertyDescriptor(
      globalThis,
      "navigator",
    );
    vi.stubGlobal("navigator", { product: "ReactNative" });

    const sent: string[] = [];
    const fakeXhr = {
      readyState: 0,
      status: 0,
      responseText: "",
      open: () => undefined,
      setRequestHeader: () => undefined,
      send() {
        this.readyState = 2;
        this.status = 200;
        this.onreadystatechange?.();
        this.responseText =
          'data: {"type":"message","conversationId":3,"messageId":9}\n\n';
        this.onprogress?.();
      },
      abort() {
        this.readyState = 4;
        this.onabort?.();
      },
      onreadystatechange: null as null | (() => void),
      onprogress: null as null | (() => void),
      onerror: null as null | (() => void),
      onabort: null as null | (() => void),
      ontimeout: null as null | (() => void),
    };
    vi.stubGlobal("XMLHttpRequest", function () {
      sent.push("constructed");
      return fakeXhr;
    } as unknown as typeof XMLHttpRequest);

    const connection = connectRealtime(
      (event) => events.push(event),
      (connected) => states.push(connected),
    );
    await vi.waitFor(() => expect(events).toHaveLength(1));
    expect(sent).toEqual(["constructed"]);
    expect(states).toContain(true);
    expect(events[0]).toEqual({
      type: "message",
      conversationId: 3,
      messageId: 9,
    });
    connection.close();
    await vi.waitFor(() => expect(states.at(-1)).toBe(false));
    if (originalNavigator) {
      Object.defineProperty(globalThis, "navigator", originalNavigator);
    }
  });

  it("keeps an SSE frame split across XHR progress events", async () => {
    // XHR delivers responseText incrementally and may cut mid-frame. The tail
    // must be carried into the next tick or the event is lost for good.
    const events: RealtimeEvent[] = [];
    const originalNavigator = Object.getOwnPropertyDescriptor(
      globalThis,
      "navigator",
    );
    vi.stubGlobal("navigator", { product: "ReactNative" });

    const full = 'data: {"type":"message","conversationId":7,"messageId":11}';
    const fakeXhr = {
      readyState: 0,
      status: 0,
      responseText: "",
      open: () => undefined,
      setRequestHeader: () => undefined,
      send() {
        this.readyState = 2;
        this.status = 200;
        this.onreadystatechange?.();
        // First tick: only the opening half of the frame has arrived.
        this.responseText = full.slice(0, 20);
        this.onprogress?.();
        // Second tick: the frame completes and terminates, but the next chunk
        // does not repeat the "data: " prefix the parser already consumed.
        this.responseText = full + "\n\n";
        this.onprogress?.();
      },
      abort() {
        this.readyState = 4;
        this.onabort?.();
      },
      onreadystatechange: null as null | (() => void),
      onprogress: null as null | (() => void),
      onerror: null as null | (() => void),
      onabort: null as null | (() => void),
      ontimeout: null as null | (() => void),
    };
    vi.stubGlobal("XMLHttpRequest", function () {
      return fakeXhr;
    } as unknown as typeof XMLHttpRequest);

    const connection = connectRealtime((event) => events.push(event));
    // The frame split across the two ticks must reassemble into one event.
    await vi.waitFor(() => expect(events).toHaveLength(1));
    expect(events[0]).toEqual({
      type: "message",
      conversationId: 7,
      messageId: 11,
    });
    connection.close();
    if (originalNavigator) {
      Object.defineProperty(globalThis, "navigator", originalNavigator);
    }
  });

  it("does not open the native transport when closed while starting up", async () => {
    // close() can land while the dynamic import or token lookup is pending.
    // Opening an XHR afterwards would leave a stream the caller cannot stop.
    const constructed: string[] = [];
    const originalNavigator = Object.getOwnPropertyDescriptor(
      globalThis,
      "navigator",
    );
    vi.stubGlobal("navigator", { product: "ReactNative" });
    vi.stubGlobal("XMLHttpRequest", function () {
      constructed.push("constructed");
      return {
        readyState: 0,
        status: 0,
        responseText: "",
        open: () => undefined,
        setRequestHeader: () => undefined,
        send: () => undefined,
        abort: () => undefined,
      };
    } as unknown as typeof XMLHttpRequest);

    const connection = connectRealtime(() => undefined);
    connection.close();
    // Give the pending import and token lookup time to resolve.
    await new Promise((resolve) => setTimeout(resolve, 25));
    expect(constructed).toEqual([]);
    if (originalNavigator) {
      Object.defineProperty(globalThis, "navigator", originalNavigator);
    }
  });

  it("stays unhealthy when the stream cannot be established", async () => {
    const states: boolean[] = [];
    const originalFetch = globalThis.fetch;
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new Error("network down");
      }),
    );
    const connection = connectRealtime(
      () => undefined,
      (connected) => states.push(connected),
    );
    await vi.waitFor(() => expect(states).toEqual([false]));
    connection.close();
    globalThis.fetch = originalFetch;
  });
});

describe("live chat refresh wiring", () => {
  it("gates the thread poll on stream health instead of a fixed interval", () => {
    const data = read("hooks/chat-screen/use-chat-data.ts");
    expect(data).toContain(
      "chatThreadRefetchIntervalMs(realtimeStreamHealthy)",
    );
    expect(data).not.toContain("refetchInterval: 2000");
  });

  it("registers the on-screen conversation from the chat screen", () => {
    const base = read("hooks/chat-screen/use-chat-base.ts");
    expect(base).toContain("setActiveChatConversation(conversationId)");
    expect(base).toContain("setActiveChatConversation(null)");
  });

  it("applies healthy stream events incrementally with invalidate fallback", () => {
    const live = read("hooks/circles-provider/use-circles-live.ts");
    expect(live).toContain("shouldRefreshActiveChatThread");
    expect(live).toContain("applyHealthyRealtimeEvent");
    expect(live).toContain("invalidateForRealtimeEvent");
    expect(live).toContain("setRealtimeStreamHealthy");
  });

  it("exposes realtimeStreamHealthy on CirclesContext for chat consumers", () => {
    const view = read("components/circles-provider/circles-provider-view.tsx");
    expect(view).toContain("realtimeStreamHealthy");
    expect(view).toMatch(/value=\{[\s\S]*realtimeStreamHealthy,/);
  });

  it("keeps the SSE event contract parseable end to end", () => {
    const { events } = parseSseEvents(
      'data: {"type":"message","conversationId":3,"messageId":1}\n\n',
    );
    expect(shouldRefreshActiveChatThread(events[0]!, 3)).toBe(true);
  });
});

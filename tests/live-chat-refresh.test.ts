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
import {
  XHR_STREAM_MAX_LIFETIME_MS,
  connectRealtime,
  parseSseEvents,
} from "../lib/realtime-client";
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
  vi.useRealTimers();
  vi.restoreAllMocks();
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
        headers: new Headers({
          "content-type": "text/event-stream; charset=utf-8",
        }),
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

  it("delivers every complete event in one fetch chunk", async () => {
    const events: RealtimeEvent[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        headers: new Headers({ "content-type": "text/event-stream" }),
        body: sseBody([
          'data: {"type":"activity"}\n\ndata: {"type":"message","conversationId":3,"messageId":9}\n\ndata: {"type":"message","conversationId":3,"messageId":10}\n\n',
        ]),
      })),
    );
    const connection = connectRealtime((event) => events.push(event));
    try {
      await vi.waitFor(() => expect(events).toHaveLength(3));
      expect(events).toEqual([
        { type: "activity" },
        { type: "message", conversationId: 3, messageId: 9 },
        { type: "message", conversationId: 3, messageId: 10 },
      ]);
    } finally {
      connection.close();
    }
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

  it("renews the XHR stream so its buffer cannot grow without bound", async () => {
    // XHR keeps the whole response body in responseText and cannot reset it, so
    // a long-lived connection would hold every event ever received. The transport
    // must tear the request down and open a fresh one on a fixed interval,
    // without reporting the stream as unhealthy across the swap.
    const events: RealtimeEvent[] = [];
    const states: boolean[] = [];
    const originalNavigator = Object.getOwnPropertyDescriptor(
      globalThis,
      "navigator",
    );
    vi.stubGlobal("navigator", { product: "ReactNative" });

    // shouldAdvanceTime keeps vi.waitFor usable while the renewal deadline runs
    // on a fake clock; 30 real minutes is not a test budget.
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const constructed: { aborted: boolean }[] = [];
    vi.stubGlobal("XMLHttpRequest", function () {
      const record = { aborted: false };
      constructed.push(record);
      const self: Record<string, unknown> = {
        readyState: 0,
        status: 0,
        responseText: "",
        open: () => undefined,
        setRequestHeader: () => undefined,
        send() {
          (self as { readyState: number }).readyState = 2;
          (self as { status: number }).status = 200;
          (self.onreadystatechange as (() => void) | null)?.();
        },
        abort() {
          record.aborted = true;
          (self as { readyState: number }).readyState = 4;
          (self.onabort as (() => void) | null)?.();
        },
        onreadystatechange: null as null | (() => void),
        onprogress: null as null | (() => void),
        onerror: null as null | (() => void),
        onabort: null as null | (() => void),
      };
      return self;
    } as unknown as typeof XMLHttpRequest);

    const connection = connectRealtime(
      (event) => events.push(event),
      (connected) => states.push(connected),
    );
    await vi.waitFor(() => expect(constructed).toHaveLength(1));
    expect(states).toContain(true);

    // Renewal is a 30 minute deadline; only a fake clock can reach it.
    await vi.advanceTimersByTimeAsync(XHR_STREAM_MAX_LIFETIME_MS + 1);
    await vi.waitFor(() => expect(constructed).toHaveLength(2));
    // The consumed request was torn down rather than left open.
    expect(constructed[0].aborted).toBe(true);
    // A renewal is not a drop: callers must not see the stream flap.
    expect(states.filter((healthy) => healthy === false)).toHaveLength(0);

    connection.close();
    expect(constructed[1].aborted).toBe(true);
    vi.useRealTimers();
    if (originalNavigator) {
      Object.defineProperty(globalThis, "navigator", originalNavigator);
    }
  });

  it("retries a dropped native stream without retaining its renewal timer", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.spyOn(Math, "random").mockReturnValue(0);
    vi.stubGlobal("navigator", { product: "ReactNative" });
    const requests: { drop: () => void; aborted: boolean }[] = [];
    const states: boolean[] = [];
    vi.stubGlobal("XMLHttpRequest", function () {
      const record: { drop: () => void; aborted: boolean } = {
        drop: () => undefined,
        aborted: false,
      };
      requests.push(record);
      const xhr = {
        readyState: 0,
        status: 0,
        responseText: "",
        open: () => undefined,
        setRequestHeader: () => undefined,
        send() {
          this.readyState = 2;
          this.status = 200;
          this.onreadystatechange?.();
        },
        abort() {
          record.aborted = true;
          this.onabort?.();
        },
        onreadystatechange: null as null | (() => void),
        onprogress: null as null | (() => void),
        onerror: null as null | (() => void),
        onabort: null as null | (() => void),
      };
      record.drop = () => xhr.onerror?.();
      return xhr;
    } as unknown as typeof XMLHttpRequest);
    const connection = connectRealtime(
      () => undefined,
      (connected) => states.push(connected),
    );
    try {
      await vi.waitFor(() => expect(requests).toHaveLength(1));
      requests[0].drop();
      await vi.advanceTimersByTimeAsync(499);
      expect(requests).toHaveLength(1);
      await vi.advanceTimersByTimeAsync(1);
      expect(requests).toHaveLength(2);
      expect(requests[0].aborted).toBe(true);
      expect(states).toEqual([true, false, true]);
      connection.close();
      expect(requests[1].aborted).toBe(true);
      await vi.advanceTimersByTimeAsync(XHR_STREAM_MAX_LIFETIME_MS + 1);
      expect(requests).toHaveLength(2);
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      connection.close();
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

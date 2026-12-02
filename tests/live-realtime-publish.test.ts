import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const published = vi.hoisted(
  () => [] as { audience: unknown; event: unknown }[],
);
vi.mock("../server/realtime-bus", () => ({
  publishRealtimeAudience: (audience: unknown, event: unknown) => {
    published.push({ audience, event });
  },
}));

const {
  createKeyedThrottle,
  LIVE_REALTIME_WINDOWS_MS,
  LIVE_VIEWER_COUNT_CHECK_MS,
  noteLiveHeartbeat,
  notifyLiveChat,
  notifyLiveChatRemoved,
  notifyLiveReaction,
  notifyLiveStreamEnded,
  notifyLiveStreamStarted,
  notifyLiveViewersChanged,
  resetLiveRealtimeForTests,
  setLiveViewerCounterForTests,
} = await import("../server/live-realtime");

beforeEach(() => {
  vi.useFakeTimers();
  published.length = 0;
  resetLiveRealtimeForTests();
});
afterEach(() => {
  setLiveViewerCounterForTests(null);
  resetLiveRealtimeForTests();
  vi.useRealTimers();
});

describe("keyed throttle", () => {
  it("runs the first call at once and coalesces a burst into one trailing call", () => {
    const throttle = createKeyedThrottle();
    const calls: number[] = [];
    for (let i = 0; i < 10; i += 1) throttle.run("k", 100, () => calls.push(i));
    expect(calls).toEqual([0]);
    vi.advanceTimersByTime(100);
    expect(calls).toEqual([0, 9]);
    vi.advanceTimersByTime(100);
    expect(calls).toEqual([0, 9]);
    expect(throttle.size()).toBe(0);
  });

  it("keeps keys independent and zero windows unthrottled", () => {
    const throttle = createKeyedThrottle();
    const calls: string[] = [];
    throttle.run("a", 100, () => calls.push("a1"));
    throttle.run("b", 100, () => calls.push("b1"));
    throttle.run("z", 0, () => calls.push("z1"));
    throttle.run("z", 0, () => calls.push("z2"));
    expect(calls).toEqual(["a1", "b1", "z1", "z2"]);
  });

  it("sheds new keys beyond its bound instead of growing without limit", () => {
    const throttle = createKeyedThrottle(2);
    const calls: string[] = [];
    throttle.run("a", 100, () => calls.push("a"));
    throttle.run("b", 100, () => calls.push("b"));
    throttle.run("c", 100, () => calls.push("c"));
    expect(calls).toEqual(["a", "b"]);
    expect(throttle.size()).toBe(2);
  });
});

describe("live realtime publishers", () => {
  it("chat and reactions target the stream audience with the author as actor", () => {
    notifyLiveChat(5, 11);
    notifyLiveReaction(5, 12);
    notifyLiveChatRemoved(5);
    expect(published).toEqual([
      {
        audience: { type: "live_stream", streamId: 5, actorId: 11 },
        event: { type: "live", streamId: 5, kind: "chat" },
      },
      {
        audience: { type: "live_stream", streamId: 5, actorId: 12 },
        event: { type: "live", streamId: 5, kind: "reaction" },
      },
      {
        audience: { type: "live_stream", streamId: 5 },
        event: { type: "live", streamId: 5, kind: "chat_removed" },
      },
    ]);
  });

  it("coalesces a reaction storm to a leading and a trailing hint per window", () => {
    for (let i = 0; i < 50; i += 1) notifyLiveReaction(5, 12);
    expect(published).toHaveLength(1);
    vi.advanceTimersByTime(LIVE_REALTIME_WINDOWS_MS.reaction);
    expect(published).toHaveLength(2);
    vi.advanceTimersByTime(LIVE_REALTIME_WINDOWS_MS.reaction);
    expect(published).toHaveLength(2);
  });

  it("start and end reach both the stream audience and the discovery audience", () => {
    notifyLiveStreamStarted(8);
    notifyLiveStreamEnded(8);
    expect(published).toEqual([
      {
        audience: { type: "live_stream", streamId: 8 },
        event: { type: "live", streamId: 8, kind: "state" },
      },
      {
        audience: { type: "live_discovery", streamId: 8 },
        event: { type: "live_list" },
      },
      {
        audience: { type: "live_stream", streamId: 8 },
        event: { type: "live", streamId: 8, kind: "state" },
      },
    ]);
    // The end's list hint lands as the trailing call of the start's list window.
    vi.advanceTimersByTime(LIVE_REALTIME_WINDOWS_MS.list);
    expect(published.at(-1)).toEqual({
      audience: { type: "live_discovery", streamId: 8 },
      event: { type: "live_list" },
    });
  });

  it("ignores invalid stream ids", () => {
    notifyLiveChat(0, 1);
    notifyLiveStreamEnded(-1);
    notifyLiveViewersChanged(Number.NaN);
    expect(published).toEqual([]);
  });

  it("publishes viewer changes on join/leave", async () => {
    setLiveViewerCounterForTests(async () => 2);
    notifyLiveViewersChanged(3);
    expect(published).toEqual([
      {
        audience: { type: "live_stream", streamId: 3 },
        event: { type: "live", streamId: 3, kind: "viewers" },
      },
    ]);
  });
});

describe("viewer-count changes from heartbeats", () => {
  it("never publishes for a heartbeat that did not change the count", async () => {
    const counter = vi.fn(async () => 3);
    setLiveViewerCounterForTests(counter);
    const start = Date.now();
    await noteLiveHeartbeat(4, undefined, start);
    await noteLiveHeartbeat(4, undefined, start + LIVE_VIEWER_COUNT_CHECK_MS);
    await noteLiveHeartbeat(
      4,
      undefined,
      start + 2 * LIVE_VIEWER_COUNT_CHECK_MS,
    );
    expect(counter).toHaveBeenCalledTimes(3);
    expect(published).toEqual([]);
  });

  it("re-counts at most once per check interval per stream", async () => {
    const counter = vi.fn(async () => 1);
    setLiveViewerCounterForTests(counter);
    const start = Date.now();
    for (let i = 0; i < 20; i += 1) {
      await noteLiveHeartbeat(4, undefined, start + i * 100);
    }
    expect(counter).toHaveBeenCalledTimes(1);
  });

  it("publishes once when a lease expired between checks", async () => {
    let total = 3;
    setLiveViewerCounterForTests(async () => total);
    const start = Date.now();
    await noteLiveHeartbeat(4, undefined, start);
    total = 2;
    await noteLiveHeartbeat(4, undefined, start + LIVE_VIEWER_COUNT_CHECK_MS);
    expect(published).toEqual([
      {
        audience: { type: "live_stream", streamId: 4 },
        event: { type: "live", streamId: 4, kind: "viewers" },
      },
    ]);
  });

  it("a ready heartbeat announces the stream start", async () => {
    setLiveViewerCounterForTests(async () => 0);
    await noteLiveHeartbeat(6, true);
    expect(published.map((entry) => entry.event)).toEqual([
      { type: "live", streamId: 6, kind: "state" },
      { type: "live_list" },
    ]);
  });

  it("a failing count never throws into the heartbeat", async () => {
    setLiveViewerCounterForTests(async () => {
      throw new Error("database down");
    });
    await expect(noteLiveHeartbeat(4, undefined)).resolves.toBeUndefined();
    expect(published).toEqual([]);
  });
});

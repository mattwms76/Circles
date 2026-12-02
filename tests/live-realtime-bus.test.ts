import { afterEach, describe, expect, it, vi } from "vitest";
import {
  audienceMatchesEvent,
  isRealtimeAudience,
  isRealtimeEvent,
  MAX_AUDIENCE_RESOLUTIONS_IN_FLIGHT,
  publishRealtime,
  publishRealtimeAudience,
  receiveRealtimeBroadcast,
  setRealtimeAudienceResolverForTests,
  subscribeRealtime,
  type RealtimeAudience,
  type RealtimeEvent,
} from "../server/realtime-bus";
import { parseSseEvents } from "../lib/sse-parser";

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

afterEach(() => setRealtimeAudienceResolverForTests(null));

describe("live realtime event validation", () => {
  it("accepts only routing metadata for live events", () => {
    for (const kind of [
      "chat",
      "chat_removed",
      "reaction",
      "viewers",
      "state",
    ]) {
      expect(isRealtimeEvent({ type: "live", streamId: 4, kind })).toBe(true);
    }
    expect(isRealtimeEvent({ type: "live_list" })).toBe(true);
  });

  it("rejects content-bearing, malformed or unknown live events", () => {
    const rejected: unknown[] = [
      { type: "live", streamId: 4, kind: "chat", text: "hello" },
      { type: "live", streamId: 4, kind: "chat", userId: 9 },
      { type: "live", streamId: 4, kind: "boom" },
      { type: "live", streamId: 4 },
      { type: "live", streamId: 0, kind: "chat" },
      { type: "live", streamId: -1, kind: "chat" },
      { type: "live", streamId: 1.5, kind: "chat" },
      { type: "live", streamId: "4", kind: "chat" },
      { type: "live", streamId: Number.MAX_SAFE_INTEGER + 1, kind: "chat" },
      { type: "live", kind: "chat", streamId: 4, extra: undefined },
      { type: "live_list", streamId: 4 },
      { type: "live_list", hostId: 2 },
      ["live_list"],
      null,
    ];
    for (const value of rejected) expect(isRealtimeEvent(value)).toBe(false);
  });

  it("validates audiences strictly and pairs them only with their own event family", () => {
    expect(isRealtimeAudience({ type: "live_stream", streamId: 3 })).toBe(true);
    expect(
      isRealtimeAudience({ type: "live_stream", streamId: 3, actorId: 8 }),
    ).toBe(true);
    expect(isRealtimeAudience({ type: "live_discovery", streamId: 3 })).toBe(
      true,
    );
    for (const value of [
      { type: "live_stream", streamId: 3, actorId: 0 },
      { type: "live_stream", streamId: 3, userIds: [1, 2] },
      { type: "live_discovery", streamId: 3, actorId: 2 },
      { type: "live_discovery", streamId: "3" },
      { type: "everyone" },
      [],
    ]) {
      expect(isRealtimeAudience(value)).toBe(false);
    }
    const stream: RealtimeAudience = { type: "live_stream", streamId: 3 };
    const discovery: RealtimeAudience = { type: "live_discovery", streamId: 3 };
    expect(
      audienceMatchesEvent(stream, { type: "live", streamId: 3, kind: "chat" }),
    ).toBe(true);
    expect(
      audienceMatchesEvent(stream, { type: "live", streamId: 4, kind: "chat" }),
    ).toBe(false);
    expect(audienceMatchesEvent(stream, { type: "live_list" })).toBe(false);
    expect(audienceMatchesEvent(stream, { type: "activity" })).toBe(false);
    expect(audienceMatchesEvent(discovery, { type: "live_list" })).toBe(true);
    expect(
      audienceMatchesEvent(discovery, {
        type: "live",
        streamId: 3,
        kind: "state",
      }),
    ).toBe(false);
  });

  it("still delivers direct live events to one user and drops invalid ones", () => {
    const seen: RealtimeEvent[] = [];
    const off = subscribeRealtime(70, (event) => seen.push(event));
    publishRealtime(70, { type: "live", streamId: 2, kind: "viewers" });
    publishRealtime(70, {
      type: "live",
      streamId: 2,
      kind: "nope",
    } as unknown as RealtimeEvent);
    expect(seen).toEqual([{ type: "live", streamId: 2, kind: "viewers" }]);
    off();
  });

  it("parses live frames from the SSE stream", () => {
    const { events } = parseSseEvents(
      'data: {"type":"live","streamId":5,"kind":"reaction"}\n\ndata: {"type":"live_list"}\n\n',
    );
    expect(events).toEqual([
      { type: "live", streamId: 5, kind: "reaction" },
      { type: "live_list" },
    ]);
  });
});

describe("audience fan-out", () => {
  it("asks the resolver about connected subscribers only and delivers to its authorized subset", async () => {
    const resolver = vi.fn(async () => [81, 83, 999]);
    setRealtimeAudienceResolverForTests(resolver);
    const seen = new Map<number, RealtimeEvent[]>();
    const offs = [81, 82, 83].map((id) =>
      subscribeRealtime(id, (event) =>
        seen.set(id, [...(seen.get(id) ?? []), event]),
      ),
    );

    publishRealtimeAudience(
      { type: "live_stream", streamId: 9, actorId: 81 },
      { type: "live", streamId: 9, kind: "chat" },
    );
    await flush();

    expect(resolver).toHaveBeenCalledTimes(1);
    const [audience, candidates] = resolver.mock.calls[0] as unknown as [
      RealtimeAudience,
      number[],
    ];
    expect(audience).toEqual({ type: "live_stream", streamId: 9, actorId: 81 });
    expect([...candidates].sort()).toEqual(
      expect.arrayContaining([81, 82, 83]),
    );
    expect(seen.get(81)).toEqual([{ type: "live", streamId: 9, kind: "chat" }]);
    expect(seen.get(82)).toBeUndefined();
    expect(seen.get(83)).toEqual([{ type: "live", streamId: 9, kind: "chat" }]);
    // 999 was returned by the resolver but never a candidate: never delivered anywhere.
    for (const off of offs) off();
  });

  it("delivers each recipient once even if the resolver repeats them", async () => {
    setRealtimeAudienceResolverForTests(async () => [84, 84, 84]);
    const seen: RealtimeEvent[] = [];
    const off = subscribeRealtime(84, (event) => seen.push(event));
    publishRealtimeAudience(
      { type: "live_discovery", streamId: 1 },
      { type: "live_list" },
    );
    await flush();
    expect(seen).toEqual([{ type: "live_list" }]);
    off();
  });

  it("refuses mismatched or invalid audience publishes without resolving", async () => {
    const resolver = vi.fn(async () => [85]);
    setRealtimeAudienceResolverForTests(resolver);
    const off = subscribeRealtime(85, () => undefined);
    publishRealtimeAudience(
      { type: "live_stream", streamId: 1 },
      { type: "live", streamId: 2, kind: "chat" },
    );
    publishRealtimeAudience(
      { type: "live_discovery", streamId: 1 },
      { type: "activity" },
    );
    publishRealtimeAudience(
      { type: "live_stream", streamId: 1, userIds: [85] } as never,
      { type: "live", streamId: 1, kind: "chat" },
    );
    await flush();
    expect(resolver).not.toHaveBeenCalled();
    off();
  });

  it("skips resolution entirely when this instance has no subscribers", async () => {
    const resolver = vi.fn(async () => []);
    setRealtimeAudienceResolverForTests(resolver);
    publishRealtimeAudience(
      { type: "live_discovery", streamId: 1 },
      { type: "live_list" },
    );
    await flush();
    expect(resolver).not.toHaveBeenCalled();
  });

  it("applies valid remote audience broadcasts and drops malformed ones", async () => {
    const resolver = vi.fn(async () => [86]);
    setRealtimeAudienceResolverForTests(resolver);
    const seen: RealtimeEvent[] = [];
    const off = subscribeRealtime(86, (event) => seen.push(event));
    const remote = "another-api-instance";
    receiveRealtimeBroadcast({
      instanceId: remote,
      audience: { type: "live_stream", streamId: 6 },
      event: { type: "live", streamId: 6, kind: "state" },
    });
    // Mismatched stream, extra keys, both a userId and an audience, content-bearing event.
    receiveRealtimeBroadcast({
      instanceId: remote,
      audience: { type: "live_stream", streamId: 6 },
      event: { type: "live", streamId: 7, kind: "state" },
    });
    receiveRealtimeBroadcast({
      instanceId: remote,
      audience: { type: "live_discovery", streamId: 6 },
      event: { type: "live_list" },
      userId: 86,
    });
    receiveRealtimeBroadcast({
      instanceId: remote,
      audience: { type: "live_stream", streamId: 6 },
      event: { type: "live", streamId: 6, kind: "chat", text: "secret" },
    });
    receiveRealtimeBroadcast({
      instanceId: remote,
      audience: { type: "everyone" },
      event: { type: "live_list" },
    });
    await flush();
    expect(resolver).toHaveBeenCalledTimes(1);
    expect(seen).toEqual([{ type: "live", streamId: 6, kind: "state" }]);
    off();
  });

  it("a failing resolver drops the hint and never throws", async () => {
    setRealtimeAudienceResolverForTests(async () => {
      throw new Error("database down");
    });
    const seen: RealtimeEvent[] = [];
    const off = subscribeRealtime(87, (event) => seen.push(event));
    expect(() =>
      publishRealtimeAudience(
        { type: "live_discovery", streamId: 1 },
        { type: "live_list" },
      ),
    ).not.toThrow();
    await flush();
    expect(seen).toEqual([]);
    off();
  });

  it("sheds load beyond the in-flight resolution cap", async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const resolver = vi.fn(async () => {
      await gate;
      return [88];
    });
    setRealtimeAudienceResolverForTests(resolver);
    const seen: RealtimeEvent[] = [];
    const off = subscribeRealtime(88, (event) => seen.push(event));
    for (let i = 0; i < MAX_AUDIENCE_RESOLUTIONS_IN_FLIGHT + 10; i += 1) {
      publishRealtimeAudience(
        { type: "live_discovery", streamId: 1 },
        { type: "live_list" },
      );
    }
    expect(resolver).toHaveBeenCalledTimes(MAX_AUDIENCE_RESOLUTIONS_IN_FLIGHT);
    release();
    await flush();
    await flush();
    expect(seen).toHaveLength(MAX_AUDIENCE_RESOLUTIONS_IN_FLIGHT);
    // Capacity is returned once resolutions settle.
    publishRealtimeAudience(
      { type: "live_discovery", streamId: 1 },
      { type: "live_list" },
    );
    expect(resolver).toHaveBeenCalledTimes(
      MAX_AUDIENCE_RESOLUTIONS_IN_FLIGHT + 1,
    );
    off();
  });
});

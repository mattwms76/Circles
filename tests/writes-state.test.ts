import { afterEach, describe, expect, it, vi } from "vitest";
import {
  mergeMessageHistoryPages,
  maximumDeliveredMessageId,
} from "../shared/message-pagination";
import {
  mergeLiveMessagesCache,
  contiguousMessageReadTarget,
  createContiguousMessageReadCoordinator,
} from "../lib/live-chat-realtime-apply";
import { createTypingState } from "../lib/typing-state";
import { isRealtimeEvent } from "../server/realtime-bus";
import { isDefinitiveMessageApplicationError } from "../lib/messaging-state";
import type { Message } from "../shared/social";
function message(id: number, conversationId = 3): Message {
  return {
    id,
    conversationId,
    author: {
      id: 7,
      name: "Synthetic",
      handle: "synthetic",
      bio: "",
      avatar: "",
      followers: 0,
      following: 0,
    },
    text: "",
    media: null,
    read: false,
    createdAt: new Date(1000 - id).toISOString(),
  };
}
const page = (from: number, count = 100) =>
  Array.from({ length: count }, (_, i) => message(from + i));
afterEach(() => vi.useRealTimers());
describe("ID-contiguous delivered message windows", () => {
  it("orders and acknowledges immutable IDs even with reversed timestamps", () => {
    const rows = [message(12), message(2), message(7)];
    expect(mergeMessageHistoryPages([rows]).map((row) => row.id)).toEqual([
      2, 7, 12,
    ]);
    expect(maximumDeliveredMessageId([...rows, message(100, 4)], 3)).toBe(12);
    expect(maximumDeliveredMessageId([], 3)).toBeUndefined();
  });
  it("retains every rollover spill row rather than silently dropping the first-page boundary", () => {
    const cache = { pages: [page(101), page(1)], pageParams: [undefined, 101] };
    const next = mergeLiveMessagesCache(cache, page(102));
    expect(next.pages[0]?.map((row) => row.id)).toEqual(
      Array.from({ length: 101 }, (_, i) => i + 101),
    );
    expect(mergeMessageHistoryPages(next.pages).map((row) => row.id)).toEqual(
      Array.from({ length: 201 }, (_, i) => i + 1),
    );
    expect(next.pageParams).toEqual([undefined, 101]);
  });
  it("resets disjoint islands to a newly delivered contiguous window and never acknowledges an unseen gap", () => {
    const next = mergeLiveMessagesCache(
      { pages: [page(1), page(1)], pageParams: [undefined, 1] },
      page(501),
    );
    expect(next.pages).toEqual([page(501)]);
    expect(next.pageParams).toEqual([undefined]);
    expect(contiguousMessageReadTarget(next, 3)).toBeUndefined();
    const bridged = {
      ...next,
      pages: [page(501), page(401), page(301), page(201), page(101), page(1)],
      pageParams: [undefined, 501, 401, 301, 201, 101],
    };
    expect(contiguousMessageReadTarget(bridged, 3)).toBe(600);
  });
  it("keeps the gap fence when React Query replaces auxiliary metadata while fetching older pages", () => {
    const state = createContiguousMessageReadCoordinator(
      { actorId: 7, credentialGeneration: 1, conversationId: 3 },
      () => ({ actorId: 7, credentialGeneration: 1, conversationId: 3 }),
    );
    expect(state.observe({ pages: [page(1)], pageParams: [undefined] })).toBe(
      100,
    );
    expect(
      state.observe({ pages: [page(501)], pageParams: [undefined] }),
    ).toBeUndefined();
    expect(
      state.observe({
        pages: [page(501), page(401)],
        pageParams: [undefined, 501],
      }),
    ).toBeUndefined();
    expect(
      state.observe({
        pages: [page(501), page(401), page(301), page(201), page(101), page(1)],
        pageParams: [undefined, 501, 401, 301, 201, 101],
      }),
    ).toBe(600);
    state.invalidate();
    expect(
      state.observe({ pages: [page(501)], pageParams: [undefined] }),
    ).toBeUndefined();
  });
  it("uses a fresh short/empty page as authority rather than retaining deleted protected rows", () => {
    expect(
      mergeLiveMessagesCache({ pages: [page(1)], pageParams: [undefined] }, [])
        .pages,
    ).toEqual([[]]);
  });
});
describe("typing producer/bus/consumer contract", () => {
  it("accepts exact fresh metadata and rejects text, invalid actors and expired/future hints", () => {
    vi.useFakeTimers();
    vi.setSystemTime(10000);
    const event = {
      type: "typing",
      conversationId: 3,
      userId: 8,
      expiresAt: 16000,
    };
    expect(isRealtimeEvent(event)).toBe(true);
    expect(isRealtimeEvent({ ...event, text: "private draft" })).toBe(false);
    expect(isRealtimeEvent({ ...event, userId: -1 })).toBe(false);
    expect(isRealtimeEvent({ ...event, expiresAt: 10000 })).toBe(false);
    expect(isRealtimeEvent({ ...event, expiresAt: 16001 })).toBe(false);
  });
  it("throttles producer, expires consumer in six seconds and fences account generations", () => {
    let current = { actorId: 7, conversationId: 3, credentialGeneration: 1 };
    const state = createTypingState(current, () => current);
    expect(state.shouldProduce("hello", 10000)).toBe(true);
    expect(state.shouldProduce("hello", 11000)).toBe(false);
    expect(state.shouldProduce("hello", 12000)).toBe(true);
    expect(
      state.receive(
        { type: "typing", conversationId: 3, userId: 8, expiresAt: 16000 },
        10000,
      ),
    ).toBe(true);
    expect(state.active(15999)).toEqual([8]);
    expect(state.active(16000)).toEqual([]);
    state.receive(
      { type: "typing", conversationId: 3, userId: 8, expiresAt: 18000 },
      12000,
    );
    current = { ...current, credentialGeneration: 3 };
    expect(state.active(13000)).toEqual([]);
    expect(state.shouldProduce("hello", 14000)).toBe(false);
  });
  it("never labels operational errors as definitely unsent", () => {
    expect(
      isDefinitiveMessageApplicationError({
        data: { code: "INTERNAL_SERVER_ERROR" },
      }),
    ).toBe(false);
    expect(
      isDefinitiveMessageApplicationError({
        data: { code: "SERVICE_UNAVAILABLE" },
      }),
    ).toBe(false);
    expect(
      isDefinitiveMessageApplicationError({ data: { code: "CONFLICT" } }),
    ).toBe(false);
  });
});

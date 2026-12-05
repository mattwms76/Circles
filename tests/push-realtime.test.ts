import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  buildExpoPushMessages,
  invalidTokensFromTickets,
  isExpoPushToken,
  sendExpoPush,
} from "../server/push-notifications";
import {
  publishRealtime,
  receiveRealtimeBroadcast,
  subscribeRealtime,
  realtimeSubscriberCount,
} from "../server/realtime-bus";
import { parseSseEvents } from "../lib/sse-parser";
import { socialServiceSource } from "./helpers/social-source";

const root = path.resolve(import.meta.dirname, "..");
const read = (rel: string) => readFileSync(path.join(root, rel), "utf8");

describe("expo push tokens and payloads", () => {
  it("accepts only real Expo token shapes", () => {
    expect(isExpoPushToken("ExponentPushToken[abc-DEF_123]")).toBe(true);
    expect(isExpoPushToken("ExpoPushToken[abc-DEF_123]")).toBe(true);
    // The old, mistyped prefix is no longer accepted.
    expect(isExpoPushToken("ExpCometshToken[abc-DEF_123]")).toBe(false);
    expect(isExpoPushToken("ExponentPushToken[]")).toBe(false);
    expect(isExpoPushToken("random-string")).toBe(false);
    expect(isExpoPushToken(42)).toBe(false);
  });

  it("builds one message per token with the payload data", () => {
    const messages = buildExpoPushMessages(["t1", "t2"], {
      title: "New message",
      body: "Hello",
      data: { kind: "message" },
    });
    expect(messages).toHaveLength(2);
    expect(messages[0]).toMatchObject({
      to: "t1",
      title: "New message",
      body: "Hello",
      data: { kind: "message" },
    });
  });

  it("flags only DeviceNotRegistered tickets for token cleanup", () => {
    expect(
      invalidTokensFromTickets(
        ["a", "b", "c"],
        [
          { status: "ok" },
          { status: "error", details: { error: "DeviceNotRegistered" } },
          { status: "error", details: { error: "MessageTooBig" } },
        ],
      ),
    ).toEqual(["b"]);
  });

  it("sends through the injected fetch and summarizes tickets", async () => {
    const summary = await sendExpoPush(
      ["ExponentPushToken[a]"],
      { title: "T", body: "B" },
      async () => ({
        ok: true,
        json: async () => ({ data: [{ status: "ok" }] }),
      }),
    );
    expect(summary).toEqual({ attempted: 1, accepted: 1, invalidTokens: [] });
  });

  it("never throws when the push service is unreachable", async () => {
    const summary = await sendExpoPush(
      ["ExponentPushToken[a]"],
      { title: "T", body: "B" },
      async () => {
        throw new Error("network down");
      },
    );
    expect(summary.attempted).toBe(1);
    expect(summary.accepted).toBe(0);
  });
});

describe("realtime bus", () => {
  it("delivers only to the target user's subscribers and cleans up", () => {
    const seen: unknown[] = [];
    const unsubscribe = subscribeRealtime(7, (event) => seen.push(event));
    publishRealtime(8, { type: "activity" });
    publishRealtime(7, { type: "message", conversationId: 3, messageId: 9 });
    expect(seen).toEqual([
      { type: "message", conversationId: 3, messageId: 9 },
    ]);
    expect(realtimeSubscriberCount(7)).toBe(1);
    unsubscribe();
    expect(realtimeSubscriberCount(7)).toBe(0);
  });

  it("a throwing subscriber does not break publishing", () => {
    const unsubscribe = subscribeRealtime(9, () => {
      throw new Error("broken");
    });
    expect(() => publishRealtime(9, { type: "activity" })).not.toThrow();
    unsubscribe();
  });

  it("delivers valid remote broadcasts and ignores malformed or content-bearing payloads", () => {
    const seen: unknown[] = [];
    const unsubscribe = subscribeRealtime(10, (event) => seen.push(event));
    receiveRealtimeBroadcast({
      instanceId: "another-api-instance",
      userId: 10,
      event: { type: "message", conversationId: 41 },
    });
    receiveRealtimeBroadcast({
      instanceId: "another-api-instance",
      userId: 10,
      event: { type: "message", conversationId: 41, body: "private content" },
    });
    receiveRealtimeBroadcast({
      instanceId: "another-api-instance",
      userId: "10",
      event: { type: "activity" },
    });

    expect(seen).toEqual([{ type: "message", conversationId: 41 }]);
    unsubscribe();
  });
});

describe("SSE stream parsing", () => {
  it("parses complete frames and keeps the partial tail", () => {
    const { events, rest } = parseSseEvents(
      ': connected\n\ndata: {"type":"activity"}\n\ndata: {"type":"mes',
    );
    expect(events).toEqual([{ type: "activity" }]);
    expect(rest).toContain('"type":"mes');
  });

  it("drops malformed frames without losing later events", () => {
    const { events } = parseSseEvents(
      'data: not-json\n\ndata: {"type":"message","conversationId":5,"messageId":2}\n\n',
    );
    expect(events).toEqual([
      { type: "message", conversationId: 5, messageId: 2 },
    ]);
  });
});

describe("push and realtime wiring", () => {
  it("uses PostgreSQL LISTEN/NOTIFY for replica delivery and releases it on shutdown", () => {
    const realtimeBus = read("server/realtime-bus.ts");
    expect(realtimeBus).toContain("LISTEN ${CHANNEL}");
    expect(realtimeBus).toContain("pg_catalog.pg_notify");
    expect(realtimeBus).toContain("registerDatabaseShutdownHook");
  });

  it("exposes the push router and the SSE endpoint", () => {
    expect(read("server/routers.ts")).toContain("push: pushRouter");
    expect(read("server/_core/realtime.ts")).toContain("/api/realtime/events");
    expect(read("server/_core/index.ts")).toContain(
      "registerRealtimeRoutes(app)",
    );
    const social = socialServiceSource();
    expect(social).toContain("publishRealtime(recipient");
    expect(social).toContain("notifiableConversationRecipients");
    expect(social).toContain("notifyUserPush(recipient");
    const migration = read("operations/migrations/0036_device_push_tokens.sql");
    expect(migration).toContain("PREPARED ONLY");
  });
});

import { describe, expect, it } from "vitest";
import {
  resolveNotificationResponseRoute,
  routeForPushPayload,
} from "../lib/push-routing";

describe("push notification tap routing", () => {
  it("routes message notifications to the exact conversation when conversationId is a positive integer", () => {
    expect(routeForPushPayload({ kind: "message", conversationId: "42" })).toBe(
      "/chat/42",
    );
    expect(routeForPushPayload({ kind: "message", conversationId: 7 })).toBe(
      "/chat/7",
    );
  });

  it("routes message-request taps to the sender profile or Messages, and acceptances to the chat", () => {
    expect(
      routeForPushPayload({ kind: "message_request", senderId: "15" }),
    ).toBe("/person/15");
    expect(routeForPushPayload({ kind: "message_request" })).toBe("/messages");
    expect(
      routeForPushPayload({
        kind: "message_request_accepted",
        conversationId: "88",
      }),
    ).toBe("/chat/88");
    expect(routeForPushPayload({ kind: "message_request_accepted" })).toBe(
      "/messages",
    );
  });

  it("refuses message notifications with missing, zero, negative, or path-traversal conversationIds", () => {
    expect(routeForPushPayload({ kind: "message" })).toBeNull();
    expect(
      routeForPushPayload({ kind: "message", conversationId: "0" }),
    ).toBeNull();
    expect(
      routeForPushPayload({ kind: "message", conversationId: "-5" }),
    ).toBeNull();
    expect(
      routeForPushPayload({
        kind: "message",
        conversationId: "12/../admin",
      }),
    ).toBeNull();
    expect(
      routeForPushPayload({
        kind: "message",
        conversationId: "https://evil.example",
      }),
    ).toBeNull();
  });

  it("routes comment and moderation notifications to the updates inbox", () => {
    expect(routeForPushPayload({ kind: "comment_on_your_post" })).toBe(
      "/updates",
    );
    expect(routeForPushPayload({ kind: "moderation_post_removed" })).toBe(
      "/updates",
    );
    expect(routeForPushPayload({ kind: "moderation_appeal_received" })).toBe(
      "/updates",
    );
    expect(routeForPushPayload({ kind: "moderation_appeal_decided" })).toBe(
      "/updates",
    );
    expect(routeForPushPayload({ kind: "membership_requested" })).toBe(
      "/updates",
    );
    expect(routeForPushPayload({ kind: "membership_approved" })).toBe(
      "/updates",
    );
  });

  it("routes scheduled stream reminders to the live lobby and graduation reminders to the graduation screen", () => {
    expect(
      routeForPushPayload({
        kind: "scheduled_stream_reminder",
        streamScheduleId: "9",
      }),
    ).toBe("/live");
    expect(routeForPushPayload({ kind: "teen_graduation_reminder" })).toBe(
      "/account/graduation",
    );
  });

  it("returns null for unknown kinds or malformed payloads", () => {
    expect(routeForPushPayload(null)).toBeNull();
    expect(routeForPushPayload("message")).toBeNull();
    expect(routeForPushPayload([])).toBeNull();
    expect(routeForPushPayload({ kind: "https://evil.example" })).toBeNull();
  });

  it("extracts the identifier and route from an Expo notification response", () => {
    expect(
      resolveNotificationResponseRoute({
        notification: {
          request: {
            identifier: "notif-123",
            content: {
              data: { kind: "message", conversationId: "88" },
            },
          },
        },
      }),
    ).toEqual({
      identifier: "notif-123",
      route: "/chat/88",
    });
    expect(resolveNotificationResponseRoute(null)).toEqual({
      identifier: null,
      route: null,
    });
  });
  it("routes privacy-preserving generic push payloads (omitted or empty data) to the updates inbox", () => {
    expect(routeForPushPayload(undefined)).toBe("/updates");
    expect(routeForPushPayload({})).toBe("/updates");
    expect(
      resolveNotificationResponseRoute({
        notification: {
          request: {
            identifier: "notif-generic",
            content: {
              title: "Circles",
              body: "Open Circles to check for updates.",
            },
          },
        },
      }),
    ).toEqual({
      identifier: "notif-generic",
      route: "/updates",
    });
  });
});

describe("per-kind push routes", () => {
  it("opens the commented post or the circle when the payload names it", () => {
    expect(
      routeForPushPayload({ kind: "comment_on_your_post", postId: "42" }),
    ).toBe("/post/42");
    expect(routeForPushPayload({ kind: "comment_on_your_post" })).toBe(
      "/updates",
    );
    expect(
      routeForPushPayload({ kind: "membership_requested", circleId: "7" }),
    ).toBe("/circle/7");
    expect(
      routeForPushPayload({ kind: "membership_approved", circleId: "x" }),
    ).toBe("/updates");
  });
});

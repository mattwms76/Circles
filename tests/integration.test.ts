import { describe, expect, it } from "vitest";
import {
  PROJECT_ROOT,
  deriveEndpointInventory,
  verifyReadOnlyEndpoints,
} from "../scripts/recover-api.mjs";
import { isCurrentSourceQueryForPath } from "../lib/source-query-invalidation";

type Call = { name: string; input: unknown; authenticated: boolean };
const thread = {
  id: 204,
  name: "Synthetic peer",
  avatar: "/public-avatar.jpg",
  kind: "direct",
  circleId: null,
  lastMessage: "Synthetic message",
  updatedAt: "2026-11-11T12:00:00.000Z",
  unread: 1,
};
const cursor = {
  snapshot: "10:20:12,15",
  messageCeiling: 500,
  conversationCeiling: 204,
  activityId: 499,
  id: 204,
  scope: "a".repeat(64),
};

async function verifyInbox(payload: unknown, ids: Record<string, number> = {}) {
  const derived = deriveEndpointInventory(PROJECT_ROOT);
  const inventory = {
    ...derived,
    endpoints: derived.endpoints.filter((endpoint: { name: string }) =>
      ["auth.me", "social.conversations", "social.conversationsPage"].includes(
        endpoint.name,
      ),
    ),
  };
  const calls: Call[] = [];
  const result = await verifyReadOnlyEndpoints({
    apiBaseUrl: "https://synthetic.invalid",
    inventory,
    auth: { bearerToken: "synthetic-integration-only-token", ids },
    fetchImpl: async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input));
      const name = url.pathname.replace("/api/trpc/", "");
      const authenticated = new Headers(init?.headers).has("authorization");
      const encoded = url.searchParams.get("input");
      const queryInput = encoded ? JSON.parse(encoded).json : undefined;
      calls.push({ name, authenticated, input: queryInput });
      expect(init?.method).toBe("GET");
      expect(init?.redirect).toBe("error");
      if (!authenticated && name !== "auth.me") {
        return new Response(
          JSON.stringify({ error: { data: { code: "UNAUTHORIZED" } } }),
          { status: 401 },
        );
      }
      const value =
        name === "auth.me"
          ? authenticated
            ? { id: 101, openId: "synthetic-actor" }
            : null
          : name === "social.conversationsPage"
            ? payload
            : [thread];
      return new Response(
        JSON.stringify({ result: { data: { json: value } } }),
        { status: 200 },
      );
    },
  });
  return { result, calls };
}

function inboxPositive(
  result: Awaited<ReturnType<typeof verifyInbox>>["result"],
) {
  return result.checks.find(
    (check: { name: string; check: string }) =>
      check.name === "social.conversationsPage" && check.check === "positive",
  );
}

describe("remediation11 integrated inbox/tooling contracts", () => {
  it("recognizes every current query and keeps exact lookup separate from bounded browse", () => {
    const inventory = deriveEndpointInventory(PROJECT_ROOT);
    expect(inventory.endpoints).toHaveLength(42);
    expect(
      inventory.endpoints.every(
        (endpoint: { supported: boolean }) => endpoint.supported,
      ),
    ).toBe(true);
    expect(
      inventory.endpoints.find(
        (endpoint: { name: string }) =>
          endpoint.name === "social.conversations",
      ),
    ).toMatchObject({
      requiresAuth: true,
      identifier: { source: "conversationId", field: "conversationId" },
      exactIdentifierInput: true,
    });
    expect(
      inventory.endpoints.find(
        (endpoint: { name: string }) =>
          endpoint.name === "social.conversationsPage",
      ),
    ).toMatchObject({
      requiresAuth: true,
      expected: "inbox-page",
      input: { limit: 20 },
    });
  });

  it("never dispatches exact-thread verification without an existing identifier", async () => {
    const { result, calls } = await verifyInbox({
      items: [],
      nextCursor: null,
    });
    expect(calls.some((call) => call.name === "social.conversations")).toBe(
      false,
    );
    expect(result.complete).toBe(false);
    expect(result.checks).toContainEqual(
      expect.objectContaining({
        name: "social.conversations",
        check: "positive",
        status: "skipped",
        reason: "missing_existing_identifier",
      }),
    );
    expect(inboxPositive(result)).toMatchObject({ status: "passed" });
  });

  it.each([
    ["empty final page", { items: [], nextCursor: null }],
    ["nonempty final page", { items: [thread], nextCursor: null }],
    ["bounded continuation", { items: [thread], nextCursor: cursor }],
  ])(
    "accepts the actual %s DTO and dispatches only exact existing lookup",
    async (_label, payload) => {
      const { result, calls } = await verifyInbox(payload, {
        conversationId: 204,
      });
      expect(result.complete).toBe(true);
      expect(inboxPositive(result)).toMatchObject({ status: "passed" });
      expect(
        calls
          .filter((call) => call.name === "social.conversations")
          .map((call) => call.input),
      ).toEqual([{ conversationId: 204 }, { conversationId: 204 }]);
      expect(
        calls
          .filter((call) => call.name === "social.conversationsPage")
          .map((call) => call.input),
      ).toEqual([{ limit: 20 }, { limit: 20 }]);
    },
  );

  it.each([
    ["legacy array", []],
    ["missing continuation field", { items: [] }],
    ["expanded DTO", { items: [], nextCursor: null, hasMore: false }],
    [
      "over requested limit",
      { items: Array.from({ length: 21 }, () => thread), nextCursor: null },
    ],
    [
      "wrong circle affinity",
      {
        items: [{ ...thread, kind: "circle", circleId: null }],
        nextCursor: null,
      },
    ],
    [
      "invalid timestamp",
      { items: [{ ...thread, updatedAt: "invalid" }], nextCursor: null },
    ],
    [
      "negative unread count",
      { items: [{ ...thread, unread: -1 }], nextCursor: null },
    ],
    [
      "legacy timestamp cursor",
      { items: [], nextCursor: { id: 1, createdAt: thread.updatedAt } },
    ],
    [
      "cursor above message ceiling",
      { items: [], nextCursor: { ...cursor, activityId: 501 } },
    ],
    [
      "cursor above conversation ceiling",
      { items: [], nextCursor: { ...cursor, id: 205 } },
    ],
    [
      "expanded cursor",
      { items: [], nextCursor: { ...cursor, private: true } },
    ],
    ["wrong scope", { items: [], nextCursor: { ...cursor, scope: "wrong" } }],
  ])("rejects %s without claiming verification", async (_label, payload) => {
    const { result } = await verifyInbox(payload, { conversationId: 204 });
    expect(result.complete).toBe(false);
    expect(inboxPositive(result)).toMatchObject({ status: "failed" });
  });

  it("refreshes only a current actor's newest inbox page through the source bridge", () => {
    const key = (input: Record<string, unknown>) => [
      ["social", "conversationsPage"],
      { input, type: "query" },
    ];
    expect(
      isCurrentSourceQueryForPath(
        key({ viewerScope: 101, limit: 20 }),
        "/messages",
        101,
      ),
    ).toBe(true);
    expect(
      isCurrentSourceQueryForPath(
        key({ viewerScope: 102, limit: 20 }),
        "/messages",
        101,
      ),
    ).toBe(false);
    expect(
      isCurrentSourceQueryForPath(
        key({ viewerScope: 101, limit: 20, cursor }),
        "/messages",
        101,
      ),
    ).toBe(false);
    expect(
      isCurrentSourceQueryForPath(
        key({ viewerScope: 101, limit: 20 }),
        "/messages",
        null,
      ),
    ).toBe(false);
  });
});

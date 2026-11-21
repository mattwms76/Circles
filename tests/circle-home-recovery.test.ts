import { describe, expect, it } from "vitest";
const { deriveEndpointInventory, PROJECT_ROOT, verifyReadOnlyEndpoints } =
  await import(new URL("../scripts/recover-api.mjs", import.meta.url).href);

// Phase 1.6: Circle Home is a signed-in read, so the verifier proves the anonymous denial and then
// reads it with a synthetic bearer after auth.me establishes the authenticated context.
const base = {
  circleId: 11,
  viewerId: 1,
  welcomeMessage: "Welcome, everyone.",
  rules: ["Respect privacy."],
  pinnedPost: null,
  canManage: false,
  updatedAt: "2026-10-23T10:00:00Z",
};

async function verifyHome(payload: unknown) {
  const derived = deriveEndpointInventory(PROJECT_ROOT);
  const endpoints = derived.endpoints.filter((endpoint: { name: string }) =>
    ["auth.me", "circleHome.get"].includes(endpoint.name),
  );
  expect(endpoints).toHaveLength(2);
  const calls: string[] = [];
  const result = await verifyReadOnlyEndpoints({
    apiBaseUrl: "http://127.0.0.1:3000",
    inventory: { ...derived, endpoints },
    auth: { bearerToken: "synthetic-bearer", ids: { circleId: 11 } },
    fetchImpl: async (input: unknown, options?: RequestInit) => {
      const route = new URL(String(input)).pathname.split("/").pop();
      const authenticated = new Headers(options?.headers).has("Authorization");
      calls.push(`${route}:${authenticated ? "auth" : "anon"}`);
      if (!authenticated) {
        return new Response(
          route === "auth.me"
            ? JSON.stringify({ result: { data: { json: null } } })
            : JSON.stringify({ error: { data: { code: "UNAUTHORIZED" } } }),
          {
            status: route === "auth.me" ? 200 : 401,
            headers: { "content-type": "application/json" },
          },
        );
      }
      const json =
        route === "auth.me" ? { id: 1, openId: "synthetic" } : payload;
      return new Response(JSON.stringify({ result: { data: { json } } }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    },
  });
  expect(calls).toContain("circleHome.get:anon");
  expect(calls).toContain("circleHome.get:auth");
  return {
    ...result,
    checks: result.checks.filter(
      (check: { name: string }) => check.name === "circleHome.get",
    ),
  };
}

describe("Circle Home guarded recovery", () => {
  it("discovers only the source-derived read and accepts a bounded public response", async () => {
    const result = await verifyHome(base);
    expect(result.complete).toBe(true);
    expect(result.summary.failed).toBe(0);
    const inventory = deriveEndpointInventory(PROJECT_ROOT);
    expect(
      inventory.endpoints.some((endpoint: { name: string }) =>
        /circleHome\.(update|pin)/.test(endpoint.name),
      ),
    ).toBe(false);
  });

  it("uses Unicode code-point bounds for supplementary characters", async () => {
    const result = await verifyHome({
      ...base,
      welcomeMessage: "😀".repeat(2000),
      rules: ["😀".repeat(300)],
    });
    expect(result.complete).toBe(true);
  });

  it.each([
    ["missing content fields", { circleId: 11 }],
    ["oversized astral rule", { ...base, rules: ["😀".repeat(301)] }],
    [
      "oversized astral welcome",
      { ...base, welcomeMessage: "😀".repeat(2001) },
    ],
    ["multiline rule", { ...base, rules: ["one\ntwo"] }],
    ["duplicate rule", { ...base, rules: ["Be kind.", "be kind."] }],
    ["unnormalized rule", { ...base, rules: [" wrapped "] }],
    ["oversized welcome", { ...base, welcomeMessage: "x".repeat(2_001) }],
    [
      "too many rules",
      { ...base, rules: Array.from({ length: 11 }, () => "rule") },
    ],
    ["blank rule", { ...base, rules: ["   "] }],
    ["non-text rule", { ...base, rules: [42] }],
    ["oversized rule", { ...base, rules: ["x".repeat(301)] }],
    ["guest manager authority", { ...base, viewerId: null, canManage: true }],
    ["guest viewer", { ...base, viewerId: null }],
    ["extra fields", { ...base, unexpectedPrivateData: "synthetic" }],
    [
      "cross-circle pinned target",
      {
        ...base,
        pinnedPost: {
          id: 1,
          circleId: 22,
          text: "synthetic",
          author: { id: 1 },
        },
      },
    ],
    ["invalid timestamp", { ...base, updatedAt: "not-a-date" }],
  ])("rejects %s", async (_label, payload) => {
    const result = await verifyHome(payload);
    expect(result.complete).toBe(false);
    expect(result.checks).toEqual([
      { name: "circleHome.get", check: "anonymous_denial", status: "passed" },
      {
        name: "circleHome.get",
        check: "positive",
        status: "failed",
        reason: "query_failed_or_shape_invalid",
      },
    ]);
  });
});

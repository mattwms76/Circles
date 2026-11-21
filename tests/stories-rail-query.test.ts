import { describe, expect, it, vi } from "vitest";
import { STORY_RAIL_PAGE_SIZE } from "../shared/stories";

const calls = vi.hoisted(
  () => [] as { input: unknown; options: Record<string, unknown> }[],
);

vi.mock("@/shared/stories", async () => import("../shared/stories"));
vi.mock("@/lib/trpc", () => ({
  trpc: {
    stories: {
      rail: {
        useInfiniteQuery: (
          input: unknown,
          options: Record<string, unknown>,
        ) => {
          calls.push({ input, options });
          return {};
        },
      },
    },
  },
}));

const { useStoriesRailQuery } =
  await import("../hooks/server/use-stories-rail-query");

// The hook only forwards its arguments to trpc, so it can be called directly.
const queryHook: typeof useStoriesRailQuery = useStoriesRailQuery;

function capture(viewerId: number | null, foreground: boolean) {
  calls.length = 0;
  queryHook({ viewerId, foreground });
  return calls[0];
}

describe("Stories rail query contract", () => {
  it("uses bounded pages scoped to the viewer", () => {
    expect(STORY_RAIL_PAGE_SIZE).toBeLessThanOrEqual(50);
    expect(capture(71, true).input).toEqual({
      viewerScope: 71,
      limit: STORY_RAIL_PAGE_SIZE,
    });
  });

  it("never queries for a guest, and always refetches fresh without retrying", () => {
    expect(capture(null, true).options).toMatchObject({
      enabled: false,
      staleTime: 0,
      refetchOnMount: "always",
      retry: false,
    });
    expect(capture(71, true).options.enabled).toBe(true);
  });

  it("polls every 30 seconds in the foreground and not at all in the background", () => {
    expect(capture(71, true).options.refetchInterval).toBe(30_000);
    expect(capture(71, false).options.refetchInterval).toBe(false);
  });

  it("only follows a cursor from a ready page that belongs to the current viewer", () => {
    const next = capture(71, true).options.getNextPageParam as (
      page: unknown,
    ) => unknown;
    const cursor = { id: 9 };
    expect(next({ ready: true, viewerId: 71, nextCursor: cursor })).toBe(
      cursor,
    );
    expect(
      next({ ready: true, viewerId: 71, nextCursor: null }),
    ).toBeUndefined();
    expect(
      next({ ready: false, viewerId: 71, nextCursor: cursor }),
    ).toBeUndefined();
    expect(
      next({ ready: true, viewerId: 72, nextCursor: cursor }),
    ).toBeUndefined();
  });
});

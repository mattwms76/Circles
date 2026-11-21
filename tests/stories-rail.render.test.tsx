import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { act } from "react-test-renderer";
import {
  allText,
  byProp,
  byType,
  press,
  renderTree,
} from "./helpers/render-tree";

const NOW = Date.parse("2026-11-13T09:00:00.000Z");

const fixture = vi.hoisted(() => ({
  foreground: true,
  queryArgs: [] as unknown[],
  rail: {} as Record<string, unknown>,
  ownStories: {
    data: undefined,
    isFetchedAfterMount: false,
    isError: false,
    dataUpdatedAt: 0,
  } as Record<string, unknown>,
  fallbackArgs: [] as unknown[],
}));

vi.mock("react-native", () => ({
  Pressable: "Pressable",
  ScrollView: "ScrollView",
  View: "View",
}));
vi.mock("@/hooks/use-foreground-state", () => ({
  useForegroundState: () => fixture.foreground,
}));
vi.mock("../hooks/server/use-stories-rail-query", () => ({
  useStoriesRailQuery: (args: unknown) => {
    fixture.queryArgs.push(args);
    return { rail: fixture.rail };
  },
}));
vi.mock("../hooks/server/use-own-stories-fallback", () => ({
  useOwnStoriesFallback: (args: unknown) => {
    fixture.fallbackArgs.push(args);
    return { ownStories: fixture.ownStories };
  },
}));
vi.mock("../components/circles-ui", () => ({
  Button: "Button",
  C: {
    bg: "bg",
    action: "action",
    actionText: "actionText",
    coral: "coral",
    controlBorder: "border",
    muted: "m",
    secondary: "s",
    ink: "ink",
  },
  Icon: "Icon",
  T: "T",
}));
vi.mock("../components/user-avatar", () => ({ UserAvatar: "UserAvatar" }));

const { StoriesRail } = await import("../components/stories-rail");

const group = (id: number, name: string, hasUnwatched = true) => ({
  author: { id, name, handle: name.toLowerCase(), avatar: null },
  count: 2,
  watchedCount: hasUnwatched ? 1 : 2,
  hasUnwatched,
  latestAt: new Date(NOW - 3_600_000).toISOString(),
});
const railPage = (groups: ReturnType<typeof group>[], viewerId = 71) => ({
  viewerId,
  serverTime: new Date(NOW).toISOString(),
  ready: true,
  groups,
  nextCursor: null,
});
const settled = (groups: ReturnType<typeof group>[], extra = {}) => ({
  data: { pages: [railPage(groups)] },
  isError: false,
  isLoading: false,
  isFetching: false,
  isFetchedAfterMount: true,
  isFetchingNextPage: false,
  hasNextPage: false,
  dataUpdatedAt: NOW,
  refetch: vi.fn(),
  fetchNextPage: vi.fn(),
  ...extra,
});

const onAdd = vi.fn();
const onAuthor = vi.fn();
const rail = (viewerId: number | null = 71) =>
  createElement(StoriesRail, {
    viewerId,
    ownName: "Ari Stone",
    ownAvatar: null,
    onAdd,
    onAuthor,
  });
const testId = (tree: Awaited<ReturnType<typeof renderTree>>, id: string) =>
  byProp(tree, "testID", id);

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

beforeEach(() => {
  vi.useFakeTimers({
    now: NOW,
    toFake: ["Date", "setInterval", "clearInterval"],
  });
  fixture.foreground = true;
  fixture.queryArgs = [];
  fixture.fallbackArgs = [];
  fixture.rail = settled([]);
  fixture.ownStories = {
    data: undefined,
    isFetchedAfterMount: false,
    isError: false,
    dataUpdatedAt: 0,
  };
  onAdd.mockReset();
  onAuthor.mockReset();
});

describe("StoriesRail", () => {
  it("tells guests to sign in and does not show cached signed-in groups", async () => {
    fixture.rail = settled([group(1, "Bo Lane")]);
    const tree = await renderTree(rail(null));
    expect(testId(tree, "home-stories-guest")).toHaveLength(1);
    expect(testId(tree, "home-story-author-1")).toHaveLength(0);
    expect(testId(tree, "home-add-story")[0].props.accessibilityLabel).toBe(
      "Sign in to add a story",
    );
    await press(testId(tree, "home-add-story")[0]);
    expect(onAdd).toHaveBeenCalledTimes(1);
  });

  it("shows loading until a fresh read has settled, then an empty prompt", async () => {
    fixture.rail = settled([], { isFetchedAfterMount: false });
    const loading = await renderTree(rail());
    expect(testId(loading, "home-stories-loading")).toHaveLength(1);
    fixture.rail = settled([]);
    const empty = await renderTree(rail());
    expect(testId(empty, "home-stories-empty")).toHaveLength(1);
  });

  it("hides groups on a query error and offers one retry", async () => {
    const refetch = vi.fn();
    fixture.rail = settled([group(1, "Bo Lane")], { isError: true, refetch });
    const tree = await renderTree(rail());
    expect(testId(tree, "home-stories-error")).toHaveLength(1);
    expect(testId(tree, "home-story-author-1")).toHaveLength(0);
    await press(byProp(tree, "title", "Retry Stories")[0]);
    expect(refetch).toHaveBeenCalledTimes(1);
  });

  it("reports stories as unavailable when a page belongs to another account or is not ready", async () => {
    const refetch = vi.fn();
    fixture.rail = settled([], { refetch });
    (fixture.rail.data as { pages: unknown[] }).pages = [
      railPage([group(1, "Bo Lane")], 72),
    ];
    const tree = await renderTree(rail());
    expect(testId(tree, "home-stories-unavailable")).toHaveLength(1);
    expect(testId(tree, "home-story-author-1")).toHaveLength(0);
    await press(byProp(tree, "title", "Check Stories availability")[0]);
    expect(refetch).toHaveBeenCalledTimes(1);
  });

  it("puts the viewer's own story first, labels it, and rings unwatched stories apart from watched", async () => {
    fixture.rail = settled([
      group(1, "Bo Lane", false),
      group(71, "Ari Stone"),
      group(2, "Cy Reed"),
    ]);
    const tree = await renderTree(rail());
    const order = byType(tree, "Pressable")
      .map((node) => node.props.testID as string)
      .filter((id) => id?.startsWith("home-story-author-"));
    expect(order).toEqual([
      "home-story-author-71",
      "home-story-author-1",
      "home-story-author-2",
    ]);
    expect(
      testId(tree, "home-story-author-71")[0].props.accessibilityLabel,
    ).toBe("Your story, unwatched stories");
    expect(
      testId(tree, "home-story-author-1")[0].props.accessibilityLabel,
    ).toBe("Bo Lane’s stories, all watched");
    const rings = byType(tree, "View").filter((node) =>
      String(node.props.testID).startsWith("story-ring-"),
    );
    expect(
      rings.map((ring) => [ring.props.testID, ring.props.style.borderColor]),
    ).toEqual([
      ["story-ring-unwatched", "coral"],
      ["story-ring-watched", "border"],
      ["story-ring-unwatched", "coral"],
    ]);
    expect(allText(tree)).toContain("Your story");
    expect(allText(tree)).toContain("Bo");
    await press(testId(tree, "home-story-author-1")[0]);
    expect(onAuthor).toHaveBeenCalledWith(1);
  });

  it("keeps Add story separate from the author entries", async () => {
    fixture.rail = settled([group(71, "Ari Stone")]);
    const tree = await renderTree(rail());
    expect(testId(tree, "home-add-story")[0].props.accessibilityLabel).toBe(
      "Add story",
    );
    await press(testId(tree, "home-add-story")[0]);
    expect(onAdd).toHaveBeenCalledTimes(1);
    expect(onAuthor).not.toHaveBeenCalled();
  });

  it("shows More Stories only when another page exists and loads it on press", async () => {
    const fetchNextPage = vi.fn();
    fixture.rail = settled([group(1, "Bo Lane")], {
      hasNextPage: true,
      fetchNextPage,
    });
    const tree = await renderTree(rail());
    await press(byProp(tree, "title", "More Stories")[0]);
    expect(fetchNextPage).toHaveBeenCalledTimes(1);
    fixture.rail = settled([group(1, "Bo Lane")]);
    const done = await renderTree(rail());
    expect(byProp(done, "title", "More Stories")).toHaveLength(0);
  });

  it("drops a group once its 24 hours elapse while the screen stays open", async () => {
    const nearExpiry = {
      ...group(1, "Bo Lane"),
      latestAt: new Date(NOW - 24 * 3_600_000 + 2_000).toISOString(),
    };
    fixture.rail = settled([nearExpiry]);
    const tree = await renderTree(rail());
    expect(testId(tree, "home-story-author-1")).toHaveLength(1);
    await act(async () => {
      vi.advanceTimersByTime(3_000);
    });
    expect(testId(tree, "home-story-author-1")).toHaveLength(0);
  });

  it("stops the expiry clock while the app is in the background", async () => {
    fixture.foreground = false;
    const clear = vi.spyOn(globalThis, "setInterval");
    await renderTree(rail());
    expect(clear).not.toHaveBeenCalled();
  });

  it("scopes its reads to the signed-in viewer", async () => {
    await renderTree(rail(71));
    expect(fixture.queryArgs[0]).toEqual({ viewerId: 71, foreground: true });
  });
});

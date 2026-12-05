import React from "react";
import { act } from "react-test-renderer";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  allText,
  byProp,
  byType,
  press,
  renderTree,
  rerender,
  type,
} from "./helpers/render-tree";
import { CIRCLES_PALETTES } from "../lib/circles-palette";
import { setLocale } from "../lib/i18n";
import { d4Copy } from "../lib/design-d4-copy";

const fixture = vi.hoisted(() => ({
  actor: 9101 as number | null,
  auth: "authenticated",
  search: "",
  criteria: { search: "", category: "All", joinedOnly: false },
  membershipsEmpty: false,
  continuation: null as null | (() => void),
  push: vi.fn(),
  requireAuth: vi.fn(),
  next: vi.fn(),
  retry: vi.fn(),
  feedItems: [{ id: 9401 }],
  people: [] as {
    id: number;
    name: string;
    handle: string;
    bio: string;
    isFollowing: boolean;
  }[],
}));
vi.mock("react-native", () => ({
  View: "View",
  Pressable: "Pressable",
  ScrollView: "ScrollView",
  TextInput: "TextInput",
  Share: { share: vi.fn() },
  useWindowDimensions: () => ({ width: 390 }),
}));
vi.mock("expo-router", () => ({
  useRouter: () => ({ push: fixture.push }),
  useLocalSearchParams: () => ({}),
  useFocusEffect: () => {},
}));
vi.mock("../components/circles-ui", () => ({
  C: CIRCLES_PALETTES.light,
  T: "T",
  Heading: "Heading",
  Button: "Button",
  Empty: "Empty",
  Loading: "Loading",
  Icon: "Icon",
  IconButton: "IconButton",
  Pill: "Pill",
  photo: { mountains: "https://example.test/cover.jpg" },
  s: { row: {}, between: {}, card: {}, divider: {}, title: {} },
}));
vi.mock("../components/app-shell", () => ({ AppShell: "AppShell" }));
vi.mock("../components/post-card", () => ({ PostCard: "PostCard" }));
vi.mock("../components/circle-card", () => ({ CircleCard: "CircleCard" }));
vi.mock("../components/media-image", () => ({ Image: "Image" }));
vi.mock("../components/user-avatar", () => ({ UserAvatar: "UserAvatar" }));
vi.mock("../components/virtual-list", () => ({ VirtualList: "VirtualList" }));
vi.mock("../components/stories-rail", () => ({ StoriesRail: "StoriesRail" }));
vi.mock("../components/graduation-banner", () => ({
  GraduationBanner: "GraduationBanner",
}));
vi.mock("../components/onboarding-entry", () => ({
  OnboardingEntry: "OnboardingEntry",
}));
vi.mock("../components/status-message", () => ({
  StatusMessage: "StatusMessage",
}));
vi.mock("../components/discover/discover-collection-controls", () => ({
  CollectionFooter: "CollectionFooter",
  RetainedPagedError: "RetainedPagedError",
}));
vi.mock("../hooks/circles-context", () => ({
  useCircles: () => ({
    user: fixture.actor ? { id: fixture.actor, name: "Synthetic" } : null,
    authState: fixture.auth,
    requireAuth: fixture.requireAuth,
    notify: vi.fn(),
  }),
}));
function query(items: unknown[], more = false) {
  return {
    data: { pages: [{ items }] },
    isLoading: false,
    isError: false,
    isFetching: false,
    isFetchingNextPage: false,
    isFetchNextPageError: false,
    isRefetchError: false,
    hasNextPage: more,
    fetchNextPage: fixture.next,
    refetch: fixture.retry,
  };
}
vi.mock("../hooks/server/use-home-screen-data", () => ({
  useHomeScreenData: () => ({
    feed: query(fixture.feedItems),
    myProfile: { data: undefined, isError: false },
    lives: { data: [], isLoading: false, isError: false },
  }),
}));
vi.mock("../hooks/server/use-discover-screen-instance-data", () => ({
  useDiscoverScreenInstanceData: ({ search }: { search: string }) => {
    fixture.search = search;
    return {
      people: query(fixture.people, true),
      circles: query([]),
      feed: query([]),
      lives: { data: [] },
      utils: {},
      follow: { mutate: vi.fn() },
    };
  },
}));
vi.mock("../hooks/server/use-circles-screen-data", () => ({
  useCirclesScreenData: (criteria: typeof fixture.criteria) => {
    fixture.criteria = criteria;
    return {
      circles: query(
        criteria.search ||
          criteria.category !== "All" ||
          (criteria.joinedOnly && fixture.membershipsEmpty)
          ? []
          : [{ id: 9202 }],
      ),
    };
  },
}));

const { default: Home } = await import("../app/(tabs)/index");
const { default: Discover } = await import("../app/(tabs)/discover");
const { default: Circles } = await import("../app/(tabs)/circles");
const { PostCardActionBar } =
  await import("../components/post-card/post-card-action-bar");
type Tree = Awaited<ReturnType<typeof renderTree>>;
const button = (tree: Tree, title: string) =>
  byType(tree, "Button", (n) => n.props.title === title)[0];
const pill = (tree: Tree, title: string) =>
  byType(tree, "Pill", (n) => n.props.title === title)[0];
const empty = (tree: Tree) => byType(tree, "Empty")[0];
beforeEach(() => {
  setLocale("en");
  fixture.actor = 9101;
  fixture.auth = "authenticated";
  fixture.feedItems = [{ id: 9401 }];
  fixture.continuation = null;
  fixture.membershipsEmpty = false;
  fixture.people = Array.from({ length: 20 }, (_, i) => ({
    id: 9120 + i,
    name: `Person ${i}`,
    handle: `person-${i}`,
    bio: "Synthetic biography",
    isFollowing: false,
  }));
  vi.clearAllMocks();
  fixture.requireAuth.mockImplementation((action: () => void) => {
    if (fixture.actor) action();
    else fixture.continuation = action;
  });
});

describe("D4 source-equivalent host fixtures (not browser/native/provider proof)", () => {
  it("D4.1 keeps a four-person overview and See all preserves search/full People paging", async () => {
    const tree = await renderTree(<Discover />);
    await type(byProp(tree, "testID", "discover-search")[0], "Alex");
    expect(byType(tree, "UserAvatar")).toHaveLength(4);
    expect(byType(tree, "CollectionFooter")).toHaveLength(0);
    await press(button(tree, "See all people"));
    expect(byType(tree, "UserAvatar")).toHaveLength(20);
    expect(fixture.search).toBe("Alex");
    expect(byProp(tree, "testID", "discover-search")[0].props.value).toBe(
      "Alex",
    );
    expect(pill(tree, "People").props.selected).toBe(true);
    expect(byType(tree, "CollectionFooter")).toHaveLength(1);
    await act(async () => byType(tree, "CollectionFooter")[0].props.onAppend());
    expect(fixture.next).toHaveBeenCalledTimes(1);
    fixture.people.push({
      id: 9160,
      name: "Next page",
      handle: "next-page",
      bio: "Another person",
      isFollowing: false,
    });
    await rerender(tree, <Discover />);
    expect(byType(tree, "UserAvatar")).toHaveLength(21);
    await press(pill(tree, "For you"));
    expect(byType(tree, "UserAvatar")).toHaveLength(4);
    expect(fixture.search).toBe("Alex");
  });
  it("D4.2 first-moment intent waits for required login and uses explicit post mode", async () => {
    fixture.actor = null;
    fixture.auth = "guest";
    fixture.feedItems = [];
    const tree = await renderTree(<Home />);
    expect(empty(tree).props.action).toBe("Share your first moment");
    await act(async () => empty(tree).props.onAction());
    expect(fixture.requireAuth).toHaveBeenCalledTimes(1);
    expect(fixture.push).not.toHaveBeenCalled();
    fixture.actor = 9101;
    fixture.auth = "authenticated";
    await act(async () => fixture.continuation?.());
    expect(fixture.push).toHaveBeenCalledWith("/create?mode=post");
    await press(button(tree, "Explore"));
    expect(fixture.push).toHaveBeenCalledWith("/discover");
  });
  it("D4.2 retains following/circle-specific alternatives", async () => {
    fixture.feedItems = [];
    const tree = await renderTree(<Home />);
    await press(pill(tree, "Following"));
    expect(empty(tree).props.action).toBe("Explore");
    await act(async () => empty(tree).props.onAction());
    expect(fixture.push).toHaveBeenCalledWith("/discover");
    await press(pill(tree, "Your circles"));
    expect(empty(tree).props.action).toBe("Find a circle");
    await act(async () => empty(tree).props.onAction());
    expect(fixture.push).toHaveBeenCalledWith("/circles");
    expect(button(tree, "Share your first moment")).toBeUndefined();
  });
  it("D4.3 ordinary completion is neutral and invitations are guest-only", async () => {
    for (const auth of ["authenticated", "guest", "checking", "error"]) {
      fixture.auth = auth;
      fixture.actor = auth === "authenticated" ? 9101 : null;
      const tree = await renderTree(<Home />);
      expect(allText(tree)).toContain("End of these moments");
      expect(allText(tree)).not.toMatch(
        /example community|demo|all caught up/i,
      );
      expect(Boolean(button(tree, "Sign in to share your own moments"))).toBe(
        auth === "guest",
      );
      if (auth === "guest") {
        await press(button(tree, "Sign in to share your own moments"));
        expect(fixture.push).not.toHaveBeenCalled();
      }
    }
  });
  it("D4.6 filtered Your circles reset clears criteria, retains selection and reveals membership without a write", async () => {
    const tree = await renderTree(<Circles />);
    const yourTab = byType(
      tree,
      "Pressable",
      (n) => n.props.accessibilityRole === "tab",
    )[1];
    await press(yourTab);
    await type(byType(tree, "TextInput")[0], "missing");
    await press(pill(tree, "Outdoors"));
    expect(empty(tree).props.title).toBe("No circles match these filters");
    expect(empty(tree).props.action).toBe("Clear search and category");
    expect(byType(tree, "CircleCard")).toHaveLength(0);
    await act(async () => empty(tree).props.onAction());
    expect(fixture.criteria).toEqual({
      search: "",
      category: "All",
      joinedOnly: true,
    });
    expect(byType(tree, "CircleCard")).toHaveLength(1);
    expect(yourTab.props.accessibilityState.selected).toBe(true);
    expect(fixture.requireAuth).not.toHaveBeenCalled();
    expect(fixture.push).not.toHaveBeenCalled();
  });
  it("D4.6 reserves Explore circles for genuinely unfiltered membership emptiness", async () => {
    fixture.membershipsEmpty = true;
    const tree = await renderTree(<Circles />);
    await press(
      byType(tree, "Pressable", (n) => n.props.accessibilityRole === "tab")[1],
    );
    expect(empty(tree).props.action).toBe("Explore circles");
    await act(async () => empty(tree).props.onAction());
    expect(fixture.criteria.joinedOnly).toBe(false);
    expect(byType(tree, "CircleCard")).toHaveLength(1);
    expect(fixture.requireAuth).not.toHaveBeenCalled();
  });
  it("D4.4 a measured 10,000-character caption is four lines, fully reachable and reversible; short text has no toggle", async () => {
    const text = "0123456789".repeat(1000);
    const props = {
      post: { id: 9401, text, author: { name: "Alex One" }, comments: 0 },
      like: { isPending: false },
      save: { isPending: false },
      actionsAvailable: true,
      reactionCounts: {},
    };
    const tree = await renderTree(
      React.createElement(PostCardActionBar, props as never),
    );
    const layout = async (id: string, height: number) =>
      act(async () =>
        byProp(tree, "testID", id)[0].props.onLayout({
          nativeEvent: { layout: { height } },
        }),
      );
    await layout("d4-caption-preview-measure", 84);
    await layout("d4-caption-full-measure", 3000);
    expect(byProp(tree, "testID", "d4-caption")[0].props.numberOfLines).toBe(4);
    expect(button(tree, "Read more").props).toMatchObject({
      accessibilityLabel: "Read the full caption by Alex One",
      expanded: false,
    });
    await press(button(tree, "Read more"));
    expect(
      byProp(tree, "testID", "d4-caption")[0].props.numberOfLines,
    ).toBeUndefined();
    expect(byProp(tree, "testID", "d4-caption")[0].children.at(-1)).toBe(text);
    expect(button(tree, "Show less").props.expanded).toBe(true);
    await press(button(tree, "Show less"));
    expect(byProp(tree, "testID", "d4-caption")[0].props.numberOfLines).toBe(4);
    expect(
      byProp(tree, "testID", "d4-caption-measurement")[0].props,
    ).toMatchObject({
      "aria-hidden": true,
      accessibilityElementsHidden: true,
      importantForAccessibility: "no-hide-descendants",
      pointerEvents: "none",
      style: { height: 0, overflow: "hidden" },
    });
    expect(
      byProp(tree, "testID", "d4-caption-full-measure")[0].props.style
        .flexShrink,
    ).toBe(0);
    expect(
      byProp(tree, "testID", "d4-caption-preview-measure")[0].props.style
        .flexShrink,
    ).toBe(0);
    // Reflow can make a formerly-long caption fit; do not retain unnecessary toggles.
    await layout("d4-caption-full-measure", 84);
    expect(button(tree, "Read more")).toBeUndefined();
    await rerender(
      tree,
      React.createElement(PostCardActionBar, {
        ...props,
        post: { ...props.post, text: "Short" },
      } as never),
    );
    await layout("d4-caption-preview-measure", 21);
    await layout("d4-caption-full-measure", 21);
    expect(button(tree, "Read more")).toBeUndefined();
  });
  it("D4 introduced Spanish copy is real render-time copy, not English fallback", async () => {
    fixture.feedItems = [];
    const tree = await renderTree(<Home />);
    await act(async () => setLocale("es"));
    expect(empty(tree).props.action).toBe("Comparte tu primer momento");
    expect(d4Copy("captionMore", { name: "Alex" })).toBe(
      "Leer el texto completo de Alex",
    );
  });
});

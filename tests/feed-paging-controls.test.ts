import {
  Children,
  isValidElement,
  type ReactElement,
  type ReactNode,
} from "react";
import { beforeEach, describe, expect, it, vi, type Mock } from "vitest";
import {
  requestFeedRefresh,
  requestNextFeedPage,
  resolveFeedPagingControls,
} from "../lib/feed-ui-helpers";

// Screens call useLocale() to re-render on a language change; this harness calls
// them as plain functions, so read the active locale without a React dispatcher.
vi.mock("../lib/i18n/use-locale", async () => ({
  useLocale: (await import("../lib/i18n")).getLocale,
}));

type FeedFixture = {
  data: { pages: { items: { id: number }[] }[] } | undefined;
  isLoading: boolean;
  isError: boolean;
  isFetching: boolean;
  isFetchingNextPage: boolean;
  isFetchNextPageError: boolean;
  isRefetchError: boolean;
  hasNextPage: boolean;
  error: unknown;
  fetchNextPage: Mock<
    (options?: { cancelRefetch?: boolean }) => Promise<unknown>
  >;
  refetch: Mock<(options?: { cancelRefetch?: boolean }) => Promise<unknown>>;
};

const runtime = vi.hoisted(() => ({
  feed: undefined as unknown as FeedFixture,
}));

vi.mock("react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react")>();
  const useState = <T>(initialValue: T | (() => T)) => [
    typeof initialValue === "function"
      ? (initialValue as () => T)()
      : initialValue,
    vi.fn(),
  ];
  return { ...actual, default: { ...actual, useState }, useState };
});
vi.mock("react-native", () => ({
  Pressable: "Pressable",
  View: "View",
  useWindowDimensions: () => ({ width: 390 }),
}));
vi.mock("expo-router", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/components/app-shell", () => ({ AppShell: "AppShell" }));
vi.mock("@/components/post-card", () => ({ PostCard: "PostCard" }));
vi.mock("@/components/stories-rail", () => ({ StoriesRail: "StoriesRail" }));
vi.mock("@/components/graduation-banner", () => ({
  GraduationBanner: "GraduationBanner",
}));
vi.mock("@/components/onboarding-entry", () => ({
  OnboardingEntry: "OnboardingEntry",
}));
vi.mock("@/components/circles-ui", () => ({
  Button: "Button",
  C: { coral: "#ED604A", green: "#718569", secondary: "#4D5948" },
  Empty: "Empty",
  Heading: "Heading",
  Icon: "Icon",
  Loading: "Loading",
  Pill: "Pill",
  T: "T",
  s: { row: {}, between: {}, divider: {}, title: {} },
}));
vi.mock("@/hooks/circles-context", () => ({
  useCircles: () => ({
    user: { id: 42, name: "Ari" },
    authState: "authenticated",
    requireAuth: (action: () => void) => action(),
  }),
}));
vi.mock("../hooks/server/use-home-screen-data", () => ({
  useHomeScreenData: () => ({
    feed: runtime.feed,
    myProfile: { data: undefined, isError: false },
    lives: { data: [], isLoading: false, isError: false },
  }),
}));

vi.mock("@/components/status-message", () => ({
  StatusMessage: "StatusMessage",
}));

const { default: HomeScreen } = await import("../app/(tabs)/index");
const { CircleFeedTab } =
  await import("../components/circle-screen/circle-feed-tab");

type InspectableElement = ReactElement<Record<string, unknown>>;

function buttons(node: ReactNode): InspectableElement[] {
  const found: InspectableElement[] = [];
  const visit = (value: ReactNode) => {
    for (const child of Children.toArray(value)) {
      if (!isValidElement<Record<string, unknown>>(child)) continue;
      if (child.type === "Button" || child.type === "Empty") found.push(child);
      visit(child.props.children as ReactNode);
    }
  };
  visit(node);
  return found;
}

function feedFixture(overrides: Partial<FeedFixture> = {}): FeedFixture {
  return {
    data: { pages: [{ items: [{ id: 1 }, { id: 2 }] }] },
    isLoading: false,
    isError: false,
    isFetching: false,
    isFetchingNextPage: false,
    isFetchNextPageError: false,
    isRefetchError: false,
    hasNextPage: true,
    error: null,
    fetchNextPage: vi.fn(() => Promise.resolve<unknown>(undefined)),
    refetch: vi.fn(() => Promise.resolve<unknown>(undefined)),
    ...overrides,
  };
}

const content = {
  kind: "content" as const,
  showRetainedError: false,
  retryMode: null,
};

describe("feed paging controls", () => {
  it("offers exactly one continuation or end state for settled content", () => {
    expect(
      resolveFeedPagingControls({
        displayState: content,
        hasNextPage: true,
        isFetching: false,
        isFetchingNextPage: false,
      }),
    ).toStrictEqual({ showMore: true, showEnd: false, retryPending: false });
    expect(
      resolveFeedPagingControls({
        displayState: content,
        hasNextPage: false,
        isFetching: true,
        isFetchingNextPage: false,
      }),
    ).toStrictEqual({ showMore: false, showEnd: true, retryPending: false });
  });

  it("hides Show more and the end copy while a retained error offers its own retry", () => {
    for (const retryMode of ["next", "refresh"] as const) {
      const controls = resolveFeedPagingControls({
        displayState: { kind: "content", showRetainedError: true, retryMode },
        hasNextPage: true,
        isFetching: false,
        isFetchingNextPage: false,
      });
      expect(controls.showMore).toBe(false);
      expect(controls.showEnd).toBe(false);
    }
  });

  it("reports pending only for the request the visible retry started", () => {
    const next = { kind: "content", showRetainedError: true } as const;
    expect(
      resolveFeedPagingControls({
        displayState: { ...next, retryMode: "next" },
        hasNextPage: true,
        isFetching: true,
        isFetchingNextPage: true,
      }).retryPending,
    ).toBe(true);
    expect(
      resolveFeedPagingControls({
        displayState: { ...next, retryMode: "refresh" },
        hasNextPage: true,
        isFetching: true,
        isFetchingNextPage: true,
      }).retryPending,
    ).toBe(false);
    expect(
      resolveFeedPagingControls({
        displayState: { ...next, retryMode: "refresh" },
        hasNextPage: true,
        isFetching: true,
        isFetchingNextPage: false,
      }).retryPending,
    ).toBe(true);
    expect(
      resolveFeedPagingControls({
        displayState: {
          kind: "error",
          showRetainedError: false,
          retryMode: "refresh",
        },
        hasNextPage: false,
        isFetching: true,
        isFetchingNextPage: false,
      }).retryPending,
    ).toBe(true);
  });

  it("never cancels an in-flight page and ignores repeated or exhausted requests", () => {
    const query = feedFixture();
    expect(requestNextFeedPage(query)).toBe(true);
    expect(query.fetchNextPage).toHaveBeenCalledWith({ cancelRefetch: false });
    expect(requestNextFeedPage({ ...query, isFetchingNextPage: true })).toBe(
      false,
    );
    expect(requestNextFeedPage({ ...query, hasNextPage: false })).toBe(false);
    expect(query.fetchNextPage).toHaveBeenCalledTimes(1);
  });

  it("joins an in-flight refresh and contains a rejected request", async () => {
    const query = feedFixture({
      refetch: vi.fn(() => Promise.reject<unknown>(new Error("offline"))),
      fetchNextPage: vi.fn(() => Promise.reject<unknown>(new Error("offline"))),
    });
    requestFeedRefresh(query);
    expect(query.refetch).toHaveBeenCalledWith({ cancelRefetch: false });
    requestNextFeedPage(query);
    await Promise.resolve();
  });
});

describe("Home feed paging controls", () => {
  beforeEach(() => {
    runtime.feed = feedFixture();
  });

  it("does not show Show more next to the continuation retry", () => {
    runtime.feed = feedFixture({ isFetchNextPageError: true });
    const titles = buttons(HomeScreen()).map((element) => element.props.title);
    expect(titles).toContain("Retry loading more moments");
    expect(titles).not.toContain("Show more moments");
  });

  it("marks the continuation retry pending and routes it through the single-flight request", () => {
    runtime.feed = feedFixture({
      isFetchNextPageError: true,
      isFetching: true,
      isFetchingNextPage: true,
    });
    const retry = buttons(HomeScreen()).find(
      (element) => element.props.title === "Retry loading more moments",
    );
    expect(retry?.props.loading).toBe(true);
    (retry?.props.onPress as () => void)();
    expect(runtime.feed.fetchNextPage).not.toHaveBeenCalled();
  });

  it("marks Refresh and Retry loading moments pending while their refetch is in flight", () => {
    runtime.feed = feedFixture({ isRefetchError: true, isFetching: true });
    const refresh = buttons(HomeScreen()).find(
      (element) => element.props.title === "Refresh moments",
    );
    expect(refresh?.props.loading).toBe(true);
    (refresh?.props.onPress as () => void)();
    expect(runtime.feed.refetch).toHaveBeenCalledWith({ cancelRefetch: false });

    runtime.feed = feedFixture({
      data: undefined,
      isError: true,
      isFetching: true,
      hasNextPage: false,
    });
    const reconnect = buttons(HomeScreen()).find(
      (element) => element.props.title === "Retry loading moments",
    );
    expect(reconnect?.props.loading).toBe(true);
    (reconnect?.props.onPress as () => void)();
    expect(runtime.feed.refetch).toHaveBeenCalledWith({ cancelRefetch: false });
  });

  it("requests the next page without cancelling an in-flight one", () => {
    const more = buttons(HomeScreen()).find(
      (element) => element.props.title === "Show more moments",
    );
    (more?.props.onPress as () => void)();
    expect(runtime.feed.fetchNextPage).toHaveBeenCalledWith({
      cancelRefetch: false,
    });
  });
});

describe("Circle feed paging controls", () => {
  function renderCircleFeed(feed: FeedFixture, kind: "content" | "error") {
    const displayState =
      kind === "error"
        ? {
            kind,
            showRetainedError: false,
            retryMode: "refresh" as const,
            isAuthorizationDenied: false,
          }
        : {
            kind,
            showRetainedError: true,
            retryMode: "next" as const,
            isAuthorizationDenied: false,
          };
    return CircleFeedTab({
      circleId: 7,
      feed,
      feedDisplayState: displayState,
      feedItems: [],
      group: { privacy: "public", joined: true },
      requireAuth: (action: () => void) => action(),
      router: { push: vi.fn() },
      tab: "Feed",
    } as unknown as Parameters<typeof CircleFeedTab>[0]);
  }

  function findByProp(node: ReactNode, key: string): InspectableElement[] {
    const found: InspectableElement[] = [];
    const visit = (value: ReactNode) => {
      for (const child of Children.toArray(value)) {
        if (!isValidElement<Record<string, unknown>>(child)) continue;
        if (key in child.props) found.push(child);
        visit(child.props.children as ReactNode);
      }
    };
    visit(node);
    return found;
  }

  it("marks the retained continuation retry pending and never cancels its page", () => {
    const feed = feedFixture({
      isFetchNextPageError: true,
      isFetching: true,
      isFetchingNextPage: true,
    });
    const tree = renderCircleFeed(feed, "content");
    const [recovery] = findByProp(tree, "onRetryNextPage");
    expect(recovery?.props.pending).toBe(true);
    (recovery?.props.onRetryNextPage as () => void)();
    expect(feed.fetchNextPage).not.toHaveBeenCalled();
    expect(
      buttons(tree).some(
        (element) => element.props.title === "Show more moments",
      ),
    ).toBe(false);
  });

  it("marks Try again pending and joins the in-flight refetch", () => {
    const feed = feedFixture({ data: undefined, isFetching: true });
    const [empty] = buttons(renderCircleFeed(feed, "error")).filter(
      (element) => element.props.action === "Try again",
    );
    expect(empty?.props.actionLoading).toBe(true);
    (empty?.props.onAction as () => void)();
    expect(feed.refetch).toHaveBeenCalledWith({ cancelRefetch: false });
  });
});

import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { StoriesAuthorPage } from "../shared/stories";

vi.mock("../components/report-controls", () => ({ ReportReasons: () => null }));

const runtime = vi.hoisted(() => ({
  viewerId: 7 as number | null,
  admitted: true,
  generation: 1,
  focused: true,
  page: null as StoriesAuthorPage | null,
  authorError: false,
  authorFetching: false,
  fetched: true,
  ready: true,
  watch: vi.fn(),
  remove: vi.fn(),
  authorInput: null as unknown,
  railInput: null as unknown,
  authorOptions: null as unknown,
  source: null as unknown,
  videoProps: null as unknown,
  videoSetup: null as unknown,
}));
vi.mock("react", async (original) => {
  const actual = await original<typeof import("react")>();
  return {
    ...actual,
    useSyncExternalStore: (_subscribe: unknown, snapshot: () => unknown) =>
      snapshot(),
  };
});
vi.mock("react-native", async () => {
  const { createElement } = await import("react");
  const view = ({
    children,
    testID,
    accessibilityRole,
    accessibilityLabel,
  }: {
    children?: ReactNode;
    testID?: string;
    accessibilityRole?: string;
    accessibilityLabel?: string;
  }) =>
    createElement(
      "div",
      {
        "data-testid": testID,
        role: accessibilityRole,
        "aria-label": accessibilityLabel,
      },
      children,
    );
  return {
    View: view,
    ScrollView: view,
    Text: ({ children }: { children?: ReactNode }) =>
      createElement("span", null, children),
    ActivityIndicator: () => createElement("span", null, "Loading"),
    Pressable: ({
      children,
      accessibilityLabel,
      disabled,
    }: {
      children?: ReactNode;
      accessibilityLabel?: string;
      disabled?: boolean;
    }) =>
      createElement(
        "button",
        { "aria-label": accessibilityLabel, disabled },
        children,
      ),
    StyleSheet: { create: <T,>(styles: T) => styles },
    Platform: { OS: "web" },
    Alert: { alert: vi.fn() },
    AppState: {
      currentState: "active",
      addEventListener: vi.fn(() => ({ remove: vi.fn() })),
    },
  };
});
vi.mock("expo-router", () => ({
  useRouter: () => ({ replace: vi.fn(), back: vi.fn(), canGoBack: () => true }),
  useNavigation: () => ({
    isFocused: () => runtime.focused,
    addListener: () => vi.fn(),
  }),
}));
vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 20, bottom: 24 }),
}));
vi.mock("@/hooks/circles-context-core", () => ({
  useCircles: () => ({
    user: runtime.viewerId ? { id: runtime.viewerId } : null,
    authLoading: false,
    showLogin: vi.fn(),
  }),
}));
vi.mock("@/lib/credential-admission", () => ({
  credentialAdmission: {
    getSnapshot: () => ({
      admitted: runtime.admitted,
      generation: runtime.generation,
    }),
    subscribe: () => vi.fn(),
    isGenerationAdmitted: (generation: number) =>
      runtime.admitted && generation === runtime.generation,
  },
}));
vi.mock("@/lib/circles-theme", () => ({ C: { ink: "#242825" } }));
vi.mock("@/components/user-avatar", async () => {
  const { createElement } = await import("react");
  return {
    UserAvatar: ({ userId }: { userId: number }) =>
      createElement("span", { "data-live-avatar-user": userId }, "Avatar"),
  };
});
vi.mock("@/components/media-image", async () => {
  const { createElement } = await import("react");
  return {
    Image: ({ accessibilityLabel }: { accessibilityLabel: string }) =>
      createElement("span", { "data-story-photo": true }, accessibilityLabel),
    useMediaSource: (uri: string) => ({
      uri,
      headers: { Authorization: "Bearer test-only" },
    }),
  };
});
vi.mock("expo", () => ({
  useEvent: (_player: unknown, event: string) =>
    event === "statusChange"
      ? { status: "readyToPlay" }
      : event === "playingChange"
        ? { isPlaying: false }
        : { duration: 2 },
  useEventListener: vi.fn(),
}));
vi.mock("expo-video", async () => {
  const { createElement } = await import("react");
  return {
    useVideoPlayer: (
      source: unknown,
      setup: (player: Record<string, unknown>) => void,
    ) => {
      runtime.source = source;
      const player: Record<string, unknown> = {
        status: "readyToPlay",
        playing: false,
        duration: 2,
        pause: vi.fn(),
        play: vi.fn(),
      };
      setup(player);
      runtime.videoSetup = player;
      return player;
    },
    VideoView: (props: Record<string, unknown>) => {
      runtime.videoProps = props;
      return createElement("span", { "data-story-video": true }, "Video");
    },
  };
});
vi.mock("@/lib/trpc", () => ({
  trpc: {
    useUtils: () => ({
      safety: { report: { useMutation: () => ({ mutateAsync: vi.fn() }) } },
      stories: {
        author: { setData: vi.fn(), invalidate: vi.fn() },
        rail: { invalidate: vi.fn() },
      },
    }),
    safety: { report: { useMutation: () => ({ mutateAsync: vi.fn() }) } },
    stories: {
      status: {
        useQuery: () => ({
          isFetchedAfterMount: true,
          isError: false,
          isFetching: false,
          data: { ready: runtime.ready },
          refetch: vi.fn(),
        }),
      },
      author: {
        useQuery: (input: unknown, options: unknown) => {
          runtime.authorInput = input;
          runtime.authorOptions = options;
          return {
            data: runtime.page,
            isFetchedAfterMount: runtime.fetched,
            isError: runtime.authorError,
            isFetching: runtime.authorFetching,
            refetch: vi.fn(),
          };
        },
      },
      rail: {
        useInfiniteQuery: (input: unknown) => {
          runtime.railInput = input;
          return {
            data: {
              pages: [
                {
                  viewerId: runtime.viewerId,
                  ready: true,
                  groups: [
                    { author: { id: runtime.page?.author.id ?? 8 }, count: 1 },
                  ],
                  nextCursor: null,
                },
              ],
            },
            isError: false,
            isFetchedAfterMount: true,
            hasNextPage: false,
            refetch: vi.fn(),
          };
        },
      },
      watch: { useMutation: () => ({ mutateAsync: runtime.watch }) },
      delete: { useMutation: () => ({ mutateAsync: runtime.remove }) },
    },
  },
}));

const { StoriesViewer, StoryVideoMedia } =
  await import("../components/stories-viewer");
function render(authorId = 8, requestedStoryId?: number) {
  return renderToStaticMarkup(
    createElement(StoriesViewer, { authorId, requestedStoryId }),
  );
}

describe("rendered account-scoped stories viewer", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    Object.assign(runtime, {
      viewerId: 7,
      admitted: true,
      generation: 1,
      focused: true,
      ready: true,
      fetched: true,
      authorError: false,
      authorFetching: false,
      source: null,
      videoProps: null,
    });
    runtime.page = {
      viewerId: 7,
      serverTime: "2026-11-13T10:00:00.000Z",
      author: { id: 8, name: "Test author", handle: "test", avatar: null },
      items: [
        {
          id: 1,
          authorId: 8,
          circleId: null,
          text: "Already watched test text",
          media: null,
          mediaType: "text",
          createdAt: "2026-11-13T09:00:00.000Z",
          expiresAt: "2026-11-14T09:00:00.000Z",
          watched: true,
        },
        {
          id: 2,
          authorId: 8,
          circleId: null,
          text: "First unwatched test text",
          media: null,
          mediaType: "text",
          createdAt: "2026-11-13T09:01:00.000Z",
          expiresAt: "2026-11-14T09:01:00.000Z",
          watched: false,
        },
      ],
    };
  });
  it("shows first unwatched text with live avatar, segments and accessible controls without marking mounted/prefetched content", () => {
    const html = render(8, 1);
    expect(html).toContain("First unwatched test text");
    expect(html).not.toContain("Already watched test text");
    expect(html).toContain('data-live-avatar-user="8"');
    expect(html).toContain('role="progressbar"');
    for (const label of [
      "Close stories",
      "Previous story",
      "Next story",
      "Previous author",
      "Next author",
      "Pause story",
    ])
      expect(html).toContain(`aria-label="${label}"`);
    expect(html).not.toContain("Delete your story");
    expect(runtime.watch).not.toHaveBeenCalled();
    expect(runtime.remove).not.toHaveBeenCalled();
    expect(runtime.authorInput).toEqual({ viewerScope: 7, authorId: 8 });
    expect(runtime.railInput).toEqual({ viewerScope: 7, limit: 30 });
    expect(runtime.authorOptions).toMatchObject({
      refetchOnMount: "always",
      retry: false,
      staleTime: 0,
    });
  });
  it("allows own published-story deep links and own-only delete", () => {
    runtime.viewerId = 8;
    runtime.page = { ...runtime.page!, viewerId: 8 };
    const html = render(8, 1);
    expect(html).toContain("Already watched test text");
    expect(html).toContain('aria-label="Delete your story"');
  });
  it.each(["account", "author", "error", "stale", "refresh"])(
    "hides protected content on %s mismatch or unconfirmed read",
    (mode) => {
      if (mode === "account") runtime.viewerId = 9;
      if (mode === "author")
        runtime.page = {
          ...runtime.page!,
          author: { ...runtime.page!.author, id: 9 },
        };
      if (mode === "error") runtime.authorError = true;
      if (mode === "stale") runtime.fetched = false;
      if (mode === "refresh") runtime.authorFetching = true;
      const html = render();
      expect(html).not.toContain("First unwatched test text");
      expect(html).not.toContain("data-live-avatar-user");
      expect(runtime.watch).not.toHaveBeenCalled();
    },
  );
  it("hides media immediately for logout barrier, guest and blurred route", () => {
    runtime.admitted = false;
    expect(render()).toContain("Sign in");
    runtime.admitted = true;
    runtime.viewerId = null;
    expect(render()).toContain("Sign in");
    runtime.viewerId = 7;
    runtime.focused = false;
    expect(render()).toContain("Stories paused");
    expect(runtime.watch).not.toHaveBeenCalled();
  });
  it("does not render expired media or unavailable infrastructure as a demo", () => {
    runtime.page!.items = runtime.page!.items.map((story) => ({
      ...story,
      expiresAt: runtime.page!.serverTime,
    }));
    expect(render()).toContain("expired or are no longer available");
    runtime.ready = false;
    expect(render()).toContain("Stories are not available yet");
    expect(runtime.watch).not.toHaveBeenCalled();
  });
  it("renders only the selected photo and caption, never the next video", () => {
    runtime.page!.items[1] = {
      ...runtime.page!.items[1],
      text: "Photo test caption",
      mediaType: "photo",
      media: "/api/media/test-only-photo",
    };
    runtime.page!.items.push({
      ...runtime.page!.items[1],
      id: 3,
      mediaType: "video",
      media: "/api/media/test-only-next-video",
    });
    const html = render();
    expect(html).toContain("data-story-photo");
    expect(html).toContain("Photo test caption");
    expect(html).not.toContain("data-story-video");
    expect(runtime.source).toBeNull();
    expect(runtime.watch).not.toHaveBeenCalled();
  });
  it("uses authorized video headers, no caching/background/PiP/fullscreen, and first-frame readiness", () => {
    const readiness = vi.fn();
    const html = renderToStaticMarkup(
      createElement(StoryVideoMedia, {
        uri: "/api/media/test-only-video",
        paused: true,
        onReadiness: readiness,
        label: "Test video",
      }),
    );
    expect(html).toContain("data-story-video");
    expect(runtime.source).toEqual({
      uri: "/api/media/test-only-video",
      headers: { Authorization: "Bearer test-only" },
      useCaching: false,
    });
    expect(runtime.videoSetup).toMatchObject({
      loop: false,
      staysActiveInBackground: false,
    });
    expect(runtime.videoProps).toMatchObject({
      nativeControls: false,
      allowsPictureInPicture: false,
      startsPictureInPictureAutomatically: false,
      fullscreenOptions: { enable: false },
      playsInline: true,
    });
    expect(
      (runtime.videoProps as { onFirstFrameRender?: unknown })
        .onFirstFrameRender,
    ).toBeTypeOf("function");
    expect(readiness).not.toHaveBeenCalled();
  });
});

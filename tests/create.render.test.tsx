import { beforeEach, describe, expect, it, vi } from "vitest";
import { createElement, useEffect as reactUseEffect } from "react";
import {
  allText,
  byProp,
  byType,
  flush,
  press,
  renderTree,
  snapshotTree,
  type as typeText,
} from "./helpers/render-tree";

// Behaviour characterisation of the Create screen: real React hooks, mocked
// host components. These pin what the screen renders and does so the large
// CreateScreenForAccount function can be split without changing behaviour.
vi.mock("@/components/screen-metadata", () => ({
  ScreenMetadata: "ScreenMetadata",
}));
vi.mock("../components/screen-metadata", () => ({
  ScreenMetadata: "ScreenMetadata",
}));

const fixture = vi.hoisted(() => ({
  params: {
    mode: "post" as string | undefined,
    circleId: "12" as string | undefined,
    intro: undefined as string | undefined,
  },
  publicationReady: true,
  publicationFetched: true,
  circles: {
    data: undefined as
      { id: number; name: string; joined?: boolean }[] | undefined,
    isPending: false,
    isFetching: false,
    isError: false,
    refetch: vi.fn(async () => ({ isError: false, data: [] })),
  },
  foreground: true,
  router: { back: vi.fn(), replace: vi.fn() },
  story: vi.fn(async (_input: unknown) => ({
    viewerId: 71,
    storyId: 5,
    expiresAt: "2026-11-20T10:00:00.000Z",
  })),
  circle: vi.fn(async (_input: unknown) => ({ id: 33 })),
  live: vi.fn(async (_input: unknown) => ({ id: 44 })),
  createPost: vi.fn(async (input: { clientPublishId: string }) => ({
    receipt: {
      kind: "post",
      operationId: input.clientPublishId,
      status: "committed",
      entityId: 1,
    },
  })),
  reconcile: vi.fn(
    async (input: { kind: string; clientPublishId: string }) => ({
      kind: input.kind,
      operationId: input.clientPublishId,
      status: "absent",
      entityId: null,
    }),
  ),
  notify: vi.fn(),
  platformOS: "web" as "ios" | "web",
}));

vi.mock("react-native", () => ({
  AppState: {
    currentState: "active",
    addEventListener: () => ({ remove: () => undefined }),
  },
  KeyboardAvoidingView: "KeyboardAvoidingView",
  Modal: "Modal",
  Platform: {
    get OS() {
      return fixture.platformOS;
    },
  },
  Pressable: "Pressable",
  ScrollView: "ScrollView",
  View: "View",
}));
vi.mock("expo-constants", () => ({
  default: { executionEnvironment: "standalone" },
}));
vi.mock("expo-image-picker", () => ({
  launchImageLibraryAsync: vi.fn(),
}));
const uuidCounter = vi.hoisted(() => ({ n: 0 }));
vi.mock("../lib/credential-admission", () => ({
  credentialAdmission: {
    getSnapshot: () => ({ generation: 1, admitted: true, hydrated: true }),
    isGenerationAdmitted: () => true,
    subscribe: () => () => undefined,
  },
}));
vi.mock("../lib/write-operation-id", () => ({
  createSecureWriteOperationId: () =>
    `00000000-0000-4000-8000-${String(++uuidCounter.n).padStart(12, "0")}`,
}));
vi.mock("expo-crypto", () => ({
  randomUUID: () =>
    `00000000-0000-4000-8000-${String(++uuidCounter.n).padStart(12, "0")}`,
}));
vi.mock("@/components/video-recorder", () => ({
  VideoRecorder: "VideoRecorder",
}));
vi.mock("@/components/recorded-video-preview", () => ({
  RecordedVideoPreview: "RecordedVideoPreview",
}));
vi.mock("@/lib/recorded-video-files", () => ({
  deleteRecordedVideo: vi.fn(),
  recordedVideoBase64: vi.fn(),
}));
vi.mock("expo-router", () => ({
  usePreventRemove: () => () => undefined,
  useFocusEffect: (callback: () => void | (() => void)) => {
    reactUseEffect(callback, [callback]);
  },
  useNavigation: () => ({
    addListener: () => () => undefined,
    setOptions: () => undefined,
    dispatch: vi.fn(),
  }),
  useLocalSearchParams: () => fixture.params,
  useRouter: () => ({
    back: fixture.router.back,
    canGoBack: () => true,
    replace: fixture.router.replace,
  }),
}));
vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 7, right: 29, bottom: 11, left: 3 }),
}));
vi.mock("@/components/media-image", () => ({ Image: "Image" }));
vi.mock("@/components/status-message", () => ({
  StatusMessage: "StatusMessage",
}));
vi.mock("@/components/user-avatar", () => ({ UserAvatar: "UserAvatar" }));
vi.mock("@/lib/create-layout", async () => import("../lib/create-layout"));
vi.mock(
  "@/lib/post-publish-attempt",
  async () => import("../lib/post-publish-attempt"),
);
vi.mock(
  "@/lib/post-publish-error",
  async () => import("../lib/post-publish-error"),
);
vi.mock("@/components/circles-ui", () => ({
  Button: "Button",
  C: {
    action: "#A53728",
    bg: "#F9F8F5",
    border: "#D0D3C8",
    green: "#718569",
    ink: "#283126",
    muted: "#4D5948",
    paper: "#FFFFFF",
    sage: "#E9EEE5",
    secondary: "#4D5948",
  },
  Empty: "Empty",
  Icon: "Icon",
  IconButton: "IconButton",
  Input: "Input",
  photo: { coffee: "coffee", mountains: "mountains" },
  s: {
    between: {},
    card: {},
    eyebrow: {},
    row: {},
    title: {},
  },
  T: "T",
  Heading: "T",
  Wordmark: "Wordmark",
}));
vi.mock("@/hooks/circles-context", () => ({
  useCircles: () => ({
    authState: "authenticated",
    notify: fixture.notify,
    requireAuth: (action?: () => void) => {
      action?.();
      return true;
    },
    showLogin: vi.fn(),
    user: { id: 71, name: "Ari" },
  }),
}));
vi.mock("@/hooks/use-foreground-state", () => ({
  useForegroundState: () => fixture.foreground,
}));

vi.mock("@/lib/source-query-invalidation", () => ({
  invalidateCircleDirectories: vi.fn(),
  invalidatePostFeeds: vi.fn(),
}));

const utilsProxy = vi.hoisted(() => {
  const make = (): unknown =>
    new Proxy(() => undefined, {
      get: () => make(),
      apply: () => Promise.resolve(),
    });
  return make as () => never;
});
vi.mock("@/lib/trpc", () => ({
  trpc: {
    live: { create: { useMutation: () => ({ mutateAsync: fixture.live }) } },
    stories: {
      create: { useMutation: () => ({ mutateAsync: fixture.story }) },
      status: {
        useQuery: () => ({
          data: { ready: true },
          isFetchedAfterMount: true,
          isFetching: false,
          isError: false,
          refetch: async () => ({ isError: false, data: { ready: true } }),
        }),
      },
    },
    onboarding: {
      introductionTarget: {
        useQuery: () => ({
          data: undefined,
          isError: false,
          isFetchedAfterMount: false,
          isFetching: false,
        }),
      },
    },
    platform: {
      status: {
        useQuery: () => ({
          data: { integration: "inactive" },
          isError: false,
          refetch: async () => ({
            isError: false,
            data: { integration: "inactive" },
          }),
        }),
      },
    },
    social: {
      publicationStatus: {
        useQuery: () => ({
          data: { ready: fixture.publicationReady },
          isFetchedAfterMount: fixture.publicationFetched,
          isFetching: false,
          isError: false,
          refetch: async () => ({ isError: false, data: { ready: true } }),
        }),
      },
      circles: { useQuery: () => fixture.circles },
      createCircle: { useMutation: () => ({ mutateAsync: fixture.circle }) },
      publishOperation: {
        useMutation: () => ({ mutateAsync: fixture.createPost }),
      },
      profile: { useQuery: () => ({ data: { avatar: null, name: "Ari" } }) },
      upload: { useMutation: () => ({ mutateAsync: vi.fn() }) },
    },
    useUtils: () => ({
      social: utilsProxy(),
      stories: utilsProxy(),
      client: {
        social: {
          reconcileOperation: { mutate: fixture.reconcile },
          publishOperation: { mutate: fixture.createPost },
        },
      },
    }),
  },
}));

const { default: CreateScreen } = await import("../app/create");

beforeEach(() => {
  fixture.params.mode = "post";
  fixture.params.circleId = undefined;
  fixture.params.intro = undefined;
  fixture.foreground = true;
  fixture.platformOS = "web";
  fixture.publicationReady = true;
  fixture.publicationFetched = true;
  fixture.circles.data = undefined;
  fixture.circles.isPending = false;
  fixture.circles.isFetching = false;
  fixture.circles.isError = false;
  uuidCounter.n = 0;
  for (const mock of [
    fixture.createPost,
    fixture.story,
    fixture.circle,
    fixture.live,
    fixture.router.back,
    fixture.router.replace,
  ])
    mock.mockClear();
  fixture.notify.mockClear();
});

function momentInput(tree: Awaited<ReturnType<typeof open>>) {
  return byType(tree, "Input", (n) => n.props.label === "YOUR MOMENT")[0];
}

async function open() {
  return renderTree(createElement(CreateScreen));
}

describe("Create screen characterisation", () => {
  it("renders the moment composer", async () => {
    const tree = await open();
    expect(snapshotTree(tree)).toMatchSnapshot();
  });

  it("renders the moment composer for a retained circle recipient", async () => {
    fixture.params.circleId = "12";
    fixture.circles.data = [{ id: 12, name: "Night Hikers", joined: true }];
    const tree = await open();
    expect(allText(tree)).toContain("Selected circle: Night Hikers.");
    expect(snapshotTree(tree)).toMatchSnapshot();
  });

  it("renders the circle creator", async () => {
    fixture.params.mode = "circle";
    const tree = await open();
    expect(snapshotTree(tree)).toMatchSnapshot();
  });

  it("renders the live setup", async () => {
    fixture.params.mode = "live";
    const tree = await open();
    expect(byType(tree, "Input")).toHaveLength(1);
    expect(byType(tree, "Input")[0].props.label).toBe("LIVE SESSION TITLE");
    expect(allText(tree)).not.toContain("DESCRIPTION");
  });

  it("renders the story composer", async () => {
    fixture.params.mode = "story";
    const tree = await open();
    expect(snapshotTree(tree)).toMatchSnapshot();
  });

  it("renders the blocked state when durable publishing is unavailable", async () => {
    fixture.publicationReady = false;
    const tree = await open();
    expect(snapshotTree(tree)).toMatchSnapshot();
  });

  it("switches composer mode from the segment buttons", async () => {
    const tree = await open();
    const circle = byProp(tree, "accessibilityLabel", "Circle")[0];
    await press(circle);
    expect(snapshotTree(tree)).toMatchSnapshot();
  });

  it("typing a draft is reflected in the composer", async () => {
    const tree = await open();
    const input = momentInput(tree);
    await typeText(input, "Hello circle");
    expect(momentInput(tree).props.value).toBe("Hello circle");
    expect(snapshotTree(tree)).toMatchSnapshot();
  });

  it("publishing an empty moment surfaces validation instead of calling the server", async () => {
    const tree = await open();
    const publish = byType(
      tree,
      "Button",
      (n) => n.props.title === "Publish your moment",
    )[0];
    await press(publish);
    await flush();
    expect(fixture.createPost).not.toHaveBeenCalled();
    expect(snapshotTree(tree)).toMatchSnapshot();
  });

  it("publishes a text moment through the retry-safe receipt path", async () => {
    const tree = await open();
    await typeText(momentInput(tree), "Hello circle");
    const publish = byType(
      tree,
      "Button",
      (n) => n.props.title === "Publish your moment",
    )[0];
    await press(publish);
    await flush();
    await flush();
    expect(fixture.createPost.mock.calls.map((c) => c[0])).toMatchSnapshot();
    expect(fixture.notify.mock.calls).toMatchSnapshot();
    expect(snapshotTree(tree)).toMatchSnapshot();
    expect(
      byProp(tree, "testID", "create-publication-readiness"),
    ).toBeDefined();
  });

  async function publishWith(title: string) {
    const tree = await open();
    return {
      tree,
      run: async () => {
        await press(byType(tree, "Button", (n) => n.props.title === title)[0]);
        await flush();
        await flush();
      },
    };
  }

  it("closes the composer after a successful moment publication", async () => {
    const { tree, run } = await publishWith("Publish your moment");
    await typeText(momentInput(tree), "Hello circle");
    await run();
    expect(fixture.router.back).toHaveBeenCalledTimes(1);
  });

  it("keeps the draft locked and offers Retry when a publication is unconfirmed", async () => {
    fixture.createPost.mockRejectedValueOnce(new Error("socket hang up"));
    const { tree, run } = await publishWith("Publish your moment");
    await typeText(momentInput(tree), "Hello circle");
    await run();
    expect(fixture.router.back).not.toHaveBeenCalled();
    expect(
      byType(tree, "Button", (n) => n.props.title === "Retry publication"),
    ).toHaveLength(2);
    expect(snapshotTree(tree)).toMatchSnapshot();
    fixture.createPost.mockClear();
    await press(
      byType(tree, "Button", (n) => n.props.title === "Retry publication")[0],
    );
    await flush();
    await flush();
    expect(fixture.createPost.mock.calls.map((c) => c[0])).toMatchSnapshot();
  });

  it("publishes a story and opens it", async () => {
    fixture.params.mode = "story";
    const { tree, run } = await publishWith("Publish your story");
    await typeText(
      byType(tree, "Input", (n) => n.props.label === "YOUR STORY")[0],
      "A story",
    );
    await run();
    expect(fixture.story.mock.calls.map((c) => c[0])).toMatchSnapshot();
    expect(fixture.router.replace).toHaveBeenCalledWith(
      "/stories/71?storyId=5",
    );
    expect(fixture.router.replace.mock.calls).toMatchSnapshot();
  });

  it("creates a circle from a name and description", async () => {
    fixture.params.mode = "circle";
    const { tree, run } = await publishWith("Create your circle");
    const inputs = byType(tree, "Input");
    for (const input of inputs) {
      await typeText(
        input,
        input.props.multiline ? "About us" : "Night Hikers",
      );
    }
    await run();
    expect(fixture.circle.mock.calls.map((c) => c[0])).toMatchSnapshot();
    expect(fixture.router.replace.mock.calls).toMatchSnapshot();
  });

  it("starts a live session from a title", async () => {
    fixture.params.mode = "live";
    const { tree, run } = await publishWith("Start live session");
    for (const input of byType(tree, "Input")) {
      await typeText(input, input.props.multiline ? "Chat" : "Sunset walk");
    }
    await run();
    expect(fixture.live.mock.calls.map((c) => c[0])).toMatchSnapshot();
    expect(fixture.router.replace.mock.calls).toMatchSnapshot();
  });
});

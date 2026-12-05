import { beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react-test-renderer";
import { createElement, useEffect as reactUseEffect } from "react";
import {
  allText,
  byProp,
  byType,
  flush,
  press,
  renderTree,
  rerender,
  type as typeText,
} from "./helpers/render-tree";

// Actual composer hooks with synthetic host/transport/file ownership doubles.
// Not physical device, browser unload dialog, storage or provider proof.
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
  actor: 71,
  idUnavailable: false,
  navigation: {
    addListener: vi.fn(
      (
        _event: string,
        _callback: (event: {
          preventDefault: () => void;
          data: { action: unknown };
        }) => void,
      ) =>
        () =>
          undefined,
    ),
    setOptions: vi.fn(),
    dispatch: vi.fn(),
  },
  picker: vi.fn(),
  deleteFile: vi.fn(async (_uri: string) => undefined),
  upload: vi.fn(async () => ({ url: "https://synthetic.invalid/media" })),
  publicationReady: true,
  publicationFetched: true,
  circles: {
    data: undefined as
      { id: number; name: string; joined?: boolean }[] | undefined,
    isFetchedAfterMount: true,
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
  launchImageLibraryAsync: fixture.picker,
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
  createSecureWriteOperationId: () => {
    if (fixture.idUnavailable)
      throw new Error("Secure operation ID unavailable");
    return `00000000-0000-4000-8000-${String(++uuidCounter.n).padStart(12, "0")}`;
  },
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
  deleteRecordedVideo: fixture.deleteFile,
  recordedVideoBase64: vi.fn(async () => "video-base64"),
}));
vi.mock("expo-router", () => ({
  useFocusEffect: (callback: () => void | (() => void)) => {
    reactUseEffect(callback, [callback]);
  },
  usePreventRemove: (
    prevent: boolean,
    callback: (options: {
      data: { action: unknown };
      repeat: () => void;
    }) => void,
  ) => {
    reactUseEffect(
      () =>
        fixture.navigation.addListener("removePrevented", (event) => {
          if (prevent) {
            event.preventDefault();
            callback({
              data: event.data,
              repeat: () => fixture.navigation.dispatch(event.data.action),
            });
          }
        }),
      [prevent, callback],
    );
    return () => undefined;
  },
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
    user: { id: fixture.actor, name: "Ari" },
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
      upload: { useMutation: () => ({ mutateAsync: fixture.upload }) },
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
  vi.clearAllMocks();
  fixture.actor = 71;
  fixture.idUnavailable = false;
  fixture.picker.mockResolvedValue({ canceled: true });
  fixture.upload.mockResolvedValue({ url: "https://synthetic.invalid/media" });
  fixture.params.mode = "post";
  fixture.params.circleId = undefined;
  fixture.params.intro = undefined;
  fixture.foreground = true;
  fixture.platformOS = "web";
  fixture.publicationReady = true;
  fixture.publicationFetched = true;
  fixture.circles.data = [{ id: 12, name: "Night Hikers", joined: true }];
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

vi.mock("@/lib/media", () => ({
  assetBase64: async () => "photo-base64",
  supportedMime: (asset: { mimeType: string }) => asset.mimeType,
}));
vi.mock("@/lib/video-compression", () => ({
  compressedVideoBase64: async () => null,
}));
vi.mock("@/lib/video-poster", () => ({
  createVideoPosterBase64: async () => null,
}));
vi.mock("../hooks/text-outbox-context", () => ({ useTextOutbox: () => null }));
vi.mock("../components/text-outbox-controls", () => ({
  QueueTextButton: () => null,
}));
vi.mock("../hooks/use-write-actor", () => ({
  useWriteActor: () => ({ capture: () => null, isCurrent: () => false }),
}));
const { setLocale } = await import("../lib/i18n");
const photo = {
  uri: "file://imported-photo",
  type: "image",
  mimeType: "image/jpeg",
  fileSize: 1024,
  width: 400,
  height: 300,
};
const video = {
  ...photo,
  uri: "file://imported-video",
  type: "video",
  mimeType: "video/mp4",
};
const recording = {
  localUri: "file://owned-A.mp4",
  mimeType: "video/mp4" as const,
  fileSize: 1024,
  durationMs: 10000,
  width: 1280,
  height: 720,
  maxDurationSeconds: 30 as const,
};
const open = () => renderTree(createElement(CreateScreen));
const close = (tree: Awaited<ReturnType<typeof open>>) =>
  act(() => tree.unmount());
const button = (tree: Awaited<ReturnType<typeof open>>, title: string) =>
  byProp(tree, "title", title)[0]!;
const label = (tree: Awaited<ReturnType<typeof open>>, text: string) =>
  byProp(tree, "accessibilityLabel", text)[0]!;
const input = (tree: Awaited<ReturnType<typeof open>>) =>
  byType(tree, "Input")[0]!;
const dismiss = (tree: Awaited<ReturnType<typeof open>>) =>
  press(byProp(tree, "label", "Close composer")[0]!);
async function pick(tree: Awaited<ReturnType<typeof open>>, asset = photo) {
  fixture.picker.mockResolvedValueOnce({ canceled: false, assets: [asset] });
  await press(label(tree, "Add a photo or video"));
}
async function record(tree: Awaited<ReturnType<typeof open>>) {
  await press(button(tree, "Record video"));
  const recorder = byType(tree, "VideoRecorder")[0]!;
  await act(() => recorder.props.onUse(recording));
}
const beforeRemove = () => fixture.navigation.addListener.mock.calls.at(-1)![1];
beforeEach(() => setLocale("en"));

describe("D2 draft preservation (real mounted hooks, synthetic files/hosts)", () => {
  it.each([photo, video])(
    "preserves imported $type and text across Everyone → circle → Everyone",
    async (asset) => {
      const tree = await open();
      await typeText(input(tree), "Retain every field");
      await pick(tree, asset);
      await press(label(tree, "Night Hikers"));
      await press(label(tree, "Everyone"));
      expect(input(tree).props.value).toBe("Retain every field");
      const preview =
        asset.type === "video"
          ? byType(tree, "RecordedVideoPreview")[0]!.props.uri
          : byType(tree, "Image")[0]!.props.source.uri;
      expect(preview).toBe(asset.uri);
      expect(fixture.deleteFile).not.toHaveBeenCalled();
      await close(tree);
      expect(fixture.deleteFile).not.toHaveBeenCalled();
    },
  );
  it("preserves owned recording through audience, compatible mode, and locale round trips", async () => {
    fixture.platformOS = "ios";
    const tree = await open();
    await record(tree);
    await press(label(tree, "Night Hikers"));
    await press(label(tree, "Everyone"));
    await press(label(tree, "Story"));
    expect(byType(tree, "RecordedVideoPreview")[0]!.props.uri).toBe(
      recording.localUri,
    );
    await press(label(tree, "Moment"));
    await act(() => setLocale("es"));
    expect(byType(tree, "RecordedVideoPreview")[0]!.props.uri).toBe(
      recording.localUri,
    );
    expect(fixture.deleteFile).not.toHaveBeenCalled();
    await press(byProp(tree, "label", "Cerrar editor")[0]!);
    expect(allText(tree)).toContain("¿Descartar este borrador?");
    await press(button(tree, "Seguir editando"));
    await close(tree);
    expect(fixture.deleteFile).toHaveBeenCalledExactlyOnceWith(
      recording.localUri,
    );
  });
  it("Close Keep editing and modal back preserve every circle field and photo", async () => {
    fixture.params.mode = "circle";
    const tree = await open();
    await typeText(input(tree), "Circle title");
    await typeText(byType(tree, "Input")[1]!, "Circle description");
    await press(label(tree, "Outdoors"));
    await press(label(tree, "Private · approval needed"));
    fixture.picker.mockResolvedValueOnce({ canceled: false, assets: [photo] });
    await press(label(tree, "Add a cover photo"));
    await dismiss(tree);
    expect(fixture.router.back).not.toHaveBeenCalled();
    await press(button(tree, "Keep editing"));
    await dismiss(tree);
    await act(() =>
      byType(tree, "Modal")
        .find((n) => n.props.transparent)!
        .props.onRequestClose(),
    );
    expect(byType(tree, "Input").map((n) => n.props.value)).toEqual([
      "Circle title",
      "Circle description",
    ]);
    expect(label(tree, "Outdoors").props.accessibilityState.selected).toBe(
      true,
    );
    expect(
      label(tree, "Private · approval needed").props.accessibilityState
        .selected,
    ).toBe(true);
    expect(byType(tree, "Image")[0]!.props.source.uri).toBe(photo.uri);
    expect(fixture.deleteFile).not.toHaveBeenCalled();
    await close(tree);
  });
  it("pristine Close is immediate; dirty audience alone requires a decision", async () => {
    const tree = await open();
    await dismiss(tree);
    expect(fixture.router.back).toHaveBeenCalledTimes(1);
    fixture.router.back.mockClear();
    await press(label(tree, "Night Hikers"));
    await dismiss(tree);
    expect(fixture.router.back).not.toHaveBeenCalled();
    await press(button(tree, "Keep editing"));
    expect(label(tree, "Night Hikers").props.accessibilityState.selected).toBe(
      true,
    );
    await close(tree);
  });
  it("explicit discard deletes only owned recording once and then navigates", async () => {
    fixture.platformOS = "ios";
    const tree = await open();
    await record(tree);
    await dismiss(tree);
    expect(fixture.deleteFile).not.toHaveBeenCalled();
    await press(button(tree, "Discard"));
    expect(fixture.router.back).toHaveBeenCalledTimes(1);
    expect(fixture.deleteFile).toHaveBeenCalledExactlyOnceWith(
      recording.localUri,
    );
    await close(tree);
    expect(fixture.deleteFile).toHaveBeenCalledTimes(1);
  });
  it("incompatible mode asks first; Keep editing preserves mode/media and explicit removal changes it", async () => {
    fixture.platformOS = "ios";
    const tree = await open();
    await record(tree);
    await press(label(tree, "Circle"));
    expect(byType(tree, "RecordedVideoPreview")[0]!.props.uri).toBe(
      recording.localUri,
    );
    expect(fixture.deleteFile).not.toHaveBeenCalled();
    await press(button(tree, "Keep editing"));
    expect(label(tree, "Moment").props.accessibilityState.selected).toBe(true);
    await press(label(tree, "Circle"));
    await press(button(tree, "Discard media and change mode"));
    expect(label(tree, "Circle").props.accessibilityState.selected).toBe(true);
    expect(byType(tree, "RecordedVideoPreview")).toHaveLength(0);
    expect(fixture.deleteFile).toHaveBeenCalledExactlyOnceWith(
      recording.localUri,
    );
    await close(tree);
  });
  it("navigation back is intercepted, Keep editing does not dispatch, Discard dispatches original action", async () => {
    const tree = await open();
    await typeText(input(tree), "Keep this");
    const event = {
      preventDefault: vi.fn(),
      data: { action: { type: "GO_BACK" } },
    };
    await act(() => beforeRemove()(event));
    expect(event.preventDefault).toHaveBeenCalledTimes(1);
    await press(button(tree, "Keep editing"));
    expect(fixture.navigation.dispatch).not.toHaveBeenCalled();
    await act(() => beforeRemove()(event));
    await press(button(tree, "Discard"));
    expect(fixture.navigation.dispatch).toHaveBeenCalledWith(event.data.action);
    await close(tree);
  });
  it("account replacement clears A draft and only A recording; late recorder result cannot replace B", async () => {
    fixture.platformOS = "ios";
    const tree = await open();
    await record(tree);
    await press(button(tree, "Record video"));
    const late = byType(tree, "VideoRecorder")[0]!.props.onUse;
    fixture.actor = 72;
    await rerender(tree, createElement(CreateScreen));
    await typeText(input(tree), "B draft");
    await act(() => late({ ...recording, localUri: "file://late-A.mp4" }));
    expect(input(tree).props.value).toBe("B draft");
    expect(byType(tree, "RecordedVideoPreview")).toHaveLength(0);
    expect(fixture.deleteFile.mock.calls.map((c) => c[0])).toEqual([
      recording.localUri,
      "file://late-A.mp4",
    ]);
    await close(tree);
  });
  it("late picker across audience change is fenced without deleting imported files", async () => {
    let resolve!: (value: unknown) => void;
    fixture.picker.mockImplementationOnce(
      () =>
        new Promise((r) => {
          resolve = r;
        }),
    );
    const tree = await open();
    await act(() => {
      void label(tree, "Add a photo or video").props.onPress();
    });
    await press(label(tree, "Night Hikers"));
    await act(() => resolve({ canceled: false, assets: [photo] }));
    expect(byType(tree, "Image")).toHaveLength(0);
    expect(fixture.deleteFile).not.toHaveBeenCalled();
    await close(tree);
  });
  it("pending and ambiguous publication block Close/back/discard and preserve owned file", async () => {
    fixture.platformOS = "ios";
    let reject!: (error: Error) => void;
    fixture.createPost.mockImplementationOnce(
      () =>
        new Promise((_resolve, r) => {
          reject = r;
        }),
    );
    const tree = await open();
    await record(tree);
    await typeText(input(tree), "Owned payload");
    await press(button(tree, "Publish your moment"));
    await flush();
    const event = {
      preventDefault: vi.fn(),
      data: { action: { type: "GO_BACK" } },
    };
    await dismiss(tree);
    await act(() => beforeRemove()(event));
    expect(byProp(tree, "title", "Discard")).toHaveLength(0);
    expect(fixture.router.back).not.toHaveBeenCalled();
    await act(() => reject(new Error("lost response")));
    await dismiss(tree);
    expect(fixture.deleteFile).not.toHaveBeenCalled();
    expect(byProp(tree, "title", "Discard")).toHaveLength(0);
    await close(tree);
    expect(fixture.deleteFile).not.toHaveBeenCalled();
  });
  it("confirmed publication deletes local recording once and does not open dirty confirmation", async () => {
    fixture.platformOS = "ios";
    const tree = await open();
    await record(tree);
    await typeText(input(tree), "Complete");
    await press(button(tree, "Publish your moment"));
    await flush();
    expect(fixture.deleteFile).toHaveBeenCalledExactlyOnceWith(
      recording.localUri,
    );
    const event = {
      preventDefault: vi.fn(),
      data: { action: { type: "GO_BACK" } },
    };
    await act(() => beforeRemove()(event));
    expect(event.preventDefault).not.toHaveBeenCalled();
    await close(tree);
  });
  it("audience round trip invalidates successful upload reuse rather than the selected photo", async () => {
    fixture.idUnavailable = true;
    const tree = await open();
    await pick(tree);
    await typeText(input(tree), "Retry");
    await press(button(tree, "Publish your moment"));
    await flush();
    expect(fixture.upload).toHaveBeenCalledTimes(1);
    expect(fixture.createPost).not.toHaveBeenCalled();
    fixture.idUnavailable = false;
    await press(label(tree, "Night Hikers"));
    await press(label(tree, "Everyone"));
    expect(byType(tree, "Image")[0]!.props.source.uri).toBe(photo.uri);
    await press(button(tree, "Publish your moment"));
    await flush();
    expect(fixture.upload).toHaveBeenCalledTimes(2);
    await close(tree);
  });
});

describe("D2 late preparation/recording ownership", () => {
  it("late upload from A cannot adopt B's media or clear B's draft", async () => {
    let resolve!: (value: { url: string }) => void;
    fixture.upload.mockImplementationOnce(
      () =>
        new Promise((r) => {
          resolve = r;
        }),
    );
    const tree = await open();
    await pick(tree);
    await typeText(input(tree), "A draft");
    await press(button(tree, "Publish your moment"));
    await flush();
    fixture.actor = 72;
    await rerender(tree, createElement(CreateScreen));
    await typeText(input(tree), "B draft");
    await act(async () => {
      resolve({ url: "https://synthetic.invalid/old-A" });
      await Promise.resolve();
    });
    expect(input(tree).props.value).toBe("B draft");
    expect(byType(tree, "Image")).toHaveLength(0);
    expect(fixture.createPost).not.toHaveBeenCalled();
    expect(fixture.deleteFile).not.toHaveBeenCalled();
    await close(tree);
  });
  it("audience change closes recording operation and rejects only its late unclaimed local file", async () => {
    fixture.platformOS = "ios";
    const tree = await open();
    await record(tree);
    await press(button(tree, "Record video"));
    const late = byType(tree, "VideoRecorder")[0]!.props.onUse;
    await press(label(tree, "Night Hikers"));
    await act(() => late({ ...recording, localUri: "file://late-recording" }));
    expect(byType(tree, "RecordedVideoPreview")[0]!.props.uri).toBe(
      recording.localUri,
    );
    expect(fixture.deleteFile).toHaveBeenCalledExactlyOnceWith(
      "file://late-recording",
    );
    await close(tree);
    expect(fixture.deleteFile.mock.calls.map((c) => c[0])).toEqual([
      "file://late-recording",
      recording.localUri,
    ]);
  });
});

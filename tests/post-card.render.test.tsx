import { beforeEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import {
  allText,
  byProp,
  byType,
  flush,
  press,
  renderTree,
  rerender,
  snapshotTree as rawSnapshotTree,
  type as typeText,
} from "./helpers/render-tree";

// Keep all existing action/comment/report/receipt snapshots. Caption clamping,
// expansion and inaccessible zero-height layout probes are tested explicitly in
// design-d4-feed-discover.render.test.tsx, not platform-specific snapshot geometry.
function snapshotTree(tree: Parameters<typeof rawSnapshotTree>[0]): string {
  const normalize = (value: unknown): unknown => {
    if (Array.isArray(value))
      return value.map(normalize).filter((item) => item !== undefined);
    if (!value || typeof value !== "object") return value;
    const node = value as {
      type?: string;
      props?: Record<string, unknown>;
      children?: unknown;
    };
    if (node.props?.testID === "d4-caption-measurement") return undefined;
    if (node.props?.testID === "d4-caption") {
      const props = { ...node.props };
      delete props.testID;
      delete props.numberOfLines;
      delete props.ellipsizeMode;
      return { ...node, props, children: normalize(node.children) };
    }
    return node.children === undefined
      ? node
      : { ...node, children: normalize(node.children) };
  };
  return JSON.stringify(normalize(JSON.parse(rawSnapshotTree(tree))), null, 1);
}

vi.mock("../components/safety-actions", () => ({
  confirmAction: vi.fn(async () => true),
}));
vi.mock("../lib/credential-admission", () => ({
  credentialAdmission: {
    getSnapshot: () => ({ admitted: true, hydrated: true, generation: 1 }),
    subscribe: () => () => undefined,
    isGenerationAdmitted: (g: number) => g === 1,
  },
}));

// Behaviour characterisation of PostCard: real hooks, mocked host components and data layer. They
// pin the rendered card, the like/save/comment/report/remove flows and the Modal states so the
// large PostCard function can be split into state hooks and view components unchanged.

const fixture = vi.hoisted(() => ({
  user: { id: 71, name: "Ari" } as { id: number; name: string } | null,
  comments: {
    items: [] as unknown[],
    isLoading: false,
    isError: false,
    hasNextPage: false,
    error: null as unknown,
  },
  mutate: {
    like: vi.fn(),
    save: vi.fn(),
    comment: vi.fn(async (_input: unknown) => ({ id: 1 })),
    report: vi.fn(),
    remove: vi.fn(),
    share: vi.fn(),
  },
  router: { push: vi.fn(), back: vi.fn(), replace: vi.fn() },
  notify: vi.fn(),
  requireAuth: (action?: () => void) => {
    action?.();
    return true;
  },
  refetchComments: vi.fn(),
}));

vi.mock("react-native", () => ({
  KeyboardAvoidingView: "KeyboardAvoidingView",
  Modal: "Modal",
  Platform: { OS: "web" },
  Pressable: "Pressable",
  ScrollView: "ScrollView",
  Share: { share: vi.fn() },
  TextInput: "TextInput",
  View: "View",
}));
vi.mock("expo-router", () => ({ useRouter: () => fixture.router }));
vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 7, right: 3, bottom: 11, left: 3 }),
}));
vi.mock("@/hooks/circles-context", () => ({
  useCircles: () => ({
    user: fixture.user,
    requireAuth: fixture.requireAuth,
    notify: fixture.notify,
  }),
}));
vi.mock("@/components/media-image", () => ({ Image: "Image" }));
vi.mock("@/components/status-message", () => ({
  StatusMessage: "StatusMessage",
}));
vi.mock("@/components/report-controls", () => ({
  ContentActions: "ContentActions",
  ReportReasons: "ReportReasons",
}));
vi.mock("@/components/user-avatar", () => ({ UserAvatar: "UserAvatar" }));

vi.mock("@/components/post-video", () => ({ PostVideo: "PostVideo" }));
vi.mock("@/lib/source-query-invalidation", () => ({
  invalidateModerationViews: vi.fn(),
  invalidatePostFeeds: vi.fn(),
}));

vi.mock("@/components/circles-ui", () => ({
  ago: () => "1h ago",
  Button: "Button",
  C: {
    action: "#A53728",
    bg: "#F9F8F5",
    border: "#E8E9E2",
    coral: "#C0392B",
    ink: "#283126",
    muted: "#4D5948",
    paper: "#FFFFFF",
    sage: "#E9EEE5",
    secondary: "#4D5948",
    soft: "#F1F3EC",
  },
  Empty: "Empty",
  Heading: "Heading",
  Icon: "Icon",
  IconButton: "IconButton",
  Loading: "Loading",
  s: { between: {}, card: {}, eyebrow: {}, row: {}, title: {} },
  T: "T",
}));

const utilsProxy = vi.hoisted(() => {
  const make = (): unknown =>
    new Proxy(() => undefined, {
      get: () => make(),
      apply: () => Promise.resolve(),
    });
  return make as () => never;
});
vi.mock("@/lib/trpc", () => {
  const mutation = (name: keyof typeof fixture.mutate) => ({
    useMutation: () => ({
      mutate: (
        input: Record<string, unknown>,
        options?: { onSuccess?: (r: unknown) => void; onSettled?: () => void },
      ) => {
        fixture.mutate[name](input);
        options?.onSuccess?.({
          liked: input.liked,
          kind: input.kind,
          saved: input.saved,
        });
        options?.onSettled?.();
      },
      mutateAsync: fixture.mutate[name],
      isPending: false,
    }),
  });
  return {
    trpc: {
      circleHome: {
        get: {
          useQuery: () => ({
            data: null,
            isFetchedAfterMount: true,
            isError: false,
            isFetching: false,
          }),
        },
      },
      social: {
        likePost: mutation("like"),
        savePost: mutation("save"),
        sharePost: mutation("share"),
        comment: mutation("comment"),
        report: mutation("report"),
        deletePost: mutation("remove"),
        commentsPage: {
          useInfiniteQuery: () => ({
            data: {
              pages: [{ items: fixture.comments.items, nextCursor: null }],
            },
            isLoading: fixture.comments.isLoading,
            isFetchedAfterMount: true,
            isFetching: false,
            isError: fixture.comments.isError,
            error: fixture.comments.error,
            hasNextPage: fixture.comments.hasNextPage,
            fetchNextPage: vi.fn(),
            refetch: fixture.refetchComments,
          }),
        },
      },
      useUtils: () =>
        new Proxy(utilsProxy(), {
          get: (target, key) =>
            key === "client"
              ? {
                  social: {
                    reconcileOperation: {
                      mutate: async (input: { clientCommentId: string }) => ({
                        kind: "comment",
                        operationId: input.clientCommentId,
                        status: "absent",
                        entityId: null,
                      }),
                    },
                    commentOperation: {
                      mutate: async (input: Record<string, unknown>) => {
                        await fixture.mutate.comment(input);
                        return {
                          receipt: {
                            kind: "comment",
                            operationId: input.clientCommentId,
                            status: "committed",
                            entityId: 1,
                          },
                        };
                      },
                    },
                  },
                }
              : Reflect.get(target, key),
        }),
    },
  };
});

const { PostCard } = await import("../components/post-card");

const post = (overrides: Record<string, unknown> = {}) => ({
  id: 5,
  author: { id: 72, name: "Bo Lane", handle: "bo", avatar: null },
  text: "Sunrise walk",
  media: null,
  mediaType: "text",
  circleName: "Night Hikers",
  circleId: 7,
  likes: 3,
  comments: 2,
  liked: false,
  saved: false,
  createdAt: "2026-11-19T08:00:00.000Z",
  ...overrides,
});

beforeEach(() => {
  fixture.user = { id: 71, name: "Ari" };
  fixture.comments.items = [];
  fixture.comments.isLoading = false;
  fixture.comments.isError = false;
  fixture.comments.hasNextPage = false;
  fixture.comments.error = null;
  for (const mock of [
    ...Object.values(fixture.mutate),
    fixture.router.push,
    fixture.notify,
    fixture.refetchComments,
  ])
    mock.mockClear();
});

const open = (props: Record<string, unknown> = {}, p = post()) =>
  renderTree(createElement(PostCard, { post: p, ...props } as never));
type Tree = Awaited<ReturnType<typeof open>>;
const labelled = (tree: Tree, label: string) =>
  byProp(tree, "accessibilityLabel", label)[0];
const iconButton = (tree: Tree, label: string) =>
  byType(tree, "IconButton", (n) => n.props.label === label)[0];
const button = (tree: Tree, title: string) =>
  byType(tree, "Button", (n) => n.props.title === title)[0];

describe("PostCard characterisation", () => {
  it("selects and replaces each reaction kind without stacking a second actor reaction", async () => {
    const tree = await open(
      {},
      post({
        liked: true,
        reactionKind: "love",
        reactionCounts: { like: 1, love: 1, celebrate: 1, support: 0 },
      }),
    );
    await press(iconButton(tree, "Choose reaction"));
    expect(button(tree, "Love · 1")).toBeDefined();
    await press(button(tree, "Celebrate · 1"));
    expect(fixture.mutate.like.mock.calls.at(-1)?.[0]).toEqual({
      postId: 5,
      liked: true,
      kind: "celebrate",
      viewerScope: 71,
    });
    expect(labelled(tree, "Unlike moment").props.accessibilityValue.text).toBe(
      "3 reactions, Celebrate selected",
    );
    await press(iconButton(tree, "Choose reaction"));
    expect(button(tree, "Love · 0")).toBeDefined();
    expect(button(tree, "Celebrate · 2")).toBeDefined();
    await press(button(tree, "Support · 0"));
    expect(fixture.mutate.like.mock.calls.at(-1)?.[0]).toEqual({
      postId: 5,
      liked: true,
      kind: "support",
      viewerScope: 71,
    });
    await press(iconButton(tree, "Choose reaction"));
    await press(button(tree, "Remove reaction"));
    expect(fixture.mutate.like.mock.calls.at(-1)?.[0]).toEqual({
      postId: 5,
      liked: false,
      kind: "support",
      viewerScope: 71,
    });
    expect(labelled(tree, "Like moment").props.accessibilityValue.text).toBe(
      "2 reactions",
    );
  });
  it("cancels reaction choice without mutation", async () => {
    const tree = await open();
    await press(iconButton(tree, "Choose reaction"));
    await press(button(tree, "Cancel"));
    expect(fixture.mutate.like).not.toHaveBeenCalled();
  });
  it("renders a text moment in a circle", async () => {
    const tree = await open();
    expect(allText(tree)).toContain("Sunrise walk");
    expect(snapshotTree(tree)).toMatchSnapshot();
  });

  it("renders photo and video moments", async () => {
    const photo = await open(
      {},
      post({ media: "https://example.test/p.jpg", mediaType: "photo" }),
    );
    expect(snapshotTree(photo)).toMatchSnapshot();
    const video = await open(
      {},
      post({ media: "https://example.test/v.mp4", mediaType: "video" }),
    );
    expect(snapshotTree(video)).toMatchSnapshot();
  });

  it("renders the embedded variant and the unavailable-actions variant", async () => {
    expect(snapshotTree(await open({ embedded: true }))).toMatchSnapshot();
    expect(
      snapshotTree(await open({ actionsAvailable: false })),
    ).toMatchSnapshot();
  });

  it("likes a moment optimistically and confirms with the server result", async () => {
    const tree = await open();
    await press(labelled(tree, "Like moment"));
    await flush();
    expect(fixture.mutate.like.mock.calls).toEqual([
      [{ postId: 5, liked: true, kind: "like", viewerScope: 71 }],
    ]);
    expect(labelled(tree, "Unlike moment")).toBeDefined();
    expect(snapshotTree(tree)).toMatchSnapshot();
  });

  it("saves a moment", async () => {
    const tree = await open();
    await press(iconButton(tree, "Save moment"));
    await flush();
    expect(fixture.mutate.save.mock.calls).toMatchSnapshot();
    expect(snapshotTree(tree)).toMatchSnapshot();
  });

  it("does nothing when actions are unavailable", async () => {
    const tree = await open({ actionsAvailable: false });
    await press(labelled(tree, "Like moment"));
    expect(fixture.mutate.like).not.toHaveBeenCalled();
  });

  it("opens the comment sheet and shows loading, empty, error and loaded states", async () => {
    fixture.comments.isLoading = true;
    const tree = await open();
    await press(labelled(tree, "Open 2 comments"));
    expect(snapshotTree(tree)).toMatchSnapshot();
    fixture.comments.isLoading = false;
    await rerender(tree, createElement(PostCard, { post: post() } as never));
    expect(snapshotTree(tree)).toMatchSnapshot();
    fixture.comments.isError = true;
    await rerender(tree, createElement(PostCard, { post: post() } as never));
    expect(snapshotTree(tree)).toMatchSnapshot();
    fixture.comments.isError = false;
    fixture.comments.hasNextPage = true;
    fixture.comments.items = [
      {
        id: 1,
        text: "Lovely",
        createdAt: "2026-11-19T09:00:00.000Z",
        author: { id: 73, name: "Cy", handle: "cy", avatar: null },
      },
    ];
    await rerender(tree, createElement(PostCard, { post: post() } as never));
    expect(snapshotTree(tree)).toMatchSnapshot();
  });

  it("submits a comment and clears the draft", async () => {
    const tree = await open();
    await press(labelled(tree, "Open 2 comments"));
    await typeText(labelled(tree, "Comment text"), "  Great  ");
    await press(iconButton(tree, "Send comment"));
    await flush();
    await flush();
    expect(fixture.mutate.comment.mock.calls).toEqual([
      [
        {
          postId: 5,
          text: "Great",
          clientCommentId: "operation-card-synthetic-001",
          viewerScope: 71,
        },
      ],
    ]);
    expect(fixture.refetchComments).toHaveBeenCalledTimes(1);
    expect(labelled(tree, "Comment text").props.value).toBe("");
  });

  it("ignores an empty comment", async () => {
    const tree = await open();
    await press(labelled(tree, "Open 2 comments"));
    await press(iconButton(tree, "Enter a comment to send"));
    await flush();
    expect(fixture.mutate.comment).not.toHaveBeenCalled();
  });

  it("offers Report on someone else's moment and sends a report", async () => {
    const tree = await open();
    await press(iconButton(tree, "Moment options"));
    expect(snapshotTree(tree)).toMatchSnapshot();
    await press(button(tree, "Report inappropriate content"));
    expect(fixture.mutate.report).not.toHaveBeenCalled();
    byType(tree, "ReportReasons")[0].props.onPick("Spam or scam");
    await flush();
    expect(fixture.mutate.report.mock.calls).toMatchSnapshot();
    expect(fixture.notify.mock.calls).toMatchSnapshot();
  });

  it("offers Remove on the author's own moment and deletes it", async () => {
    fixture.user = { id: 72, name: "Bo Lane" };
    const tree = await open();
    await press(iconButton(tree, "Moment options"));
    expect(button(tree, "Report inappropriate content")).toBeUndefined();
    await press(button(tree, "Remove my moment"));
    await flush();
    expect(fixture.mutate.remove.mock.calls).toEqual([
      [{ postId: 5, viewerScope: 72 }],
    ]);
  });

  it("opens the author's profile and the circle", async () => {
    const tree = await open();
    await press(labelled(tree, "Open Bo Lane's profile"));
    await press(labelled(tree, "Open Night Hikers circle"));
    expect(fixture.router.push.mock.calls).toMatchSnapshot();
  });
});

vi.mock("../lib/write-operation-id", () => ({
  createSecureWriteOperationId: () => "operation-card-synthetic-001",
}));

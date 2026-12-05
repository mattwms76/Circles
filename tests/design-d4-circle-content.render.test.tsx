import React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  allText,
  byProp,
  byType,
  press,
  renderTree,
  rerender,
} from "./helpers/render-tree";
import type { CircleHome } from "../shared/circle-home";
import type { Post } from "../shared/social";
import { CIRCLES_PALETTES } from "../lib/circles-palette";
import { setLocale } from "../lib/i18n";
import { d4Copy } from "../lib/design-d4-copy";
import {
  d4CircleAction,
  d4PromptMoments,
} from "../lib/design-d4-content-preview";

const fixture = vi.hoisted(() => ({
  actor: 9101 as number | null,
  circleId: 9202,
  promptError: false,
  feedError: false,
  fetched: true,
  fetching: false,
  more: false,
  posts: [] as Post[],
  responses: [] as { id: number; text: string; createdAt: string }[],
  promptQuery: vi.fn(),
  feedQuery: vi.fn(),
  retry: vi.fn(),
  next: vi.fn(),
  join: vi.fn(),
  push: vi.fn(),
  setPrompt: vi.fn(),
}));
vi.mock("react-native", () => ({
  View: "View",
  Pressable: "Pressable",
  TextInput: "TextInput",
  useWindowDimensions: () => ({ width: 390, fontScale: 1 }),
}));
vi.mock("expo-router", () => ({ useRouter: () => ({ push: fixture.push }) }));
vi.mock("../components/circles-ui", () => ({
  C: CIRCLES_PALETTES.light,
  T: "T",
  Heading: "Heading",
  Button: "Button",
  Empty: "Empty",
  Loading: "Loading",
  Icon: "Icon",
  s: { row: {}, between: {}, card: {}, divider: {}, eyebrow: {} },
}));
vi.mock("../components/post-card", () => ({ PostCard: "PostCard" }));
vi.mock("../components/status-message", () => ({
  StatusMessage: "StatusMessage",
}));
vi.mock("../components/media-image", () => ({ Image: "Image" }));
vi.mock("../hooks/circles-context", () => ({
  useCircles: () => ({
    user: fixture.actor ? { id: fixture.actor } : null,
    requireAuth: (action: () => void) => {
      if (fixture.actor) action();
    },
    notify: vi.fn(),
  }),
}));
vi.mock("../lib/source-query-invalidation", () => ({
  invalidateCircleDirectories: vi.fn(),
}));
vi.mock("../hooks/server/use-circle-home-editor-data", () => ({
  useCircleHomeEditorData: () => ({}),
}));
vi.mock("../lib/trpc", () => ({
  trpc: {
    useUtils: () => ({ circleHome: { prompt: { invalidate: vi.fn() } } }),
    circleHome: {
      prompt: {
        useQuery: (input: unknown, options: unknown) => {
          fixture.promptQuery(input, options);
          return {
            data: {
              circleId: fixture.circleId,
              body: "What are you building?",
              posts: fixture.responses,
            },
            isLoading: false,
            isError: fixture.promptError,
            isFetchedAfterMount: fixture.fetched,
            isFetching: fixture.fetching,
            refetch: fixture.retry,
          };
        },
      },
      setPrompt: {
        useMutation: () => ({ mutate: fixture.setPrompt, isPending: false }),
      },
    },
    social: {
      feedPage: {
        useInfiniteQuery: (input: unknown, options: unknown) => {
          fixture.feedQuery(input, options);
          return {
            data: { pages: [{ items: fixture.posts, nextCursor: null }] },
            isLoading: false,
            isError: fixture.feedError,
            isFetchNextPageError: false,
            isRefetchError: false,
            isFetchedAfterMount: fixture.fetched,
            isFetching: fixture.fetching,
            isFetchingNextPage: false,
            hasNextPage: fixture.more,
            fetchNextPage: fixture.next,
            refetch: fixture.retry,
          };
        },
      },
      joinCircle: {
        useMutation: () => ({ mutate: fixture.join, isPending: false }),
      },
    },
  },
}));
const { CircleHomePanel } = await import("../components/circle-home-panel");
const { CircleCard } = await import("../components/circle-card");
const { CircleHeader } =
  await import("../components/circle-screen/circle-header");
type Tree = Awaited<ReturnType<typeof renderTree>>;
const button = (tree: Tree, title: string) =>
  byType(tree, "Button", (n) => n.props.title === title)[0];
const post = (index: number): Post => ({
  id: 9400 + index,
  circleId: 9202,
  circleName: "Private fixture",
  text: index < 2 ? "" : `${index}: ${"Long authored response. ".repeat(300)}`,
  author: {
    id: 9121 + index,
    name: "Alex",
    handle: `alex-${index}`,
    bio: "",
    avatar: "",
    followers: 0,
    following: 0,
  },
  media: index < 2 ? `https://example.test/media-${index}` : null,
  mediaType: index === 0 ? "photo" : index === 1 ? "video" : "text",
  likes: 0,
  comments: 0,
  liked: false,
  saved: false,
  createdAt: "2026-12-05T08:00:00Z",
});
const home = (overrides: Partial<CircleHome> = {}): CircleHome => ({
  circleId: 9202,
  viewerId: 9101,
  canManage: false,
  welcomeMessage: "Complete welcome",
  rules: ["Complete rule"],
  pinnedPost: post(9),
  updatedAt: "2026-12-05T08:00:00Z",
  ...overrides,
});
const panel = (
  overrides: Partial<React.ComponentProps<typeof CircleHomePanel>> = {},
) => (
  <CircleHomePanel
    key={`9202:${fixture.actor}`}
    canRead
    home={home({ viewerId: fixture.actor })}
    isLoading={false}
    isError={false}
    onRetry={fixture.retry}
    {...overrides}
  />
);
beforeEach(() => {
  setLocale("en");
  fixture.actor = 9101;
  fixture.circleId = 9202;
  fixture.promptError = false;
  fixture.feedError = false;
  fixture.fetched = true;
  fixture.fetching = false;
  fixture.more = false;
  fixture.posts = Array.from({ length: 8 }, (_, i) => post(i));
  fixture.responses = fixture.posts.map((p) => ({
    id: p.id,
    text: p.text,
    createdAt: p.createdAt,
  }));
  vi.clearAllMocks();
});

describe("D4 circle source-equivalent host fixtures", () => {
  it("D4.7 has three three-line attributed excerpts and recognizable same-name photo/video responses", async () => {
    const tree = await renderTree(panel());
    expect(byProp(tree, "testID", "d4-prompt-excerpt")).toHaveLength(3);
    expect(byType(tree, "T", (n) => n.props.numberOfLines === 3)).toHaveLength(
      3,
    );
    expect(allText(tree)).toContain("Alex · @alex-0");
    expect(allText(tree)).toContain("Photo response #9400");
    expect(allText(tree)).toContain("Video response #9401");
    const open = byType(tree, "Button", (n) => n.props.title === "Open moment");
    expect(open.map((n) => n.props.accessibilityLabel)).toEqual([
      "Open response #9400 by Alex (@alex-0)",
      "Open response #9401 by Alex (@alex-1)",
      "Open response #9402 by Alex (@alex-2)",
    ]);
    expect(allText(tree)).toContain("Complete welcome");
    expect(allText(tree)).toContain("Complete rule");
    expect(byType(tree, "PostCard")).toHaveLength(1); // pinned resource still directly available
    await press(open[1]);
    expect(
      byProp(tree, "testID", "d4-open-moment")[0].findAll(
        (node) => String(node.type) === "PostCard",
      )[0].props.post,
    ).toEqual(post(1));
    await press(button(tree, "Close moment"));
    await press(button(tree, "View responses"));
    expect(button(tree, "Close responses").props.expanded).toBe(true);
    const full = byProp(tree, "testID", "d4-full-responses")[0].findAll(
      (node) => String(node.type) === "PostCard",
    );
    expect(full).toHaveLength(8);
    expect(full.map((n) => n.props.post.text)).toEqual(
      fixture.posts.map((p) => p.text),
    );
    await press(button(tree, "Close responses"));
    expect(byProp(tree, "testID", "d4-full-responses")).toHaveLength(0);
  });
  it("D4.7 eight long responses remain compact by default and complete on demand", async () => {
    fixture.posts = fixture.posts.map((p, i) => ({
      ...p,
      text: `${i}: ${"Full authored text. ".repeat(400)}`,
    }));
    const tree = await renderTree(panel());
    expect(byProp(tree, "testID", "d4-prompt-excerpt")).toHaveLength(3);
    await press(button(tree, "View responses"));
    const full = byProp(tree, "testID", "d4-full-responses")[0].findAll(
      (node) => String(node.type) === "PostCard",
    );
    expect(full.map((n) => n.props.post.text)).toEqual(
      fixture.posts.map((p) => p.text),
    );
    fixture.fetching = true;
    await rerender(tree, panel());
    expect(
      byProp(tree, "testID", "d4-full-responses")[0]
        .findAll((node) => String(node.type) === "PostCard")
        .every((n) => n.props.actionsAvailable === false),
    ).toBe(true);
  });
  it("D4.7 uses exact existing viewer-scoped prompt and ordinary feed contracts; never a new summary DTO", async () => {
    await renderTree(panel());
    expect(fixture.promptQuery).toHaveBeenCalledWith(
      { circleId: 9202, viewerScope: 9101 },
      expect.objectContaining({ refetchOnMount: "always", retry: false }),
    );
    expect(fixture.feedQuery).toHaveBeenCalledWith(
      { filter: "for-you", circleId: 9202, limit: 20 },
      expect.objectContaining({
        refetchOnMount: "always",
        retry: false,
        getNextPageParam: expect.any(Function),
      }),
    );
    expect(
      d4PromptMoments(9202, fixture.responses, [
        post(0),
        { ...post(1), circleId: 9203 },
      ]).map((p) => p.id),
    ).toEqual([9400]);
  });
  it("D4.7 older response IDs stay reachable through existing circle-feed pagination", async () => {
    fixture.posts = [post(0)];
    fixture.more = true;
    const tree = await renderTree(panel());
    await press(button(tree, "View responses"));
    expect(
      byProp(tree, "testID", "d4-full-responses")[0].findAll(
        (node) => String(node.type) === "PostCard",
      ),
    ).toHaveLength(1);
    await press(button(tree, "Load more circle moments"));
    expect(fixture.next).toHaveBeenCalledWith({ cancelRefetch: false });
    fixture.posts = Array.from({ length: 8 }, (_, i) => post(i));
    fixture.more = false;
    await rerender(tree, panel());
    expect(
      byProp(tree, "testID", "d4-full-responses")[0].findAll(
        (node) => String(node.type) === "PostCard",
      ),
    ).toHaveLength(8);
    expect(button(tree, "Load more circle moments")).toBeUndefined();
  });
  it("D4.7 denied/pending Home never instantiates prompt reads or exposes cached welcome/rules/pin", async () => {
    const tree = await renderTree(panel({ canRead: false }));
    expect(fixture.promptQuery).not.toHaveBeenCalled();
    expect(fixture.feedQuery).not.toHaveBeenCalled();
    expect(allText(tree)).not.toContain("Complete welcome");
    expect(allText(tree)).not.toContain("Complete rule");
    expect(byType(tree, "PostCard")).toHaveLength(0);
  });
  it("D4.7 prompt/feed failures hide cached private responses and full open content; retry is wired", async () => {
    for (const failing of ["promptError", "feedError"] as const) {
      const tree = await renderTree(panel());
      await press(button(tree, "View responses"));
      fixture[failing] = true;
      await rerender(tree, panel());
      expect(byProp(tree, "testID", "d4-prompt-excerpt")).toHaveLength(0);
      expect(byProp(tree, "testID", "d4-full-responses")).toHaveLength(0);
      expect(allText(tree)).not.toContain("What are you building?");
      expect(byType(tree, "StatusMessage")[0].props.message).toBe(
        d4Copy("responsesError"),
      );
      await press(button(tree, "Retry loading responses"));
      expect(fixture.retry).toHaveBeenCalled();
      fixture[failing] = false;
    }
  });
  it("D4.7 pre-mount/foreign prompt data is not rendered and replacement-account disclosure is reset", async () => {
    fixture.fetched = false;
    const tree = await renderTree(panel());
    expect(byProp(tree, "testID", "d4-prompt-excerpt")).toHaveLength(0);
    fixture.fetched = true;
    fixture.circleId = 9203;
    await rerender(tree, panel());
    expect(byProp(tree, "testID", "d4-prompt-excerpt")).toHaveLength(0);
    fixture.circleId = 9202;
    await rerender(tree, panel());
    await press(button(tree, "View responses"));
    fixture.actor = 9102;
    await rerender(tree, panel());
    expect(byProp(tree, "testID", "d4-full-responses")).toHaveLength(0);
    expect(fixture.promptQuery).toHaveBeenLastCalledWith(
      { circleId: 9202, viewerScope: 9102 },
      expect.any(Object),
    );
  });
  it("D4.5 public/private/pending/approved cards and detail share exact membership names without changing behavior", async () => {
    for (const state of [
      { privacy: "public", role: null, joined: false },
      { privacy: "private", role: null, joined: false },
      { privacy: "private", role: "pending", joined: false },
      { privacy: "private", role: "member", joined: true },
    ] as const) {
      const group = {
        id: 9202,
        name: "Fixture",
        category: "Outdoors",
        description: "Safe metadata",
        image: "",
        color: "",
        memberCount: 1,
        ownerId: 9114,
        ...state,
      };
      const card = await renderTree(<CircleCard circle={group} />);
      expect(button(card, d4CircleAction(group)).props.accessibilityLabel).toBe(
        d4CircleAction(group),
      );
      const updateMembership = vi.fn();
      const detail = await renderTree(
        React.createElement(CircleHeader, {
          group,
          circleId: 9202,
          circleActionScope: "9101:circle:9202",
          membershipError: null,
          phone: true,
          isMembershipPending: false,
          isChatPending: false,
          updateMembership,
          router: { push: fixture.push },
          setDescriptionExpanded: vi.fn(),
          openCircleChat: vi.fn(),
        } as never),
      );
      if (state.joined) {
        expect(allText(detail)).toContain("Your circle");
        await press(button(card, "Your circle"));
        expect(fixture.push).toHaveBeenCalledWith("/circle/9202");
        expect(updateMembership).not.toHaveBeenCalled();
      } else {
        const action = button(detail, d4CircleAction(group));
        expect(action.props.accessibilityLabel).toBe(d4CircleAction(group));
        expect(action.props.disabled).toBe(state.role === "pending");
        if (state.role !== "pending") {
          await press(action);
          expect(updateMembership).toHaveBeenCalledWith(true);
        }
      }
    }
  });
  it("D4.7 Spanish distinguishes media responses and full-content controls", async () => {
    setLocale("es");
    const tree = await renderTree(panel());
    expect(allText(tree)).toContain("Respuesta con foto n.º 9400");
    expect(allText(tree)).toContain("Respuesta con vídeo n.º 9401");
    expect(button(tree, "Ver respuestas")).toBeDefined();
    expect(
      byType(tree, "Button", (n) => n.props.title === "Abrir momento")[0].props
        .accessibilityLabel,
    ).toBe("Abrir respuesta n.º 9400 de Alex (@alex-0)");
  });
});

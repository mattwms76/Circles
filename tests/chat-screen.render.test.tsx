import { beforeEach, describe, expect, it, vi } from "vitest";
import { createElement, useEffect as reactUseEffect } from "react";
import { act } from "react-test-renderer";
import {
  allText,
  byProp,
  byType,
  flush,
  press,
  renderTree,
  rerender,
  snapshotTree,
  type as typeText,
} from "./helpers/render-tree";

// Behaviour characterisation of the chat thread screen: real hooks, mocked host components and
// data layer. They pin the thread, the guard states, sending (text + retry identity), paging and
// read receipts so ChatScreenInstance can be split into hooks and views unchanged.

const fixture = vi.hoisted(() => ({
  params: { id: "9" as string | undefined },
  managerData: null as {
    circleId: number;
    viewerId: number;
    canManage: boolean;
  } | null,
  authState: "authenticated" as string,
  user: { id: 71, name: "Ari" } as { id: number; name: string } | null,
  conversations: [
    {
      id: 9,
      name: "Bo Lane",
      kind: "direct",
      otherUserId: 72,
    },
  ] as unknown[],
  messagePages: [] as unknown[][],
  messagesError: null as unknown,
  hasNextPage: false,
  isFetchNextPageError: false,
  mutate: {
    send: vi.fn(async (input: { clientMessageId: string }) => ({
      receipt: {
        kind: "message",
        operationId: input.clientMessageId,
        status: "committed",
        entityId: 100,
      },
    })),
    upload: vi.fn(async (_input: unknown) => ({
      url: "https://example.test/u.jpg",
    })),
    markRead: vi.fn(async (_input: unknown) => ({ ok: true })),
  },
  fetchNextPage: vi.fn(),
  refetchMessages: vi.fn(),
  router: { push: vi.fn(), back: vi.fn(), replace: vi.fn() },
  notify: vi.fn(),
  showLogin: vi.fn(),
  refresh: vi.fn(),
  reconcile: vi.fn(
    async (input: { kind: string; clientMessageId: string }) => ({
      kind: input.kind,
      operationId: input.clientMessageId,
      status: "absent",
      entityId: null as number | null,
    }),
  ),
}));

vi.mock("react-native", () => ({
  KeyboardAvoidingView: "KeyboardAvoidingView",
  Platform: { OS: "web" },
  Pressable: "Pressable",
  ScrollView: "ScrollView",
  TextInput: "TextInput",
  View: "View",
  useWindowDimensions: () => ({ width: 800, height: 900 }),
}));
vi.mock("../hooks/use-foreground-state", () => ({
  useForegroundState: () => true,
}));
vi.mock("../lib/credential-admission", () => ({
  credentialAdmission: {
    getSnapshot: () => ({ generation: 1, admitted: true, hydrated: true }),
    isGenerationAdmitted: () => true,
    subscribe: () => () => undefined,
  },
}));
vi.mock("../lib/write-operation-id", () => ({
  createSecureWriteOperationId: () => "operation-characterisation-0001",
}));
vi.mock("expo-image-picker", () => ({ launchImageLibraryAsync: vi.fn() }));
vi.mock("expo-router", () => ({
  useFocusEffect: (callback: () => void | (() => void)) =>
    reactUseEffect(callback, [callback]),
  useLocalSearchParams: () => fixture.params,
  useRouter: () => fixture.router,
}));
vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));
vi.mock("@/hooks/circles-context", () => ({
  useCircles: () => ({
    authState: fixture.authState,
    user: fixture.user,
    refresh: fixture.refresh,
    showLogin: fixture.showLogin,
    notify: fixture.notify,
  }),
}));
vi.mock("@/components/media-image", () => ({ Image: "Image" }));
vi.mock("@/components/status-message", () => ({
  StatusMessage: "StatusMessage",
}));
vi.mock("@/components/app-shell", () => ({ AppShell: "AppShell" }));
vi.mock("@/components/user-avatar", () => ({ UserAvatar: "UserAvatar" }));
vi.mock("@/components/person-safety-menu", () => ({
  PersonSafetyMenu: "PersonSafetyMenu",
}));
vi.mock("@/components/action-menu", () => ({
  MoreButton: "MoreButton",
}));
vi.mock("@/components/report-controls", () => ({
  ContentActionsMenu: "ContentActionsMenu",
}));
vi.mock("@/components/chat-media-parts", () => ({
  ChatVideo: "ChatVideo",
  webLongTextWrap: {},
}));
vi.mock("@/lib/media", () => ({
  assetBase64: vi.fn(async () => "base64"),
  supportedMime: () => "image/jpeg",
}));
vi.mock("@/components/circles-ui", () => ({
  ago: () => "1h ago",
  C: {
    action: "#A53728",
    bg: "#F9F8F5",
    border: "#E8E9E2",
    coral: "#C0392B",
    green: "#718569",
    ink: "#283126",
    muted: "#4D5948",
    paper: "#FFFFFF",
    sage: "#E9EEE5",
    secondary: "#4D5948",
    soft: "#F1F3EC",
  },
  Button: "Button",
  Empty: "Empty",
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
vi.mock("@/lib/trpc", () => ({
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
      conversations: {
        useQuery: () => ({
          data: fixture.conversations,
          error: null,
          isError: false,
          dataUpdatedAt: 1,
          isFetchedAfterMount: true,
          isFetching: false,
        }),
      },
      messages: {
        useInfiniteQuery: () => ({
          data: fixture.messagePages.length
            ? { pages: fixture.messagePages }
            : { pages: [[]] },
          error: fixture.messagesError,
          isError: !!fixture.messagesError,
          isFetchingNextPage: false,
          isFetchNextPageError: fixture.isFetchNextPageError,
          hasNextPage: fixture.hasNextPage,
          dataUpdatedAt: 1,
          isFetchedAfterMount: true,
          isFetching: false,
          fetchNextPage: fixture.fetchNextPage,
          refetch: fixture.refetchMessages,
        }),
      },
      markRead: {
        useMutation: () => ({ mutateAsync: fixture.mutate.markRead }),
      },
      typing: {
        useMutation: () => ({ mutateAsync: vi.fn(async () => undefined) }),
      },
      sendMessageOperation: {
        useMutation: () => ({
          mutateAsync: fixture.mutate.send,
          isPending: false,
        }),
      },
      upload: {
        useMutation: () => ({
          mutateAsync: fixture.mutate.upload,
          isPending: false,
        }),
      },
    },
    useUtils: () => ({
      social: utilsProxy(),
      stories: utilsProxy(),
      client: {
        social: {
          reconcileOperation: { mutate: fixture.reconcile },
          sendMessageOperation: { mutate: fixture.mutate.send },
        },
      },
    }),
  },
}));

const { default: ChatScreen } = await import("../app/chat/[id]");

const message = (id: number, authorId: number, text: string, extra = {}) => ({
  id,
  conversationId: 9,
  text,
  media: null,
  createdAt: "2026-11-19T08:00:00.000Z",
  read: false,
  author: {
    id: authorId,
    name: authorId === 71 ? "Ari" : "Bo Lane",
    avatar: null,
  },
  ...extra,
});

beforeEach(() => {
  fixture.params.id = "9";
  fixture.authState = "authenticated";
  fixture.user = { id: 71, name: "Ari" };
  fixture.messagePages = [
    [message(1, 72, "Hi Ari"), message(2, 71, "Hi Bo", { read: true })],
  ];
  fixture.messagesError = null;
  fixture.hasNextPage = false;
  fixture.isFetchNextPageError = false;
  for (const mock of [
    ...Object.values(fixture.mutate),
    fixture.fetchNextPage,
    fixture.refetchMessages,
    fixture.router.replace,
    fixture.notify,
    fixture.showLogin,
    fixture.refresh,
  ])
    mock.mockClear();
});

const open = () => renderTree(createElement(ChatScreen));
type Tree = Awaited<ReturnType<typeof open>>;
const composer = (tree: Tree) =>
  byType(
    tree,
    "TextInput",
    (n) => n.props.placeholder === "Say something kind…",
  )[0];

describe("Chat screen characterisation", () => {
  it("shows an invalid-link state", async () => {
    fixture.params.id = "abc";
    const tree = await open();
    expect(snapshotTree(tree)).toMatchSnapshot();
    await byType(tree, "Empty")[0].props.onAction();
    expect(fixture.router.replace.mock.calls).toEqual([["/messages"]]);
  });

  it("renders the thread with both senders", async () => {
    const tree = await open();
    expect(allText(tree)).toContain("Hi Ari");
    expect(allText(tree)).toContain("Hi Bo");
    expect(byType(tree, "UserAvatar")[0].props.userId).toBe(72);
    expect(
      byType(tree, "ContentActionsMenu").map((node) => [
        node.props.targetId,
        node.props.own,
      ]),
    ).toEqual([
      [1, false],
      [2, true],
    ]);
    expect(composer(tree).props).toMatchObject({
      multiline: true,
      submitBehavior: "newline",
      returnKeyType: "default",
      maxLength: 10000,
    });
    expect(composer(tree).props.onSubmitEditing).toBeUndefined();
    expect(
      byType(
        tree,
        "Button",
        (node) => node.props.accessibilityLabel === "Send message",
      )[0].props.title,
    ).toBe("Send");
    expect(
      byType(tree, "ScrollView")[0].props.showsVerticalScrollIndicator,
    ).toBe(false);
  });

  it("renders an empty thread", async () => {
    fixture.messagePages = [[]];
    const tree = await open();
    expect(byType(tree, "Empty")[0].props.title).toBe(
      "A hello goes a long way.",
    );
    expect(byType(tree, "ContentActionsMenu")).toHaveLength(0);
    expect(composer(tree).props.value).toBe("");
    expect(
      byProp(tree, "accessibilityLabel", "Send message")[0].props.disabled,
    ).toBe(true);
  });

  it("renders the guard states for checking, error and guest", async () => {
    for (const authState of ["checking", "error", "guest"]) {
      fixture.authState = authState;
      fixture.user = authState === "guest" ? null : fixture.user;
      const tree = await open();
      expect(snapshotTree(tree)).toMatchSnapshot(authState);
    }
  });

  it("offers older messages and loads them", async () => {
    fixture.hasNextPage = true;
    const tree = await open();
    await press(byProp(tree, "accessibilityLabel", "Load earlier messages")[0]);
    expect(fixture.fetchNextPage).toHaveBeenCalledTimes(1);
    expect(byProp(tree, "accessibilityLabel", "Jump to latest")).toHaveLength(
      1,
    );
    expect(allText(tree)).toContain("Hi Ari");
  });

  it("offers retry when loading older messages fails", async () => {
    fixture.hasNextPage = true;
    fixture.isFetchNextPageError = true;
    const tree = await open();
    expect(
      byProp(tree, "accessibilityLabel", "Load earlier messages"),
    ).toHaveLength(0);
    await press(
      byProp(tree, "accessibilityLabel", "Retry loading earlier messages")[0],
    );
    expect(fixture.fetchNextPage).toHaveBeenCalledTimes(1);
    expect(allText(tree)).toContain("Hi Ari");
  });

  it("acknowledges the newest delivered message as read", async () => {
    await open();
    await flush();
    expect(fixture.mutate.markRead.mock.calls).toMatchSnapshot();
  });

  it("sends a trimmed message with a stable retry identity and clears the draft", async () => {
    const tree = await open();
    await typeText(composer(tree), "  Hello there  ");
    await press(byProp(tree, "accessibilityLabel", "Send message")[0]);
    await flush();
    await flush();
    const calls = fixture.mutate.send.mock.calls.map(
      ([input]) => input as Record<string, unknown>,
    );
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ conversationId: 9, text: "Hello there" });
    expect(String(calls[0].clientMessageId).length).toBeGreaterThan(8);
    expect(composer(tree).props.value).toBe("");
    expect(fixture.refetchMessages).toHaveBeenCalled();
  });

  it("keeps the draft and a retry-safe identity when delivery is unconfirmed", async () => {
    fixture.mutate.send.mockRejectedValueOnce(new Error("socket hang up"));
    const tree = await open();
    await typeText(composer(tree), "Hello again");
    await press(byProp(tree, "accessibilityLabel", "Send message")[0]);
    await flush();
    await flush();
    expect(composer(tree).props.value).toBe("Hello again");
    expect(fixture.notify.mock.calls).toMatchSnapshot();
    expect(composer(tree).props.editable).toBe(false);
    expect(
      byProp(tree, "accessibilityLabel", "Retry message delivery")[0].props
        .title,
    ).toBe("Retry");
    expect(
      byType(tree, "StatusMessage").some((node) =>
        String(node.props.message).includes("Delivery is unconfirmed"),
      ),
    ).toBe(true);
    await press(
      byProp(tree, "accessibilityLabel", "Retry message delivery")[0],
    );
    await flush();
    await flush();
    const [first, second] = fixture.mutate.send.mock.calls.map(
      ([input]) => input as { clientMessageId: string },
    );
    expect(second.clientMessageId).toBe(first.clientMessageId);
    expect(composer(tree).props.value).toBe("");
  });

  it.each(["committed", "removed"])(
    "settles a submitted %s receipt after explicit denial without fresh send or transcript",
    async (status) => {
      fixture.mutate.send.mockRejectedValueOnce(
        new Error("lost committed response"),
      );
      const tree = await open();
      await typeText(composer(tree), "Original message");
      await press(byProp(tree, "accessibilityLabel", "Send message")[0]);
      await flush();
      const original = fixture.mutate.send.mock.calls[0][0];
      fixture.messagesError = {
        data: { code: "FORBIDDEN" },
        message: "Membership revoked",
      };
      await rerender(tree, createElement(ChatScreen));
      expect(composer(tree)).toBeUndefined();
      expect(allText(tree)).not.toContain("Hi Ari");
      fixture.reconcile.mockResolvedValueOnce({
        kind: "message",
        operationId: original.clientMessageId,
        status,
        entityId: status === "committed" ? 100 : null,
      });
      const readsBefore = fixture.refetchMessages.mock.calls.length;
      await press(
        byProp(
          tree,
          "accessibilityLabel",
          "Check submitted message receipt",
        )[0],
      );
      await flush();
      expect(fixture.reconcile.mock.calls.at(-1)?.[0]).toMatchObject(original);
      expect(fixture.mutate.send).toHaveBeenCalledTimes(1);
      expect(fixture.refetchMessages).toHaveBeenCalledTimes(readsBefore);
      expect(
        byProp(tree, "accessibilityLabel", "Check submitted message receipt"),
      ).toHaveLength(0);
      expect(composer(tree)).toBeUndefined();
    },
  );
  it("an absent denied-shell receipt retains uncertainty and cannot fresh-send", async () => {
    fixture.mutate.send.mockRejectedValueOnce(new Error("lost response"));
    const tree = await open();
    await typeText(composer(tree), "Original");
    await press(byProp(tree, "accessibilityLabel", "Send message")[0]);
    await flush();
    fixture.messagesError = { data: { code: "FORBIDDEN" }, message: "Blocked" };
    await rerender(tree, createElement(ChatScreen));
    await press(
      byProp(tree, "accessibilityLabel", "Check submitted message receipt")[0],
    );
    await flush();
    expect(fixture.mutate.send).toHaveBeenCalledTimes(1);
    expect(
      byProp(tree, "accessibilityLabel", "Check submitted message receipt"),
    ).toHaveLength(1);
    expect(composer(tree)).toBeUndefined();
  });
  it("does not send an empty message", async () => {
    const tree = await open();
    await press(byProp(tree, "accessibilityLabel", "Send message")[0]);
    await flush();
    expect(fixture.mutate.send).not.toHaveBeenCalled();
  });

  it("rejects an over-long message without sending", async () => {
    const tree = await open();
    await typeText(composer(tree), "x".repeat(10_001));
    await press(byProp(tree, "accessibilityLabel", "Send message")[0]);
    await flush();
    expect(fixture.mutate.send).not.toHaveBeenCalled();
    expect(fixture.notify.mock.calls).toMatchSnapshot();
  });

  it("toggles the full conversation name", async () => {
    const tree = await open();
    const toggle = byType(tree, "Pressable", (n) =>
      /^Show full conversation name/.test(
        String(n.props.accessibilityLabel ?? ""),
      ),
    )[0];
    await press(toggle);
    expect(
      byType(tree, "Pressable", (node) =>
        /^Hide full conversation name/.test(
          String(node.props.accessibilityLabel),
        ),
      ).length,
    ).toBe(1);
    expect(allText(tree)).toContain("Bo Lane");
    expect(allText(tree)).toContain("FULL CONVERSATION NAME");
  });
  it("preserves older reading on arrivals, exposes the jump, and hides private content on denial", async () => {
    const tree = await open();
    const transcript = byType(tree, "ScrollView")[0];
    await act(async () => {
      transcript.props.onLayout({ nativeEvent: { layout: { height: 400 } } });
      transcript.props.onContentSizeChange(400, 1600);
      transcript.props.onScroll({
        nativeEvent: {
          contentOffset: { y: 200 },
          layoutMeasurement: { height: 400 },
        },
      });
    });
    fixture.messagePages = [
      [...fixture.messagePages[0], message(3, 72, "New arrival")],
    ];
    await rerender(tree, createElement(ChatScreen));
    expect(
      byProp(tree, "accessibilityLabel", "New messages · Jump to latest"),
    ).toHaveLength(1);
    await press(
      byProp(tree, "accessibilityLabel", "New messages · Jump to latest")[0],
    );
    expect(byProp(tree, "accessibilityLabel", "Jump to latest")).toHaveLength(
      0,
    );
    fixture.messagesError = {
      data: { code: "FORBIDDEN" },
      message: "private denial",
    };
    await rerender(tree, createElement(ChatScreen));
    expect(byType(tree, "TextInput")).toHaveLength(0);
    expect(byType(tree, "ScrollView")).toHaveLength(1); // recovery scroll, never transcript
    expect(allText(tree)).not.toContain("New arrival");
    expect(allText(tree)).not.toContain("Hi Ari");
    expect(
      byProp(tree, "accessibilityLabel", "New messages · Jump to latest"),
    ).toHaveLength(0);
  });
});

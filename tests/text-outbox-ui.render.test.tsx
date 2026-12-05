import { createElement, useEffect as reactUseEffect } from "react";
import { act, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { onlineManager } from "@tanstack/react-query";
import {
  renderTree,
  flush,
  byType,
  press,
  allText,
  rerender,
} from "./helpers/render-tree";
import { MESSAGE_PAGE_DEFAULT_LIMIT } from "../shared/message-pagination";
import type { Message } from "../shared/social";
import type { WriteReceipt } from "../shared/write-operations";

const f = vi.hoisted(() => ({
  actorId: 7,
  generation: 1,
  admitted: true,
  foreground: true,
  realtime: false,
  listeners: new Set<() => void>(),
  records: new Map<string, string>(),
  receipts: new Map<string, WriteReceipt>(),
  pages: [] as Message[][],
  pageParams: [] as unknown[],
  updated: 1,
  fetching: false,
  error: null as unknown,
  metadataError: false,
  loseResponse: false,
  storageFail: false,
  send: vi.fn(),
  reconcile: vi.fn(),
  typing: vi.fn(async (_input: unknown) => undefined),
  markRead: vi.fn(async (_input: unknown) => undefined),
  notify: vi.fn(),
}));
vi.mock("../lib/credential-admission", () => ({
  credentialAdmission: {
    getSnapshot: () => ({
      generation: f.generation,
      admitted: f.admitted,
      hydrated: true,
    }),
    isGenerationAdmitted: (value: number) =>
      f.admitted && value === f.generation,
    subscribe: (listener: () => void) => {
      f.listeners.add(listener);
      return () => f.listeners.delete(listener);
    },
  },
}));
vi.mock("../hooks/use-foreground-state", () => ({
  useForegroundState: () => f.foreground,
}));
vi.mock("../lib/write-operation-id", () => ({
  createSecureWriteOperationId: () => `operation-render-${f.actorId}-00001`,
}));
vi.mock("../lib/text-outbox-storage", async () => {
  const { createChunkedTextOutboxStorage } =
    await import("../lib/text-outbox-storage-core");
  return {
    createPlatformTextOutboxStorage: async () =>
      createChunkedTextOutboxStorage(
        {
          get: async (key) => f.records.get(key) ?? null,
          set: async (key, value) => {
            if (f.storageFail) throw new Error("locked");
            f.records.set(key, value);
          },
          remove: async (key) => {
            f.records.delete(key);
          },
        },
        "native-secure-store",
      ),
  };
});
vi.mock("react-native", () => ({
  View: "View",
  TextInput: "TextInput",
  Pressable: "Pressable",
  Modal: "Modal",
  ScrollView: "ScrollView",
  Platform: { OS: "web" },
  useWindowDimensions: () => ({ width: 800 }),
  AppState: { currentState: "active" },
}));
vi.mock("expo-image-picker", () => ({ launchImageLibraryAsync: vi.fn() }));
vi.mock("expo-router", () => ({
  useRouter: () => ({ push: vi.fn() }),
  useFocusEffect: (callback: () => void | (() => void)) =>
    reactUseEffect(callback, [callback]),
}));
vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));
vi.mock("@/hooks/circles-context", () => ({
  useCircles: () => ({
    user: { id: f.actorId },
    authState: "authenticated",
    notify: f.notify,
    realtimeStreamHealthy: f.realtime,
  }),
}));
vi.mock("@/components/circles-ui", () => ({
  Button: "Button",
  T: "T",
  Heading: "Heading",
  IconButton: "IconButton",
  C: {},
  s: {},
}));
vi.mock("@/components/status-message", () => ({
  StatusMessage: "StatusMessage",
}));
vi.mock("@/lib/media", () => ({
  assetBase64: vi.fn(),
  supportedMime: vi.fn(),
}));
const utils = {
  client: {
    social: {
      reconcileOperation: { mutate: f.reconcile },
      publishOperation: { mutate: f.send },
      commentOperation: { mutate: f.send },
      sendMessageOperation: { mutate: f.send },
    },
  },
  social: {
    messages: { invalidate: vi.fn() },
    conversations: { invalidate: vi.fn() },
    conversationsPage: { invalidate: vi.fn() },
    commentsPage: { invalidate: vi.fn() },
    feedPage: { invalidate: vi.fn() },
  },
};
vi.mock("@/lib/trpc", () => ({
  trpc: {
    useUtils: () => utils,
    social: {
      conversations: {
        useQuery: () => ({
          data: [{ id: 3, name: "Friend", kind: "direct" }],
          isFetchedAfterMount: true,
          isFetching: false,
          isError: f.metadataError,
          error: f.metadataError ? new Error("offline") : null,
          dataUpdatedAt: f.updated,
        }),
      },
      messages: {
        useInfiniteQuery: () => ({
          data: { pages: f.pages, pageParams: f.pageParams },
          isFetchedAfterMount: true,
          isFetching: f.fetching,
          isError: !!f.error,
          error: f.error,
          dataUpdatedAt: f.updated,
          refetch: vi.fn(),
          fetchNextPage: vi.fn(),
          isFetchingNextPage: false,
        }),
      },
      sendMessageOperation: {
        useMutation: () => ({ mutateAsync: f.send, isPending: false }),
      },
      upload: { useMutation: () => ({ mutateAsync: vi.fn() }) },
      markRead: { useMutation: () => ({ mutateAsync: f.markRead }) },
      typing: { useMutation: () => ({ mutateAsync: f.typing }) },
    },
  },
}));
const { TextOutboxProvider, useTextOutbox } =
  await import("../hooks/text-outbox-context");
const { TextOutboxList } = await import("../components/text-outbox-controls");
const { useChatScreen } = await import("../hooks/chat-screen/use-chat-screen");
const { invalidateTextOutboxes } = await import("../lib/text-outbox");
const { currentChatRealtimeScope } = await import("../lib/chat-realtime-scope");
let model: ReturnType<typeof useChatScreen>;
let box: ReturnType<typeof useTextOutbox>;
let tree: ReactTestRenderer | undefined;
function Probe() {
  const chat = useChatScreen({ conversationId: 3 });
  const outbox = useTextOutbox();
  reactUseEffect(() => {
    model = chat;
    box = outbox;
  });
  return createElement(TextOutboxList);
}
const app = () => createElement(TextOutboxProvider, null, createElement(Probe));
async function settle() {
  for (let i = 0; i < 8; i++) await flush();
}
function message(id: number): Message {
  return {
    id,
    conversationId: 3,
    text: "hello",
    author: { id: 8 } as Message["author"],
    media: null,
    createdAt: "2026-01-01T00:00:00Z",
    read: false,
  };
}
beforeEach(() => {
  f.actorId = 7;
  f.generation = 1;
  f.admitted = true;
  f.foreground = true;
  f.realtime = false;
  f.updated = 1;
  f.fetching = false;
  f.error = null;
  f.metadataError = false;
  f.loseResponse = false;
  f.storageFail = false;
  f.records.clear();
  f.receipts.clear();
  f.pages = [[message(1), message(2)]];
  f.pageParams = [undefined];
  onlineManager.setOnline(false);
  f.send.mockReset();
  f.reconcile.mockReset();
  f.typing.mockClear();
  f.markRead.mockClear();
  f.notify.mockClear();
  f.reconcile.mockImplementation(async (input) => {
    const id =
      input.clientMessageId ?? input.clientPublishId ?? input.clientCommentId;
    return (
      f.receipts.get(id) ?? {
        kind: input.kind,
        operationId: id,
        status: "absent",
        entityId: null,
      }
    );
  });
  f.send.mockImplementation(async (input) => {
    const id =
      input.clientMessageId ?? input.clientPublishId ?? input.clientCommentId;
    const receipt: WriteReceipt = {
      kind: input.clientMessageId
        ? "message"
        : input.clientPublishId
          ? "post"
          : "comment",
      operationId: id,
      status: "committed",
      entityId: 99,
    };
    f.receipts.set(id, receipt);
    if (f.loseResponse) {
      f.loseResponse = false;
      throw new Error("response lost after synthetic commit");
    }
    return { receipt };
  });
});
afterEach(async () => {
  if (tree) {
    await act(async () => tree!.unmount());
    tree = undefined;
  }
  await invalidateTextOutboxes();
  vi.useRealTimers();
  onlineManager.setOnline(true);
});
describe("mounted offline/typing/read UI (native storage + transport doubles; no native/PG proof)", () => {
  it("does not send ordinary drafts; explicit queue clears only after durable acknowledgement and reconnect replays", async () => {
    tree = await renderTree(app());
    await settle();
    await act(async () => model.changeChatText("  On my way  "));
    await settle();
    expect(f.send).not.toHaveBeenCalled();
    expect(box!.items).toEqual([]);
    await act(async () => model.queueMessage());
    await settle();
    expect(model.text).toBe("");
    expect(box!.items[0]).toMatchObject({
      text: "On my way",
      status: "queued",
    });
    expect(f.send).not.toHaveBeenCalled();
    await act(async () => onlineManager.setOnline(true));
    await settle();
    expect(f.send).toHaveBeenCalledOnce();
    expect(f.send.mock.calls[0]![0]).toMatchObject({
      text: "On my way",
      viewerScope: 7,
    });
    expect(box!.items).toEqual([]);
  });
  it("retains draft and original ID after storage failure", async () => {
    tree = await renderTree(app());
    await settle();
    await act(async () => model.changeChatText("hello"));
    f.storageFail = true;
    await act(async () => {
      await expect(model.queueMessage()).rejects.toThrow("storage");
    });
    await settle();
    expect(model.text).toBe("hello");
    expect(model.deliveryUncertain).toBe(true);
    expect(box!.items).toEqual([]);
    expect(f.send).not.toHaveBeenCalled();
    f.storageFail = false;
    await act(async () => model.queueMessage());
    await settle();
    expect(box!.items[0]!.operationId).toBe("operation-render-7-00001");
  });
  it("a synthetic lost online acknowledgement can be explicitly queued and reconciled without duplicate send", async () => {
    onlineManager.setOnline(true);
    tree = await renderTree(app());
    await settle();
    await act(async () => model.changeChatText("hello"));
    f.loseResponse = true;
    await act(async () => model.sendMessage());
    await settle();
    expect(model.text).toBe("hello");
    expect(model.deliveryUncertain).toBe(true);
    onlineManager.setOnline(false);
    await act(async () => model.queueMessage());
    await settle();
    await act(async () => onlineManager.setOnline(true));
    await settle();
    expect(f.send).toHaveBeenCalledOnce();
    expect(box!.items).toEqual([]);
  });
  it("loads acknowledged text after ordinary provider unmount without sending under replacement account", async () => {
    tree = await renderTree(app());
    await settle();
    await act(async () => model.changeChatText("A text"));
    await act(async () => model.queueMessage());
    await settle();
    await act(async () => tree!.unmount());
    tree = undefined;
    f.actorId = 8;
    f.generation = 2;
    tree = await renderTree(app());
    await settle();
    await act(async () => onlineManager.setOnline(true));
    await settle();
    expect(box!.items).toEqual([]);
    expect(f.send).not.toHaveBeenCalled();
    onlineManager.setOnline(false);
    await act(async () => tree!.unmount());
    tree = undefined;
    f.actorId = 7;
    f.generation = 3;
    tree = await renderTree(app());
    await settle();
    expect(box!.items[0]!.text).toBe("A text");
  });
  it("suppresses a late A send acknowledgement after replacement B starts its own draft", async () => {
    onlineManager.setOnline(true);
    tree = await renderTree(app());
    await settle();
    await act(async () => model.changeChatText("A message"));
    let finish!: (value: { receipt: WriteReceipt }) => void;
    f.send.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    let sending!: Promise<void>;
    await act(async () => {
      sending = model.sendMessage();
    });
    await settle();
    const id = f.send.mock.calls[0]![0].clientMessageId;
    f.actorId = 8;
    f.generation = 2;
    await rerender(tree, app());
    await settle();
    await act(async () => model.changeChatText("B private draft"));
    await act(async () => {
      finish({
        receipt: {
          kind: "message",
          operationId: id,
          status: "committed",
          entityId: 99,
        },
      });
      await sending;
    });
    await settle();
    expect(model.text).toBe("B private draft");
    expect(box!.items).toEqual([]);
    expect(f.send.mock.calls[0]![0].viewerScope).toBe(7);
  });
  it("shows original retry and local-only discard confirmation, with cancellation making no write", async () => {
    tree = await renderTree(app());
    await settle();
    await act(async () => model.changeChatText("keep me"));
    await act(async () => model.queueMessage());
    await settle();
    expect(allText(tree)).toContain("keep me");
    await press(
      byType(tree, "Button", (node) => node.props.title === "Discard…")[0],
    );
    expect(
      byType(tree, "StatusMessage").some((node) =>
        String(node.props.message).includes("does not cancel"),
      ),
    ).toBe(true);
    await press(
      byType(
        tree,
        "Button",
        (node) => node.props.title === "Keep queued text",
      )[0],
    );
    expect(box!.items).toHaveLength(1);
    await press(
      byType(tree, "Button", (node) => node.props.title === "Discard…")[0],
    );
    await press(
      byType(
        tree,
        "Button",
        (node) => node.props.title === "Discard local queued copy",
      )[0],
    );
    await settle();
    expect(box!.items).toEqual([]);
    expect(f.send).not.toHaveBeenCalled();
  });
  it("debounces typing metadata, throttles bursts, expires display and never produces offline typing", async () => {
    vi.useFakeTimers();
    onlineManager.setOnline(true);
    tree = await renderTree(app());
    await settle();
    await act(async () => {
      model.changeChatText("h");
      model.changeChatText("he");
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });
    expect(f.typing.mock.calls).toEqual([
      [{ conversationId: 3, viewerScope: 7 }],
    ]);
    await act(async () => model.changeChatText("hello"));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });
    expect(f.typing).toHaveBeenCalledOnce();
    await act(async () =>
      currentChatRealtimeScope(7, 1)!.onTyping!({
        type: "typing",
        conversationId: 3,
        userId: 8,
        expiresAt: Date.now() + 6_000,
      }),
    );
    expect(model.typingCount).toBe(1);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(6_500);
    });
    expect(model.typingCount).toBe(0);
    onlineManager.setOnline(false);
    await act(async () => model.changeChatText("offline"));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });
    expect(f.typing).toHaveBeenCalledOnce();
  });
  it("hides stale metadata/typing on denial and preserves a recoverable draft", async () => {
    onlineManager.setOnline(true);
    tree = await renderTree(app());
    await settle();
    await act(async () => model.changeChatText("my draft"));
    f.metadataError = true;
    await rerender(tree, app());
    await settle();
    expect(model.authorizedConversation).toBeNull();
    expect(model.typingCount).toBe(0);
    expect(model.text).toBe("my draft");
  });
  it("holds read acknowledgement across a disjoint full-page rollover until ID-cursor history bridges", async () => {
    const n = MESSAGE_PAGE_DEFAULT_LIMIT;
    f.pages = [Array.from({ length: n }, (_, i) => message(i + 1))];
    tree = await renderTree(app());
    await settle();
    expect(f.markRead.mock.calls.at(-1)![0]).toMatchObject({
      throughMessageId: n,
      viewerScope: 7,
    });
    f.fetching = true;
    await rerender(tree, app());
    f.pages = [Array.from({ length: n }, (_, i) => message(i + 2 * n + 1))];
    f.updated++;
    f.fetching = false;
    await rerender(tree, app());
    await settle();
    expect(f.markRead.mock.calls.at(-1)![0]).toMatchObject({
      throughMessageId: n,
    });
    f.pages.push(Array.from({ length: n }, (_, i) => message(i + n + 1)));
    f.pageParams = [undefined, 2 * n + 1];
    f.updated++;
    await rerender(tree, app());
    await settle();
    expect(f.markRead.mock.calls.at(-1)![0]).toMatchObject({
      throughMessageId: n,
    });
    f.pages.push(Array.from({ length: n }, (_, i) => message(i + 1)));
    f.pageParams.push(n + 1);
    f.updated++;
    await rerender(tree, app());
    await settle();
    expect(f.markRead.mock.calls.at(-1)![0]).toMatchObject({
      throughMessageId: 3 * n,
    });
  });
});

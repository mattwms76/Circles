import { createElement, useLayoutEffect, useRef, useState } from "react";
import { act, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  byProp,
  byType,
  flush,
  renderTree,
  rerender,
  type as typeText,
} from "./helpers/render-tree";
import {
  createMessageCompositionSingleFlight,
  canSendMessage,
} from "../lib/batch2-message-accessibility";
import { createTranscriptAnchor } from "../lib/transcript-anchor";

const f = vi.hoisted(() => ({
  actor: 9101,
  locked: false,
  attached: false,
  send: vi.fn(),
  base64: vi.fn(),
  upload: vi.fn(),
  reconcile: vi.fn(),
  enqueue: vi.fn(async () => undefined),
  notify: vi.fn(),
  refetch: vi.fn(),
  invalidate: vi.fn(),
}));
vi.mock("react-native", () => ({
  View: "View",
  TextInput: "TextInput",
  Platform: { OS: "web" },
}));
vi.mock("expo-image-picker", () => ({ launchImageLibraryAsync: vi.fn() }));
vi.mock("@/lib/media", () => ({
  assetBase64: f.base64,
  supportedMime: () => "image/jpeg",
}));
vi.mock("../lib/credential-admission", () => ({
  credentialAdmission: {
    getSnapshot: () => ({ generation: 1, admitted: true, hydrated: true }),
    isGenerationAdmitted: (generation: number) => generation === 1,
    subscribe: () => () => undefined,
  },
}));
vi.mock("../lib/write-operation-id", () => ({
  createSecureWriteOperationId: () => "design-d3-send-operation-0001",
}));
vi.mock("../hooks/text-outbox-context", () => ({
  useTextOutbox: () => ({ enqueue: f.enqueue }),
}));
vi.mock("../components/text-outbox-controls", () => ({
  QueueTextButton: "QueueTextButton",
}));
vi.mock("@/components/circles-ui", () => ({
  Button: "Button",
  IconButton: "IconButton",
  T: "T",
  C: { controlBorder: "#7D8878", action: "#A53728" },
  s: { row: {} },
}));
vi.mock("@/components/media-image", () => ({ Image: "Image" }));
vi.mock("@/components/status-message", () => ({
  StatusMessage: "StatusMessage",
}));
const { useWriteActor } = await import("../hooks/use-write-actor");
const { useChatActions } =
  await import("../hooks/chat-screen/use-chat-actions");
const { ChatComposerArea, CHAT_EDITOR_MAX_HEIGHT } =
  await import("../components/chat-screen/chat-composer-area");
const { setLocale } = await import("../lib/i18n");
const trees: ReactTestRenderer[] = [];
let latestActions: ReturnType<typeof useChatActions>;
function Probe() {
  const [text, setText] = useState("");
  const [asset, setAsset] = useState(
    f.attached
      ? {
          uri: "file:///synthetic-owned.jpg",
          type: "image",
          width: 100,
          height: 100,
        }
      : null,
  );
  const [sendingMedia, setSendingMedia] = useState(false);
  const [uncertain, setUncertain] = useState<unknown>(null);
  const activeCompositionOperation = useRef<{
    scope: string;
    generation: number;
  } | null>(null);
  const sendFlight = useRef(createMessageCompositionSingleFlight());
  const uploadedMediaUrl = useRef<string | null>(null);
  const transcriptAnchor = useRef(createTranscriptAnchor());
  const scroll = useRef({ scrollToEnd: vi.fn(), scrollTo: vi.fn() });
  const writeActor = useWriteActor(f.actor);
  useLayoutEffect(() => {
    activeCompositionOperation.current = {
      scope: `${f.actor}:9301`,
      generation: 1,
    };
    return () => {
      activeCompositionOperation.current = null;
    };
  }, []);
  const actions = useChatActions({
    activeCompositionOperation,
    asset,
    canLoadProtectedChat: true,
    chatAuthorityLocked: f.locked,
    chatWriteAuthority: !f.locked,
    conversationId: 9301,
    deliveryUncertain: !!uncertain,
    hasSendableMessage: canSendMessage(text, !!asset),
    isFetchingEarlierMessages: false,
    lockChatAuthority: vi.fn(),
    messages: { refetch: f.refetch },
    notify: f.notify,
    sendFlight,
    setAsset,
    setSendingMedia,
    setText,
    setUncertainDeliveryOperation: setUncertain,
    text,
    transcriptAnchor,
    scroll,
    upload: { mutateAsync: f.upload },
    uploadedMediaUrl,
    user: { id: f.actor },
    writeActor,
    utils: {
      client: {
        social: {
          reconcileOperation: { mutate: f.reconcile },
          sendMessageOperation: { mutate: f.send },
        },
      },
      social: {
        conversations: { invalidate: f.invalidate },
        conversationsPage: { invalidate: f.invalidate },
      },
    },
  } as unknown as Parameters<typeof useChatActions>[0]);
  useLayoutEffect(() => {
    latestActions = actions;
  }, [actions]);
  return createElement(ChatComposerArea, {
    ...actions,
    asset: asset as never,
    chatAuthorityLocked: f.locked,
    chatWriteAuthority: !f.locked,
    deliveryUncertain: !!uncertain,
    insets: { top: 0, left: 0, right: 0, bottom: 20 },
    send: { isPending: false } as never,
    sendDisabled: f.locked || sendingMedia || !canSendMessage(text, !!asset),
    sendingMedia,
    changeChatText: setText,
    text,
    typingCount: 0,
  });
}
const app = () => createElement(Probe, { key: f.actor });
async function open() {
  const tree = await renderTree(app());
  trees.push(tree);
  return tree;
}
const editor = (tree: ReactTestRenderer) => byType(tree, "TextInput")[0];
const feedback = (tree: ReactTestRenderer) =>
  byType(tree, "StatusMessage")
    .map((node) => node.props.message)
    .join(" ");
const receipt = (input: { clientMessageId: string }) => ({
  receipt: {
    kind: "message",
    operationId: input.clientMessageId,
    status: "committed",
    entityId: 9401,
  },
});
const delay = <T,>(result: T) =>
  new Promise<T>((resolve) => setTimeout(() => resolve(result), 3000));
beforeEach(() => {
  f.actor = 9101;
  f.locked = false;
  f.attached = false;
  f.send.mockReset().mockImplementation(async (input) => receipt(input));
  f.base64.mockReset().mockResolvedValue("synthetic-base64");
  f.upload
    .mockReset()
    .mockResolvedValue({ url: "https://example.test/private-owned.jpg" });
  f.reconcile.mockReset().mockImplementation(async (input) => ({
    kind: "message",
    operationId: input.clientMessageId,
    status: "absent",
    entityId: null,
  }));
  f.enqueue.mockClear();
  f.notify.mockClear();
  f.refetch.mockClear();
  f.invalidate.mockClear();
  setLocale("en");
});
afterEach(async () => {
  for (const tree of trees.splice(0)) await act(async () => tree.unmount());
  vi.useRealTimers();
  setLocale("en");
});

describe("D3 multiline and send feedback (real actions/receipt controller/actor fence; host/media/transport doubles)", () => {
  it("keeps a 1000-character three-paragraph draft editable; Return is newline, not submit", async () => {
    const tree = await open();
    const draft = `${"a".repeat(330)}\n\n${"b".repeat(330)}\n\n${"c".repeat(336)}`;
    expect(draft.length).toBe(1000);
    await typeText(editor(tree), draft);
    expect(editor(tree).props.value).toBe(draft);
    expect(editor(tree).props).toMatchObject({
      multiline: true,
      submitBehavior: "newline",
      returnKeyType: "default",
      maxLength: 10000,
      editable: true,
    });
    expect(editor(tree).props.onSubmitEditing).toBeUndefined();
    await act(async () =>
      editor(tree).props.onContentSizeChange({
        nativeEvent: { contentSize: { height: 90 } },
      }),
    );
    expect(editor(tree).props.style.height).toBe(90);
    expect(editor(tree).props.scrollEnabled).toBe(false);
    await act(async () =>
      editor(tree).props.onContentSizeChange({
        nativeEvent: { contentSize: { height: 720 } },
      }),
    );
    expect(editor(tree).props.style.height).toBe(CHAT_EDITOR_MAX_HEIGHT);
    expect(editor(tree).props.scrollEnabled).toBe(true);
    expect(editor(tree).props.value).toBe(draft);
    expect(byType(tree, "Button")[0].props.title).toBe("Send");
    expect(f.send).not.toHaveBeenCalled();
    // Direct editing represents the newline generated by Return in the native/web host.
    await typeText(editor(tree), `${draft}\n`);
    expect(editor(tree).props.value).toBe(`${draft}\n`);
    expect(f.send).not.toHaveBeenCalled();
  });
  it.each(["Sending…", "Preparing attachment…", "Uploading…"])(
    "a three-second operation shows %s within the first render and blocks duplicates while retaining the draft",
    async (stage) => {
      vi.useFakeTimers();
      if (stage !== "Sending…") f.attached = true;
      if (stage === "Sending…")
        f.send.mockImplementation((input) => delay(receipt(input)));
      if (stage === "Preparing attachment…")
        f.base64.mockImplementation(() => delay("synthetic-base64"));
      if (stage === "Uploading…")
        f.upload.mockImplementation(() =>
          delay({ url: "https://example.test/private-owned.jpg" }),
        );
      const tree = await open();
      await typeText(editor(tree), "Retained draft");
      const started = Date.now();
      await act(async () => {
        void latestActions.sendMessage();
      });
      await flush();
      expect(feedback(tree)).toContain(stage);
      expect(Date.now() - started).toBeLessThanOrEqual(500);
      expect(editor(tree).props.value).toBe("Retained draft");
      expect(editor(tree).props.editable).toBe(false);
      expect(byType(tree, "Button")[0].props.loading).toBe(true);
      expect(byType(tree, "Button")[0].props.disabled).toBe(true);
      expect(byType(tree, "QueueTextButton")[0].props.disabled).toBe(true);
      await act(async () => {
        void latestActions.sendMessage();
      });
      await expect(latestActions.queueMessage()).rejects.toThrow(
        "Text queue is unavailable",
      );
      await act(async () => {
        await vi.advanceTimersByTimeAsync(2999);
      });
      expect(editor(tree).props.value).toBe("Retained draft");
      expect(feedback(tree)).not.toMatch(/\d+%/);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1);
      });
      expect(f.send).toHaveBeenCalledOnce();
      expect(f.enqueue).not.toHaveBeenCalled();
      expect(editor(tree).props.value).toBe("");
      expect(feedback(tree)).toBe("");
    },
  );
  it("preparation failure retains the caption and owned attachment for retry", async () => {
    f.attached = true;
    f.base64.mockRejectedValueOnce(new Error("synthetic read failure"));
    const tree = await open();
    await typeText(editor(tree), "My caption");
    await act(async () => latestActions.sendMessage());
    expect(editor(tree).props.value).toBe("My caption");
    expect(byType(tree, "Image")[0].props.source.uri).toBe(
      "file:///synthetic-owned.jpg",
    );
    expect(editor(tree).props.editable).toBe(true);
    expect(f.send).not.toHaveBeenCalled();
    expect(f.notify).toHaveBeenCalledWith(
      "We couldn’t prepare this attachment. Try again when you’re ready.",
      "error",
    );
  });
  it("upload failure retains caption/media and does not create an operation or fake success", async () => {
    f.attached = true;
    f.upload.mockRejectedValueOnce(new Error("synthetic upload failure"));
    const tree = await open();
    await typeText(editor(tree), "My caption");
    await act(async () => latestActions.sendMessage());
    expect(editor(tree).props.value).toBe("My caption");
    expect(byType(tree, "Image")).toHaveLength(1);
    expect(f.reconcile).not.toHaveBeenCalled();
    expect(f.send).not.toHaveBeenCalled();
    expect(byType(tree, "Button")[0].props.loading).toBe(false);
  });
  it("ambiguous message retry keeps the same immutable ID/payload and reuses its original upload", async () => {
    f.attached = true;
    f.send.mockRejectedValueOnce(new Error("response lost"));
    const tree = await open();
    await typeText(editor(tree), "  hello\n\nagain  ");
    await act(async () => latestActions.sendMessage());
    expect(editor(tree).props.value).toBe("  hello\n\nagain  ");
    expect(editor(tree).props.editable).toBe(false);
    expect(feedback(tree)).toContain("Delivery is unconfirmed");
    expect(
      byProp(tree, "accessibilityLabel", "Retry message delivery")[0].props
        .title,
    ).toBe("Retry");
    await act(async () => latestActions.sendMessage());
    expect(f.send).toHaveBeenCalledTimes(2);
    expect(f.send.mock.calls[1][0]).toEqual(f.send.mock.calls[0][0]);
    expect(f.send.mock.calls[0][0]).toMatchObject({
      text: "hello\n\nagain",
      conversationId: 9301,
      viewerScope: 9101,
    });
    expect(f.upload).toHaveBeenCalledOnce();
    expect(f.base64).toHaveBeenCalledOnce();
    expect(editor(tree).props.value).toBe("");
  });
  it("a replacement actor cannot adopt a late send or its draft/notification", async () => {
    let complete!: (result: ReturnType<typeof receipt>) => void;
    f.send.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          complete = resolve;
        }),
    );
    const tree = await open();
    await typeText(editor(tree), "A draft");
    await act(async () => {
      void latestActions.sendMessage();
    });
    f.actor = 9102;
    await rerender(tree, app());
    await typeText(editor(tree), "B draft");
    await act(async () => complete(receipt(f.send.mock.calls[0][0])));
    expect(editor(tree).props.value).toBe("B draft");
    expect(f.refetch).not.toHaveBeenCalled();
    expect(f.notify).not.toHaveBeenCalled();
  });
  it("locale changes preserve a pending draft and operation while translating feedback", async () => {
    let complete!: (result: ReturnType<typeof receipt>) => void;
    f.send.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          complete = resolve;
        }),
    );
    const tree = await open();
    await typeText(editor(tree), "Unchanged author text");
    await act(async () => {
      void latestActions.sendMessage();
    });
    await act(async () => setLocale("es"));
    await rerender(tree, app());
    expect(feedback(tree)).toContain("Enviando…");
    expect(editor(tree).props.value).toBe("Unchanged author text");
    expect(f.send).toHaveBeenCalledOnce();
    await act(async () => complete(receipt(f.send.mock.calls[0][0])));
    expect(editor(tree).props.value).toBe("");
  });
  it("denied chat hides attachments/editor/feedback and blocks fresh send and queue", async () => {
    f.attached = true;
    const tree = await open();
    await typeText(editor(tree), "Private draft");
    f.locked = true;
    await rerender(tree, app());
    expect(byType(tree, "TextInput")).toHaveLength(0);
    expect(byType(tree, "Image")).toHaveLength(0);
    expect(feedback(tree)).toBe("");
    await act(async () => latestActions.sendMessage());
    await expect(latestActions.queueMessage()).rejects.toThrow();
    expect(f.send).not.toHaveBeenCalled();
    expect(f.enqueue).not.toHaveBeenCalled();
    // Existing R3 denied receipt-only completion remains feature-owner scope, not this harness.
  });
});

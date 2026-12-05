import { createElement, useEffect, useRef, useState } from "react";
import { act, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { onlineManager } from "@tanstack/react-query";
import { renderTree, flush } from "./helpers/render-tree";
import type { Post } from "../shared/social";
import type { WriteReceipt } from "../shared/write-operations";
import { createRemediation11CommentOperationInstance } from "../lib/comment-authority";
import {
  createBatch1OperationGuard,
  type Batch1OperationScope,
} from "../lib/batch1-mutation-feedback";
import { createPostPublishAttemptTracker } from "../lib/post-publish-attempt";
const f = vi.hoisted(() => ({
  actorId: 7,
  generation: 1,
  storageFail: false,
  responseLost: false,
  writes: new Map<number, string>(),
  receipts: new Map<string, WriteReceipt>(),
  send: vi.fn(),
  reconcile: vi.fn(),
  notify: vi.fn(),
  back: vi.fn(),
}));
vi.mock("../lib/credential-admission", () => ({
  credentialAdmission: {
    getSnapshot: () => ({
      generation: f.generation,
      admitted: true,
      hydrated: true,
    }),
    isGenerationAdmitted: (value: number) => value === f.generation,
    subscribe: () => () => undefined,
  },
}));
vi.mock("../hooks/use-foreground-state", () => ({
  useForegroundState: () => true,
}));
vi.mock("../lib/write-operation-id", () => ({
  createSecureWriteOperationId: () => "operation-composer-00001",
}));
vi.mock("../lib/text-outbox-storage", () => ({
  createPlatformTextOutboxStorage: async () => ({
    durability: "native-secure-store",
    read: async (id: number) => f.writes.get(id) ?? null,
    write: async (id: number, value: string) => {
      if (f.storageFail) throw new Error("locked");
      f.writes.set(id, value);
    },
    clear: async (id: number) => {
      f.writes.delete(id);
    },
  }),
}));
vi.mock("@/hooks/circles-context", () => ({
  useCircles: () => ({ authState: "authenticated", user: { id: f.actorId } }),
}));
vi.mock("../components/text-outbox-controls", () => ({
  TextOutboxLauncher: () => null,
}));
vi.mock("@/lib/source-query-invalidation", () => ({
  invalidatePostFeeds: async () => undefined,
  invalidateModerationViews: async () => undefined,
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
    commentsPage: { invalidate: vi.fn() },
    feedPage: { invalidate: vi.fn() },
  },
};
vi.mock("@/lib/trpc", () => ({
  trpc: {
    useUtils: () => utils,
    social: {
      report: { useMutation: () => ({ mutate: vi.fn(), isPending: false }) },
      deletePost: {
        useMutation: () => ({ mutate: vi.fn(), isPending: false }),
      },
    },
  },
}));
const { TextOutboxProvider, useTextOutbox } =
  await import("../hooks/text-outbox-context");
const { usePostCardActions } =
  await import("../hooks/post-card/use-post-card-actions");
const { useCreateTextQueue } =
  await import("../hooks/create/use-create-text-queue");
const { invalidateTextOutboxes } = await import("../lib/text-outbox");
let actions: ReturnType<typeof usePostCardActions>;
let postQueue: ReturnType<typeof useCreateTextQueue>;
let box: ReturnType<typeof useTextOutbox>;
let draft = "";
let setDraft: (value: string) => void;
let uncertain = false;
let tree: ReactTestRenderer | undefined;
const post = {
  id: 44,
  author: { id: 8 },
  text: "post",
  circleId: null,
} as Post;
function Probe() {
  const [text, setText] = useState("");
  const [postUncertain, setPostUncertain] = useState(false);
  const [instance] = useState(createRemediation11CommentOperationInstance);
  const [submitter] = useState(createBatch1OperationGuard);
  const [postAttempt] = useState(createPostPublishAttemptTracker);
  const scopeRef = useRef<Batch1OperationScope | null>(null);
  useEffect(() => {
    const identity = instance.createIdentity(f.actorId, "post:44");
    const scope = instance.activate(identity);
    scopeRef.current = scope;
    return () => {
      instance.deactivate(scope);
      scopeRef.current = null;
    };
  }, [instance]);
  const comments = {
    data: { pages: [{ items: [], nextCursor: null }] },
    refetch: vi.fn(),
    isFetchedAfterMount: true,
    isFetching: false,
    isError: false,
  };
  const comment = usePostCardActions({
    commentOperationInstance: instance,
    commentOperationScopeRef: scopeRef,
    commentSubmitter: submitter,
    commentText: text,
    notify: f.notify,
    post,
    requireAuth: (run?: () => void) => {
      run?.();
      return true;
    },
    setCommentText: setText,
    setMenu: () => undefined,
    setPendingComment: () => undefined,
    sourceScope: `${f.actorId}:44`,
    user: { id: f.actorId } as never,
    utils,
    actionsAvailable: true,
    comments,
    commentsAuthorityLost: false,
    isCurrentSource: () => true,
    setCommentAuthority: () => undefined,
  } as unknown as Parameters<typeof usePostCardActions>[0]);
  const queuedPost = useCreateTextQueue({
    mode: "post",
    text,
    asset: null,
    circleId: 12,
    user: { id: f.actorId },
    scopeRef,
    publishGuard: submitter,
    publishScopeIsCurrent: (scope: Batch1OperationScope) =>
      instance.isCurrent(scope),
    postAttempt,
    setPublishUncertain: setPostUncertain,
    setPublishError: () => undefined,
    setDraftText: setText,
    setTextEdited: () => undefined,
    markDraftCompleted: () => undefined,
    router: { back: f.back },
    notify: f.notify,
  } as unknown as Parameters<typeof useCreateTextQueue>[0]);
  const outbox = useTextOutbox();
  useEffect(() => {
    actions = comment;
    postQueue = queuedPost;
    box = outbox;
    draft = text;
    setDraft = setText;
    uncertain = postUncertain;
  }, [comment, queuedPost, outbox, text, postUncertain, setText]);
  return null;
}
const app = () => createElement(TextOutboxProvider, null, createElement(Probe));
async function settle() {
  for (let i = 0; i < 8; i++) await flush();
}
beforeEach(() => {
  onlineManager.setOnline(false);
  f.actorId = 7;
  f.generation = 1;
  f.storageFail = false;
  f.responseLost = false;
  f.writes.clear();
  f.receipts.clear();
  f.send.mockReset();
  f.reconcile.mockReset();
  f.back.mockClear();
  f.notify.mockClear();
  f.reconcile.mockImplementation(async (input) => {
    const id = input.clientCommentId ?? input.clientPublishId;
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
    const id = input.clientCommentId ?? input.clientPublishId;
    const receipt: WriteReceipt = {
      kind: input.clientCommentId ? "comment" : "post",
      operationId: id,
      status: "committed",
      entityId: 99,
    };
    f.receipts.set(id, receipt);
    if (f.responseLost) {
      f.responseLost = false;
      throw new Error("acknowledgement lost");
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
  onlineManager.setOnline(true);
});
describe("mounted text Moment/comment producers (actor/storage/API doubles)", () => {
  it("queues an explicit Moment for its original circle and replays only after reconnect", async () => {
    tree = await renderTree(app());
    await settle();
    await act(async () => setDraft(" hello circle "));
    await act(async () => postQueue.queuePost());
    await settle();
    expect(draft).toBe("");
    expect(f.back).toHaveBeenCalledOnce();
    expect(box!.items[0]).toMatchObject({
      kind: "post",
      text: "hello circle",
      circleId: 12,
    });
    expect(f.send).not.toHaveBeenCalled();
    await act(async () => onlineManager.setOnline(true));
    await settle();
    expect(f.send.mock.calls[0]![0]).toMatchObject({
      circleId: 12,
      text: "hello circle",
      viewerScope: 7,
    });
  });
  it("keeps a Moment draft and operation locked after durable-storage failure", async () => {
    tree = await renderTree(app());
    await settle();
    await act(async () => setDraft("hello"));
    f.storageFail = true;
    await act(async () => {
      await expect(postQueue.queuePost()).rejects.toThrow("storage");
    });
    await settle();
    expect(draft).toBe("hello");
    expect(uncertain).toBe(true);
    expect(f.back).not.toHaveBeenCalled();
    f.storageFail = false;
    await act(async () => postQueue.queuePost());
    await settle();
    expect(box!.items[0]!.operationId).toBe("operation-composer-00001");
  });
  it("queues a comment with its original post parent and does not auto-send an ordinary draft", async () => {
    tree = await renderTree(app());
    await settle();
    await act(async () => setDraft("hello comment"));
    expect(f.send).not.toHaveBeenCalled();
    await act(async () => actions.queueComment());
    await settle();
    expect(draft).toBe("");
    expect(box!.items[0]).toMatchObject({
      kind: "comment",
      text: "hello comment",
      postId: 44,
    });
  });
  it("retains an ambiguous comment's original receipt through explicit queue transfer", async () => {
    onlineManager.setOnline(true);
    tree = await renderTree(app());
    await settle();
    await act(async () => setDraft("hello comment"));
    f.responseLost = true;
    await act(async () => actions.submitComment());
    await settle();
    expect(draft).toBe("hello comment");
    expect(actions.commentUncertain).toBe(true);
    onlineManager.setOnline(false);
    await act(async () => actions.queueComment());
    await settle();
    await act(async () => onlineManager.setOnline(true));
    await settle();
    expect(f.send).toHaveBeenCalledOnce();
    expect(box!.items).toEqual([]);
  });
});

vi.mock("../components/safety-actions", () => ({
  confirmAction: async () => true,
}));

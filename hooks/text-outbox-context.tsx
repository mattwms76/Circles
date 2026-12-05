import { offlineText } from "../lib/text-outbox-copy";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { onlineManager } from "@tanstack/react-query";
import { trpc } from "@/lib/trpc";
import { useCircles } from "@/hooks/circles-context";
import {
  createTextOutbox,
  registerTextOutboxActorCleanup,
  OutboxBoundaryError,
  type TextOutboxItem,
  type TextOutboxPayload,
} from "../lib/text-outbox";
import { createPlatformTextOutboxStorage } from "../lib/text-outbox-storage";
import { createTextReplayAdapter } from "../lib/receipt-write-client";
import { useWriteActor } from "./use-write-actor";
import { useForegroundState } from "./use-foreground-state";
import { TextOutboxLauncher } from "../components/text-outbox-controls";

type Box = ReturnType<typeof createTextOutbox>;
export type TextOutboxContextValue = {
  items: readonly TextOutboxItem[];
  ready: boolean;
  busy: boolean;
  error: string | null;
  durability: Box["durability"] | null;
  enqueue(operationId: string, payload: TextOutboxPayload): Promise<void>;
  replay(): Promise<void>;
  retry(operationId: string): Promise<void>;
  discard(operationId: string): Promise<void>;
  retryStorage(): void;
};
const Context = createContext<TextOutboxContextValue | null>(null);
export const useTextOutbox = () => useContext(Context);

/** Actor-keyed app lifetime, not screen lifetime. Only explicitly queued text is ever replayed. */
export function TextOutboxProvider({ children }: { children: ReactNode }) {
  const { user, authState, realtimeStreamHealthy } = useCircles();
  const actorId = authState === "authenticated" ? user?.id : undefined;
  const fence = useWriteActor(actorId);
  const utils = trpc.useUtils();
  const adapter = useMemo(
    () => createTextReplayAdapter(utils.client.social),
    [utils],
  );
  const foreground = useForegroundState();
  const [state, setState] = useState<{
    box: Box | null;
    items: readonly TextOutboxItem[];
    error: string | null;
    actorId: number | undefined;
    generation: number;
  }>({ box: null, items: [], error: null, actorId: undefined, generation: -1 });
  const [storageAttempt, setStorageAttempt] = useState(0);
  useEffect(() => {
    const actor = fence.capture();
    if (!actor) return;
    let disposed = false;
    let box: Box | null = null;
    const owns = () => !disposed && fence.isCurrent(actor);
    const detachCleanup = registerTextOutboxActorCleanup(
      actor.actorId,
      createPlatformTextOutboxStorage,
    );
    void createPlatformTextOutboxStorage()
      .then(async (storage) => {
        if (!owns()) return;
        box = createTextOutbox({
          actor,
          currentActor: () => (owns() ? actor : null),
          storage,
          onChange: (items) => {
            if (owns())
              setState({
                box,
                items,
                error: null,
                actorId: actor.actorId,
                generation: actor.credentialGeneration,
              });
          },
          onSettled: (item) => {
            if (!owns()) return;
            if (item.kind === "message") {
              void utils.social.messages.invalidate({
                conversationId: item.conversationId,
                viewerScope: actor.actorId,
              });
              void utils.social.conversationsPage.invalidate({
                viewerScope: actor.actorId,
              });
            } else {
              if (item.kind === "comment")
                void utils.social.commentsPage.invalidate({
                  postId: item.postId,
                  viewerScope: actor.actorId,
                });
              void utils.social.feedPage.invalidate();
            }
          },
        });
        const items = await box.list();
        if (owns())
          setState({
            box,
            items,
            error: null,
            actorId: actor.actorId,
            generation: actor.credentialGeneration,
          });
      })
      .catch(() => {
        if (owns())
          setState({
            box,
            items: [],
            error: offlineText("storageUnavailable"),
            actorId: actor.actorId,
            generation: actor.credentialGeneration,
          });
      });
    return () => {
      disposed = true;
      box?.detach();
      detachCleanup();
    };
  }, [
    actorId,
    fence.admitted,
    fence.generation,
    fence.capture,
    fence.isCurrent,
    fence,
    utils,
    storageAttempt,
  ]);
  const owned =
    actorId === state.actorId &&
    fence.generation === state.generation &&
    fence.admitted;
  const box = owned ? state.box : null;
  const replay = useCallback((): Promise<void> => {
    if (!box || !foreground || !onlineManager.isOnline())
      return Promise.resolve();
    const actor = fence.capture();
    if (!actor) return Promise.resolve();
    return box
      .replay(adapter)
      .then(() => undefined)
      .catch((error) => {
        if (fence.isCurrent(actor) && !(error instanceof OutboxBoundaryError))
          setState((value) => ({
            ...value,
            error: offlineText("replayFailed"),
          }));
      });
  }, [box, foreground, adapter, fence]);
  useEffect(() => {
    if (!box || !foreground) return;
    void replay();
    const stop = onlineManager.subscribe((online) => {
      if (online) void replay();
    });
    // Native SSE reconnection is an additional reachability hint. The bounded backstop
    // reconciles only the explicit queue, never ordinary composer drafts or typing.
    const timer = setInterval(() => void replay(), 15_000);
    return () => {
      stop();
      clearInterval(timer);
    };
  }, [box, foreground, realtimeStreamHealthy, replay]);
  const value: TextOutboxContextValue = {
    items: owned ? state.items : [],
    ready: !!box && !state.error,
    busy: owned && state.items.some((item) => item.status === "pending"),
    error: owned ? state.error : null,
    durability: box?.durability ?? null,
    async enqueue(operationId, payload) {
      if (!box) throw new Error("Durable offline storage is not ready");
      await box.enqueue(operationId, payload);
      void replay();
    },
    replay,
    retryStorage() {
      setStorageAttempt((value) => value + 1);
    },
    async retry(operationId) {
      if (!box) throw new OutboxBoundaryError();
      await box.retry(operationId);
      await replay();
    },
    async discard(operationId) {
      if (!box) throw new OutboxBoundaryError();
      await box.discard(operationId);
    },
  };
  return (
    <Context.Provider value={value}>
      {children}
      {actorId && <TextOutboxLauncher />}
    </Context.Provider>
  );
}

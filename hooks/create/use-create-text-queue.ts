import { offlineText } from "../../lib/text-outbox-copy";
import { useTextOutbox } from "../text-outbox-context";
import { useWriteActor } from "../use-write-actor";
import { createSecureWriteOperationId } from "../../lib/write-operation-id";
import { textPayloadOf } from "../../lib/receipt-write-client";
import type { useCreateBase } from "./use-create-base";
import type { useCreateLifecycle } from "./use-create-lifecycle";
import type { useCreateGuards } from "./use-create-guards";

export function useCreateTextQueue(
  ctx: ReturnType<typeof useCreateBase> &
    ReturnType<typeof useCreateLifecycle> &
    ReturnType<typeof useCreateGuards>,
) {
  const {
    mode,
    text,
    asset,
    circleId,
    user,
    scopeRef,
    publishGuard,
    publishScopeIsCurrent,
    postAttempt,
    setPublishUncertain,
    setPublishError,
    setDraftText,
    setTextEdited,
    markDraftCompleted,
    router,
    notify,
  } = ctx;
  const box = useTextOutbox();
  const fence = useWriteActor(user?.id);
  async function queuePost() {
    const actor = fence.capture();
    const scope = scopeRef.current;
    if (
      !box ||
      !actor ||
      !scope ||
      !publishScopeIsCurrent(scope) ||
      mode !== "post" ||
      asset ||
      publishGuard.isActive(scope)
    )
      throw new Error("Only an owned text moment can be queued");
    if (!text.trim() || text.trim().length > 5_000)
      throw new Error("Queued text must be within 5,000 characters");
    await publishGuard.run(scope, async () => {
      const current = () =>
        fence.isCurrent(actor) && publishScopeIsCurrent(scope);
      const attempt =
        postAttempt.current() ??
        postAttempt.prepare(
          {
            text: text.trim(),
            mediaType: "text",
            ...(circleId ? { circleId } : {}),
          },
          createSecureWriteOperationId,
        );
      // Storage acknowledgement is the only transfer of ownership from composer to queue.
      try {
        await box.enqueue(
          attempt.clientPublishId,
          textPayloadOf({ kind: "post", ...attempt }),
        );
        if (!current()) return;
        postAttempt.clear();
        setPublishUncertain(false);
        setPublishError(null);
        setDraftText("");
        setTextEdited(true);
        notify(offlineText("postQueued"), "success");
        markDraftCompleted();
        router.back();
      } catch (error) {
        if (current()) {
          postAttempt.markSubmitted();
          setPublishUncertain(true);
          setPublishError({ scope, message: offlineText("originalKept") });
        }
        throw error;
      }
    });
  }
  return { queuePost };
}

import { z } from "zod";
import { protectedProcedure } from "./_core/trpc";
import { apiError } from "./api-error";
import {
  clientPublishId,
  createPostInput,
  id,
  sendMessageInput,
  shortText,
} from "./social-router-inputs";
import { createPostOperation } from "./social-posts";
import { createCommentOperation } from "./social-comments";
import { sendMessageOperation } from "./social-messages-thread";
import { reconcileSocialWrite } from "./social-write-receipts";

export const commentOperationInput = z.object({
  postId: id,
  text: shortText,
  clientCommentId: clientPublishId,
  viewerScope: id.optional(),
});
export const postOperationInput = createPostInput.and(
  z.object({ clientPublishId, viewerScope: id.optional() }),
);
export const messageOperationInput = sendMessageInput.and(
  z.object({ clientMessageId: clientPublishId, viewerScope: id.optional() }),
);
export const reconcileOperationInput = z.union([
  postOperationInput.and(z.object({ kind: z.literal("post") })),
  commentOperationInput.extend({ kind: z.literal("comment") }),
  messageOperationInput.and(z.object({ kind: z.literal("message") })),
]);
function assertAffinity(actorId: number, viewerScope?: number): void {
  if (viewerScope !== undefined && viewerScope !== actorId)
    apiError("FORBIDDEN", "Write operation unavailable");
}
/** No age middleware before receipt resolution. Services enforce fresh social authority only for new writes. */
export const socialWriteProcedures = {
  reconcileOperation: protectedProcedure
    .input(reconcileOperationInput)
    .mutation(({ ctx, input }) => {
      assertAffinity(ctx.user.id, input.viewerScope);
      return reconcileSocialWrite(ctx.user.id, input);
    }),
  publishOperation: protectedProcedure
    .input(postOperationInput)
    .mutation(({ ctx, input }) => {
      assertAffinity(ctx.user.id, input.viewerScope);
      return createPostOperation(ctx.user.id, input);
    }),
  commentOperation: protectedProcedure
    .input(commentOperationInput)
    .mutation(({ ctx, input }) => {
      assertAffinity(ctx.user.id, input.viewerScope);
      return createCommentOperation(
        ctx.user.id,
        input.postId,
        input.text,
        input.clientCommentId,
      );
    }),
  sendMessageOperation: protectedProcedure
    .input(messageOperationInput)
    .mutation(({ ctx, input }) => {
      assertAffinity(ctx.user.id, input.viewerScope);
      return sendMessageOperation(ctx.user.id, input.conversationId, input);
    }),
};

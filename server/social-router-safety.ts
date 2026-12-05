import { assertViewerScope } from "./api-error";
import { z } from "zod";
import { spaceProcedure } from "./age-gate";
import { deleteComment, deleteMessage } from "./content-removal";
import {
  blockUser,
  listBlockedUsers,
  listIncomingMessageRequests,
  listMutedUsers,
  muteUser,
  respondToMessageRequest,
  unblockUser,
  unmuteUser,
} from "./dm-safety-service";
import { openDirect } from "./social-service";

import { id } from "./social-router-inputs";

/** Comment and message removal, blocks, mutes and message requests. */
export const socialSafetyProcedures = {
  /** Soft delete: authors (and circle moderators) remove comments; the row is kept as evidence. */
  deleteComment: spaceProcedure
    .input(z.object({ commentId: id, viewerScope: id.optional() }).strict())
    .mutation(({ ctx, input }) => {
      if (input.viewerScope !== undefined)
        assertViewerScope(ctx.user.id, input.viewerScope);
      return deleteComment(ctx.user.id, input.commentId);
    }),

  deleteMessage: spaceProcedure
    .input(z.object({ messageId: id, viewerScope: id.optional() }).strict())
    .mutation(({ ctx, input }) => {
      if (input.viewerScope !== undefined)
        assertViewerScope(ctx.user.id, input.viewerScope);
      return deleteMessage(ctx.user.id, input.messageId);
    }),

  /** Hide someone everywhere and stop DMs, requests and follows both ways. */
  block: spaceProcedure
    .input(z.object({ userId: id }))
    .mutation(({ ctx, input }) => blockUser(ctx.user.id, input.userId)),

  unblock: spaceProcedure
    .input(z.object({ userId: id }))
    .mutation(({ ctx, input }) => unblockUser(ctx.user.id, input.userId)),

  /** Silent, one-way: hides their posts and comments from you and stops their message alerts. */
  mute: spaceProcedure
    .input(z.object({ userId: id }))
    .mutation(({ ctx, input }) => muteUser(ctx.user.id, input.userId)),

  unmute: spaceProcedure
    .input(z.object({ userId: id }))
    .mutation(({ ctx, input }) => unmuteUser(ctx.user.id, input.userId)),

  mutedUsers: spaceProcedure.query(({ ctx }) => listMutedUsers(ctx.user.id)),

  blockedUsers: spaceProcedure.query(({ ctx }) =>
    listBlockedUsers(ctx.user.id),
  ),

  /** Pending first-contact requests waiting for this user's answer. */
  messageRequests: spaceProcedure.query(({ ctx }) =>
    listIncomingMessageRequests(ctx.user.id),
  ),

  respondMessageRequest: spaceProcedure
    .input(z.object({ requestId: id, accept: z.boolean() }))
    .mutation(async ({ ctx, input }) => {
      const result = await respondToMessageRequest(
        ctx.user.id,
        input.requestId,
        input.accept,
      );
      if (result.status !== "accepted") return { status: result.status };
      const conversation = await openDirect(ctx.user.id, result.senderId);
      return { status: result.status, conversationId: conversation.id };
    }),
};

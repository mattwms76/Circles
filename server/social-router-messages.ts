import { z } from "zod";
import type { Conversation, Message } from "../shared/social";
import { spaceProcedure } from "./age-gate";
import { protectedProcedure } from "./_core/trpc";
import { apiError } from "./api-error";
import {
  broadcastTyping,
  listConversations,
  listConversationsPage,
  listMessages,
  markConversationRead,
  openCircleChat,
  openDirect,
  sendMessage,
} from "./social-service";

import {
  conversationsInput,
  conversationsPageInput,
  id,
  markReadInput,
  messagesInput,
  sendMessageInput,
} from "./social-router-inputs";

/** Conversations, direct and circle chats, messages, typing and read receipts. */
export const socialMessageProcedures = {
  conversations: spaceProcedure
    .input(conversationsInput)
    .query(({ ctx, input }): Promise<Conversation[]> => {
      if (
        input.viewerScope !== undefined &&
        input.viewerScope !== ctx.user.id
      ) {
        apiError(
          "FORBIDDEN",
          "You are not allowed to access these conversations",
        );
      }
      return listConversations(ctx.user.id, input.conversationId);
    }),

  conversationsPage: spaceProcedure
    .input(conversationsPageInput)
    .query(({ ctx, input }) => {
      if (input.viewerScope !== undefined && input.viewerScope !== ctx.user.id)
        apiError(
          "FORBIDDEN",
          "You are not allowed to access these conversations",
        );
      return listConversationsPage(ctx.user.id, input);
    }),

  openDirect: spaceProcedure
    .input(z.object({ userId: id }))
    .mutation(({ ctx, input }) => openDirect(ctx.user.id, input.userId)),

  openCircleChat: spaceProcedure
    .input(z.object({ circleId: id }))
    .mutation(({ ctx, input }) => openCircleChat(ctx.user.id, input.circleId)),

  messages: spaceProcedure
    .input(messagesInput)
    .query(({ ctx, input }): Promise<Message[]> => {
      if (input.viewerScope !== undefined && input.viewerScope !== ctx.user.id)
        apiError("FORBIDDEN", "Conversation unavailable");
      return listMessages(ctx.user.id, input.conversationId, {
        cursor: input.cursor,
        limit: input.limit,
      });
    }),

  sendMessage: protectedProcedure
    .input(sendMessageInput)
    .mutation(({ ctx, input }): Promise<Message> =>
      sendMessage(ctx.user.id, input.conversationId, {
        text: input.text,
        media: input.media,
        clientMessageId: input.clientMessageId,
      }),
    ),

  /** Ephemeral: "is composing" for the other participants. Never stored, no draft text. */
  typing: spaceProcedure
    .input(z.object({ conversationId: id, viewerScope: id.optional() }))
    .mutation(({ ctx, input }) => {
      if (input.viewerScope !== undefined && input.viewerScope !== ctx.user.id)
        apiError("FORBIDDEN", "Conversation unavailable");
      return broadcastTyping(ctx.user.id, input.conversationId);
    }),

  markRead: spaceProcedure.input(markReadInput).mutation(({ ctx, input }) => {
    if (input.viewerScope !== undefined && input.viewerScope !== ctx.user.id)
      apiError("FORBIDDEN", "Conversation unavailable");
    return markConversationRead(
      ctx.user.id,
      input.conversationId,
      input.throughMessageId,
    );
  }),
};

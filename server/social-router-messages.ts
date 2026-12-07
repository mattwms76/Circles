import { z } from "zod";
import type { Conversation, Message } from "../shared/social";
import { spaceProcedure } from "./age-gate";
import { apiError } from "./api-error";
import { setConversationMute } from "./conversation-mutes";
import { setMessageReaction } from "./message-extras";
import {
  broadcastTyping,
  listConversations,
  listConversationsPage,
  listMessages,
  markConversationRead,
  openCircleChat,
  openDirect,
  searchMessages,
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
    .query(({ ctx, input }): Promise<Message[]> =>
      listMessages(ctx.user.id, input.conversationId, {
        cursor: input.cursor,
        limit: input.limit,
      }),
    ),

  sendMessage: spaceProcedure
    .input(sendMessageInput)
    .mutation(({ ctx, input }): Promise<Message> =>
      sendMessage(ctx.user.id, input.conversationId, {
        text: input.text,
        media: input.media,
        clientMessageId: input.clientMessageId,
        replyToMessageId: input.replyToMessageId,
      }),
    ),

  /** Ephemeral: "is composing" for the other participants. Never stored, no draft text. */
  typing: spaceProcedure
    .input(z.object({ conversationId: id }))
    .mutation(({ ctx, input }) =>
      broadcastTyping(ctx.user.id, input.conversationId),
    ),

  /** Messages in one conversation that contain the search text, newest first. */
  searchMessages: spaceProcedure
    .input(
      z.object({
        conversationId: id,
        query: z.string().trim().min(1).max(120),
        limit: z.number().int().positive().max(50).default(30),
      }),
    )
    .query(({ ctx, input }): Promise<Message[]> =>
      searchMessages(
        ctx.user.id,
        input.conversationId,
        input.query,
        input.limit,
      ),
    ),

  /** Set, change or clear your emoji reaction on a message. */
  reactToMessage: spaceProcedure
    .input(
      z.object({
        conversationId: id,
        messageId: id,
        emoji: z.string().max(16).nullable(),
      }),
    )
    .mutation(({ ctx, input }) => setMessageReaction(ctx.user.id, input)),

  /** Mute or unmute new-message pushes for one conversation. */
  setConversationMuted: spaceProcedure
    .input(z.object({ conversationId: id, muted: z.boolean() }))
    .mutation(({ ctx, input }) =>
      setConversationMute(ctx.user.id, input.conversationId, input.muted),
    ),

  markRead: spaceProcedure
    .input(markReadInput)
    .mutation(({ ctx, input }) =>
      markConversationRead(
        ctx.user.id,
        input.conversationId,
        input.throughMessageId,
      ),
    ),
};

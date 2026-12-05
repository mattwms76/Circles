import { z } from "zod";
import type { Comment, Post } from "../shared/social";
import { spaceProcedure } from "./age-gate";
import { protectedProcedure } from "./_core/trpc";
import {
  createComment,
  createPost,
  deletePost,
  getPostPublicationStatus,
  listCommentsPage,
  recordPostShare,
  reportPost,
  toggleLike,
  toggleSave,
} from "./social-service";

import {
  commentsPageInput,
  createPostInput,
  id,
  shortText,
  clientPublishId,
} from "./social-router-inputs";

/** Posts, likes, shares, saves, comments and reports. */
export const socialPostProcedures = {
  createPost: protectedProcedure
    .input(createPostInput)
    .mutation(({ ctx, input }): Promise<Post> =>
      createPost(ctx.user.id, input),
    ),

  /** Catalog-only preflight for a composer that will send a retry-safe clientPublishId. */
  publicationStatus: spaceProcedure.query(() => getPostPublicationStatus()),

  likePost: spaceProcedure
    .input(
      z.object({
        postId: id,
        liked: z.boolean().optional(),
        // Defaults to like so every existing caller keeps working unchanged.
        kind: z.enum(["like", "love", "celebrate", "support"]).optional(),
      }),
    )
    .mutation(({ ctx, input }) =>
      toggleLike(ctx.user.id, input.postId, input.liked, input.kind),
    ),

  sharePost: spaceProcedure
    .input(z.object({ postId: id }))
    .mutation(({ ctx, input }) => recordPostShare(ctx.user.id, input.postId)),

  savePost: spaceProcedure
    .input(z.object({ postId: id, saved: z.boolean().optional() }))
    .mutation(({ ctx, input }) =>
      toggleSave(ctx.user.id, input.postId, input.saved),
    ),

  commentsPage: spaceProcedure
    .input(commentsPageInput)
    .query(async ({ ctx, input }) => {
      const page = await listCommentsPage(ctx.user.id, input.postId, {
        ...(input.cursor
          ? {
              cursor: {
                createdAt: new Date(input.cursor.createdAt),
                id: input.cursor.id,
                createdAtExact: input.cursor.createdAtExact,
              },
            }
          : {}),
        limit: input.limit,
      });
      return {
        ...page,
        nextCursor: page.nextCursor
          ? {
              createdAt: page.nextCursor.createdAt.toISOString(),
              id: page.nextCursor.id,
              createdAtExact: page.nextCursor.createdAtExact,
            }
          : null,
      };
    }),

  comment: protectedProcedure
    .input(
      z.object({
        postId: id,
        text: shortText,
        clientCommentId: clientPublishId.optional(),
      }),
    )
    .mutation(({ ctx, input }): Promise<Comment> =>
      createComment(
        ctx.user.id,
        input.postId,
        input.text,
        input.clientCommentId,
      ),
    ),

  deletePost: spaceProcedure
    .input(z.object({ postId: id }))
    .mutation(({ ctx, input }) => deletePost(ctx.user.id, input.postId)),

  report: spaceProcedure
    .input(z.object({ postId: id, reason: z.string().trim().min(2).max(500) }))
    .mutation(({ ctx, input }) =>
      reportPost(ctx.user.id, input.postId, input.reason),
    ),
};

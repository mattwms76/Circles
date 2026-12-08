import { z } from "zod";
import type { Comment, Post } from "../shared/social";
import { spaceProcedure } from "./age-gate";
import {
  createComment,
  createPost,
  editComment,
  deletePost,
  editPost,
  getPostForViewer,
  getPostPublicationStatus,
  listCommentsPage,
  recordPostShare,
  reportPost,
  toggleLike,
  toggleSave,
} from "./social-service";

import {
  clientPublishId,
  commentsPageInput,
  createPostInput,
  id,
  shortText,
} from "./social-router-inputs";

/** Posts, likes, shares, saves, comments and reports. */
export const socialPostProcedures = {
  createPost: spaceProcedure
    .input(createPostInput)
    .mutation(({ ctx, input }): Promise<Post> =>
      createPost(ctx.user.id, input),
    ),

  /** A single moment by id, for its permalink. */
  post: spaceProcedure
    .input(z.object({ postId: id }))
    .query(({ ctx, input }): Promise<Post> =>
      getPostForViewer(ctx.user.id, input.postId),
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

  comment: spaceProcedure
    .input(
      z.object({
        postId: id,
        text: shortText,
        // Queued comments retry with this id so a lost response cannot post twice.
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

  /** Author-only: change a published moment's caption. */
  editPost: spaceProcedure
    .input(
      z.object({
        postId: id,
        text: z.string().trim().max(10_000),
        mediaAlt: z.string().trim().max(1_000).optional(),
      }),
    )
    .mutation(({ ctx, input }) =>
      editPost(ctx.user.id, input.postId, input.text, input.mediaAlt),
    ),

  /** Author-only: change a comment's text. */
  editComment: spaceProcedure
    .input(z.object({ commentId: id, text: shortText }))
    .mutation(({ ctx, input }): Promise<Comment> =>
      editComment(ctx.user.id, input.commentId, input.text),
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

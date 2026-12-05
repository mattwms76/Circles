import { apiError, assertViewerScope } from "./api-error";
import { z } from "zod";
import type { Circle } from "../shared/social";
import { spaceProcedure } from "./age-gate";
import {
  approveMember,
  createCircle,
  declineJoinRequest,
  deleteCircle,
  joinCircle,
  leaveCircle,
  listCircleBansPage,
  listMembersPage,
  removeMember,
  setCircleMembership,
  setMemberRole,
  transferCircleOwnership,
  unbanCircleMember,
  updateCircle,
} from "./social-service";

import {
  circleCategoryInput,
  feedPageCursor,
  id,
  optionalMediaUrl,
  pageLimit,
} from "./social-router-inputs";

/** Circle creation, settings, ownership and membership management. */
export const socialCircleProcedures = {
  createCircle: spaceProcedure
    .input(
      z.object({
        name: z.string().trim().min(2).max(140),
        description: z.string().trim().min(1).max(5_000),
        category: circleCategoryInput,
        privacy: z.enum(["public", "private"]),
        image: optionalMediaUrl,
        color: z.string().trim().max(32).optional(),
      }),
    )
    .mutation(({ ctx, input }): Promise<Circle> =>
      createCircle(ctx.user.id, input),
    ),

  /** Owner-only: rename, re-describe, re-categorise or change privacy. */
  updateCircle: spaceProcedure
    .input(
      z
        .object({
          circleId: id,
          viewerScope: id.optional(),
          name: z.string().trim().min(2).max(140).optional(),
          description: z.string().trim().min(1).max(5_000).optional(),
          category: circleCategoryInput.optional(),
          privacy: z.enum(["public", "private"]).optional(),
        })
        .strict(),
    )
    .mutation(({ ctx, input }): Promise<Circle> => {
      if (input.viewerScope !== undefined && input.viewerScope !== ctx.user.id)
        apiError("FORBIDDEN", "Account changed. Please try again.");
      const { circleId, viewerScope: _viewerScope, ...changes } = input;
      return updateCircle(ctx.user.id, circleId, changes);
    }),

  transferCircle: spaceProcedure
    .input(z.object({ circleId: id, userId: id, viewerScope: id.optional() }))
    .mutation(({ ctx, input }) => {
      if (input.viewerScope !== undefined && input.viewerScope !== ctx.user.id)
        apiError("FORBIDDEN", "Account changed. Please try again.");
      return transferCircleOwnership(ctx.user.id, input.circleId, input.userId);
    }),

  deleteCircle: spaceProcedure
    .input(z.object({ circleId: id, viewerScope: id.optional() }))
    .mutation(({ ctx, input }) => {
      if (input.viewerScope !== undefined && input.viewerScope !== ctx.user.id)
        apiError("FORBIDDEN", "Account changed. Please try again.");
      return deleteCircle(ctx.user.id, input.circleId);
    }),

  joinCircle: spaceProcedure
    .input(z.object({ circleId: id }))
    .mutation(({ ctx, input }) => joinCircle(ctx.user.id, input.circleId)),

  leaveCircle: spaceProcedure
    .input(z.object({ circleId: id }))
    .mutation(({ ctx, input }) => leaveCircle(ctx.user.id, input.circleId)),

  setMembership: spaceProcedure
    .input(
      z.object({
        circleId: id,
        joined: z.boolean(),
        viewerScope: id.optional(),
      }),
    )
    .mutation(({ ctx, input }) => {
      if (input.viewerScope !== undefined && input.viewerScope !== ctx.user.id)
        apiError("FORBIDDEN", "Account changed. Please try again.");
      return setCircleMembership(ctx.user.id, input.circleId, input.joined);
    }),

  membersPage: spaceProcedure
    .input(
      z.object({
        circleId: id,
        viewerScope: id.optional(),
        // JS Date truncates PostgreSQL microseconds; accept the exact companion when supplied.
        cursor: feedPageCursor.optional(),
        limit: pageLimit,
      }),
    )
    .query(async ({ ctx, input }) => {
      if (input.viewerScope !== undefined && input.viewerScope !== ctx.user.id)
        apiError("FORBIDDEN", "Account changed. Please try again.");
      const page = await listMembersPage(ctx.user.id, input.circleId, {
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

  setRole: spaceProcedure
    .input(
      z.object({
        circleId: id,
        userId: id,
        role: z.enum(["moderator", "member"]),
      }),
    )
    .mutation(({ ctx, input }) =>
      setMemberRole(ctx.user.id, input.circleId, input.userId, input.role),
    ),

  /** Owner or moderator: the circle's bans, newest first, so one can be lifted. */
  bansPage: spaceProcedure
    .input(
      z.object({
        circleId: id,
        cursor: feedPageCursor.optional(),
        limit: pageLimit,
      }),
    )
    .query(async ({ ctx, input }) => {
      const page = await listCircleBansPage(ctx.user.id, input.circleId, {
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

  unbanMember: spaceProcedure
    .input(z.object({ circleId: id, userId: id }))
    .mutation(({ ctx, input }) =>
      unbanCircleMember(ctx.user.id, input.circleId, input.userId),
    ),

  removeMember: spaceProcedure
    .input(
      z
        .object({ circleId: id, userId: id, viewerScope: id.optional() })
        .strict(),
    )
    .mutation(({ ctx, input }) => {
      if (input.viewerScope !== undefined)
        assertViewerScope(ctx.user.id, input.viewerScope);
      return removeMember(ctx.user.id, input.circleId, input.userId);
    }),

  approveMember: spaceProcedure
    .input(z.object({ circleId: id, userId: id }))
    .mutation(({ ctx, input }) =>
      approveMember(ctx.user.id, input.circleId, input.userId),
    ),

  /** Owner or moderator: turn down a pending join request without banning the person. */
  declineJoinRequest: spaceProcedure
    .input(z.object({ circleId: id, userId: id }))
    .mutation(({ ctx, input }) =>
      declineJoinRequest(ctx.user.id, input.circleId, input.userId),
    ),
};

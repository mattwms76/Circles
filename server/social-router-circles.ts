import { z } from "zod";
import type { Circle } from "../shared/social";
import { CIRCLE_EVENT_RSVP_STATUSES } from "../shared/circle-events";
import { spaceProcedure } from "./age-gate";
import {
  createCircleEvent,
  deleteCircleEvent,
  listCircleEvents,
  rsvpCircleEvent,
} from "./circle-events";
import {
  createCircleInvite,
  previewCircleInvite,
  redeemCircleInvite,
} from "./circle-invites";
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
  /** Upcoming events for a circle you can read. */
  circleEvents: spaceProcedure
    .input(z.object({ circleId: id }))
    .query(({ ctx, input }) => listCircleEvents(ctx.user.id, input.circleId)),

  /** Owner or moderator: schedule an event. */
  createCircleEvent: spaceProcedure
    .input(
      z
        .object({
          circleId: id,
          title: z.string().trim().min(1).max(120),
          description: z.string().trim().max(2_000).optional(),
          location: z.string().trim().max(200).optional(),
          startsAt: z.coerce.date(),
          endsAt: z.coerce.date().nullish(),
        })
        .strict(),
    )
    .mutation(({ ctx, input }) => {
      const { circleId, ...event } = input;
      return createCircleEvent(ctx.user.id, circleId, event);
    }),

  deleteCircleEvent: spaceProcedure
    .input(z.object({ eventId: id }))
    .mutation(({ ctx, input }) =>
      deleteCircleEvent(ctx.user.id, input.eventId),
    ),

  /** Reply going / maybe / no, or clear the reply with null. */
  rsvpCircleEvent: spaceProcedure
    .input(
      z.object({
        eventId: id,
        status: z.enum(CIRCLE_EVENT_RSVP_STATUSES).nullable(),
      }),
    )
    .mutation(({ ctx, input }) =>
      rsvpCircleEvent(ctx.user.id, input.eventId, input.status),
    ),

  /** Owner or moderator: mint a deep-link invite for this circle. */
  createCircleInvite: spaceProcedure
    .input(
      z
        .object({
          circleId: id,
          maxUses: z.number().int().min(1).max(500).optional(),
          ttlHours: z
            .number()
            .int()
            .min(1)
            .max(24 * 30)
            .optional(),
        })
        .strict(),
    )
    .mutation(({ ctx, input }) =>
      createCircleInvite(ctx.user.id, input.circleId, {
        maxUses: input.maxUses,
        ttlHours: input.ttlHours,
      }),
    ),

  /** Landing preview for an invite code (name + privacy only). */
  previewCircleInvite: spaceProcedure
    .input(z.object({ code: z.string().trim().min(8).max(32) }))
    .query(({ ctx, input }) => previewCircleInvite(ctx.user.id, input.code)),

  /** Redeem an invite through the normal join / request path. */
  redeemCircleInvite: spaceProcedure
    .input(z.object({ code: z.string().trim().min(8).max(32) }))
    .mutation(({ ctx, input }) => redeemCircleInvite(ctx.user.id, input.code)),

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
          name: z.string().trim().min(2).max(140).optional(),
          description: z.string().trim().min(1).max(5_000).optional(),
          category: circleCategoryInput.optional(),
          privacy: z.enum(["public", "private"]).optional(),
          image: optionalMediaUrl,
        })
        .strict(),
    )
    .mutation(({ ctx, input }): Promise<Circle> => {
      const { circleId, ...changes } = input;
      return updateCircle(ctx.user.id, circleId, changes);
    }),

  transferCircle: spaceProcedure
    .input(z.object({ circleId: id, userId: id }))
    .mutation(({ ctx, input }) =>
      transferCircleOwnership(ctx.user.id, input.circleId, input.userId),
    ),

  deleteCircle: spaceProcedure
    .input(z.object({ circleId: id }))
    .mutation(({ ctx, input }) => deleteCircle(ctx.user.id, input.circleId)),

  joinCircle: spaceProcedure
    .input(z.object({ circleId: id }))
    .mutation(({ ctx, input }) => joinCircle(ctx.user.id, input.circleId)),

  leaveCircle: spaceProcedure
    .input(z.object({ circleId: id }))
    .mutation(({ ctx, input }) => leaveCircle(ctx.user.id, input.circleId)),

  setMembership: spaceProcedure
    .input(z.object({ circleId: id, joined: z.boolean() }))
    .mutation(({ ctx, input }) =>
      setCircleMembership(ctx.user.id, input.circleId, input.joined),
    ),

  membersPage: spaceProcedure
    .input(
      z.object({
        circleId: id,
        // JS Date truncates PostgreSQL microseconds; accept the exact companion when supplied.
        cursor: feedPageCursor.optional(),
        limit: pageLimit,
      }),
    )
    .query(async ({ ctx, input }) => {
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
    .input(z.object({ circleId: id, userId: id }))
    .mutation(({ ctx, input }) =>
      removeMember(ctx.user.id, input.circleId, input.userId),
    ),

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

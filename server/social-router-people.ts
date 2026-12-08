import { z } from "zod";
import type { Circle, Profile } from "../shared/social";
import { spaceProcedure } from "./age-gate";
import {
  feedPage,
  findProfile,
  getCircle,
  listCircles,
  listCirclesPage,
  listConnectionsPage,
  listProfilesPage,
  toggleFollow,
  removeFollower,
  updateProfile,
} from "./social-service";
import {
  getTeenGraduationStatus,
  recordGraduationChoice,
  runGraduationMoves,
} from "./teen-graduation";
import { listPeopleSuggestions } from "./people-suggestions";
import {
  beginMemberTotpEnrollment,
  disableMemberTotp,
  getMemberTotpStatus,
  verifyMemberTotpEnrollment,
} from "./member-totp";

import {
  circlesPageInput,
  feedPageCursor,
  id,
  optionalMediaUrl,
  pageLimit,
} from "./social-router-inputs";

/** Feed, circle and profile reads, profile edits, follows and teen graduation. */
export const socialPeopleProcedures = {
  feedPage: spaceProcedure
    .input(
      z.object({
        filter: z.enum(["for-you", "following", "circles", "saved"]),
        circleId: id.optional(),
        authorId: id.optional(),
        search: z.string().trim().max(120).optional(),
        cursor: feedPageCursor.optional(),
        limit: pageLimit,
      }),
    )
    .query(async ({ ctx, input }) => {
      const page = await feedPage(
        ctx.user.id,
        input.filter,
        input.circleId,
        input.authorId,
        {
          search: input.search,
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
        },
      );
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

  circles: spaceProcedure
    .input(
      z.object({
        search: z.string().trim().max(120).optional(),
        category: z.string().trim().max(80).optional(),
      }),
    )
    .query(async ({ ctx, input }): Promise<Circle[]> =>
      listCircles(ctx.user.id, input),
    ),

  circlesPage: spaceProcedure
    .input(circlesPageInput)
    .query(async ({ ctx, input }) => {
      const page = await listCirclesPage(ctx.user.id, {
        search: input.search,
        category: input.category,
        joinedOnly: input.joinedOnly,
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

  circle: spaceProcedure
    .input(z.object({ id }))
    .query(async ({ ctx, input }): Promise<Circle> =>
      getCircle(ctx.user.id, input.id),
    ),

  profilesPage: spaceProcedure
    .input(
      z.object({
        search: z.string().trim().max(120).optional(),
        cursor: z.object({ id }).optional(),
        limit: pageLimit,
      }),
    )
    .query(({ ctx, input }) =>
      listProfilesPage(ctx.user.id, {
        search: input.search,
        cursor: input.cursor,
        limit: input.limit,
      }),
    ),

  /** Who follows a person, or whom they follow, newest first. */
  connectionsPage: spaceProcedure
    .input(
      z.object({
        userId: id,
        kind: z.enum(["followers", "following"]),
        cursor: z.object({ id }).optional(),
        limit: pageLimit,
      }),
    )
    .query(({ ctx, input }) =>
      listConnectionsPage(ctx.user.id, input.userId, input.kind, {
        cursor: input.cursor,
        limit: input.limit,
      }),
    ),

  profile: spaceProcedure
    .input(z.object({ id: id.optional() }).optional())
    .query(async ({ ctx, input }): Promise<Profile | null> => {
      if (input?.id) return findProfile(input.id, ctx.user.id);
      return findProfile(ctx.user.id, ctx.user.id);
    }),

  updateProfile: spaceProcedure
    .input(
      z.object({
        name: z.string().trim().min(1).max(120),
        handle: z
          .string()
          .trim()
          .min(2)
          .max(48)
          .regex(
            /^@?[a-zA-Z0-9_.-]+$/,
            "Handle may contain letters, numbers, _, ., and -",
          ),
        bio: z.string().trim().max(2_000),
        avatar: optionalMediaUrl,
        cover: optionalMediaUrl,
      }),
    )
    .mutation(({ ctx, input }): Promise<Profile> =>
      updateProfile(ctx.user.id, input),
    ),

  follow: spaceProcedure
    .input(z.object({ userId: id, following: z.boolean().optional() }))
    .mutation(({ ctx, input }) =>
      toggleFollow(ctx.user.id, input.userId, input.following),
    ),

  /** Remove one of your followers without blocking them. */
  removeFollower: spaceProcedure
    .input(z.object({ userId: id }))
    .mutation(({ ctx, input }) => removeFollower(ctx.user.id, input.userId)),

  /** A teen's graduation status: their Teen Space circles and whether choices are open. */
  graduationStatus: spaceProcedure.query(({ ctx }) =>
    getTeenGraduationStatus(ctx.user.id),
  ),

  /** A teen chooses whether a Teen Space circle they own moves to Adult Space on their birthday. */
  setGraduationChoice: spaceProcedure
    .input(
      z.object({
        circleId: z.number().int().positive(),
        choice: z.enum(["move", "leave"]),
      }),
    )
    .mutation(({ ctx, input }) => recordGraduationChoice(ctx.user.id, input)),

  /** After the birthday: create the chosen circles in Adult Space. Idempotent. */
  runGraduationMoves: spaceProcedure.mutation(({ ctx }) =>
    runGraduationMoves(ctx.user.id),
  ),

  /** People followed by people you follow, excluding current follows. */
  peopleSuggestions: spaceProcedure
    .input(z.object({ limit: pageLimit.optional() }).optional())
    .query(({ ctx, input }) =>
      listPeopleSuggestions(ctx.user.id, input?.limit),
    ),

  /** Search your own posts (authorId is forced to the signed-in member). */
  searchOwnPosts: spaceProcedure
    .input(
      z.object({
        search: z.string().trim().max(120).optional(),
        cursor: feedPageCursor.optional(),
        limit: pageLimit,
      }),
    )
    .query(async ({ ctx, input }) => {
      const page = await feedPage(
        ctx.user.id,
        "for-you",
        undefined,
        ctx.user.id,
        {
          search: input.search,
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
        },
      );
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

  memberTotpStatus: spaceProcedure.query(({ ctx }) =>
    getMemberTotpStatus(ctx.user.id),
  ),

  beginMemberTotp: spaceProcedure.mutation(({ ctx }) =>
    beginMemberTotpEnrollment(
      ctx.user.id,
      ctx.user.email?.trim() || ctx.user.name?.trim() || `user-${ctx.user.id}`,
    ),
  ),

  verifyMemberTotp: spaceProcedure
    .input(z.object({ code: z.string().trim().min(6).max(8) }))
    .mutation(({ ctx, input }) =>
      verifyMemberTotpEnrollment(ctx.user.id, input.code),
    ),

  disableMemberTotp: spaceProcedure
    .input(z.object({ code: z.string().trim().min(6).max(8) }))
    .mutation(({ ctx, input }) => disableMemberTotp(ctx.user.id, input.code)),
};

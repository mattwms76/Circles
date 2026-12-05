import { apiError } from "./api-error";
import { z } from "zod";
import type { Circle, Profile } from "../shared/social";
import { spaceProcedure } from "./age-gate";
import {
  feedPage,
  findProfile,
  getCircle,
  listCircles,
  listCirclesPage,
  listProfilesPage,
  toggleFollow,
  updateProfile,
} from "./social-service";
import {
  getTeenGraduationStatus,
  recordGraduationChoice,
  runGraduationMoves,
} from "./teen-graduation";

import {
  circlesPageInput,
  optionalCircleCategoryInput,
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
        category: optionalCircleCategoryInput,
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
    .input(z.object({ id, viewerScope: id.optional() }))
    .query(async ({ ctx, input }): Promise<Circle> => {
      if (input.viewerScope !== undefined && input.viewerScope !== ctx.user.id)
        apiError("FORBIDDEN", "Account changed. Please try again.");
      return getCircle(ctx.user.id, input.id);
    }),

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
        viewerScope: id.optional(),
      }),
    )
    .mutation(({ ctx, input }): Promise<Profile> => {
      if (input.viewerScope !== undefined && input.viewerScope !== ctx.user.id)
        apiError("FORBIDDEN", "Account changed. Please try again.");
      return updateProfile(ctx.user.id, input);
    }),

  follow: spaceProcedure
    .input(z.object({ userId: id, following: z.boolean().optional() }))
    .mutation(({ ctx, input }) =>
      toggleFollow(ctx.user.id, input.userId, input.following),
    ),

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
};

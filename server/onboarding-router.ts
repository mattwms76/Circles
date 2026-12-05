import { apiError } from "./api-error";
import {
  getAgeVerificationProgress,
  retryAgeVerification,
} from "./age-pending";
import { z } from "zod";
import {
  INTEREST_IDS,
  MAX_INTERESTS,
  type CircleRecommendations,
  type OnboardingStatus,
  type IntroductionTarget,
} from "../shared/onboarding";
import { protectedProcedure, router } from "./_core/trpc";
import { spaceProcedure } from "./age-gate";
import {
  finishOnboarding,
  getCircleRecommendations,
  getOnboardingStatus,
  getIntroductionTarget,
  saveOnboarding,
} from "./onboarding-service";
import { confirmAge, getAgeStatus } from "./age-service";
import type { AgeStatus } from "../shared/age";

function assertAffinity(actorId: number, viewerScope?: number) {
  if (viewerScope !== undefined && viewerScope !== actorId)
    apiError("FORBIDDEN", "Account changed. Please try again.");
}
const interestId = z.enum(INTEREST_IDS);

/** Duplicate choices are rejected rather than silently deduplicated. */
export const saveOnboardingInput = z.object({
  viewerScope: z.number().int().positive().optional(),
  interests: z
    .array(interestId)
    .max(MAX_INTERESTS)
    .refine((interests) => new Set(interests).size === interests.length, {
      message: "Choose each interest only once",
    }),
  // The service supplies the circles default for incomplete profiles and can preserve completion
  // when a completed person edits selections without explicitly reopening the flow.
  step: z.enum(["circles", "first-post"]).optional(),
});

const recommendationsInput = z.object({
  viewerScope: z.number().int().positive().optional(),
  limit: z.number().int().positive().max(12).default(6),
});

const confirmAgeInput = z.object({
  dateOfBirth: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Enter your date of birth as YYYY-MM-DD"),
});

/**
 * Every operation derives identity exclusively from protectedProcedure context. The age step
 * (`ageStatus`, `confirmAge`) and `status` are the only procedures available before the age step
 * is complete; everything else requires spaceProcedure.
 */
export const onboardingRouter = router({
  ageVerification: protectedProcedure
    .input(
      z
        .object({ viewerScope: z.number().int().positive().optional() })
        .optional(),
    )
    .query(({ ctx, input }) => {
      assertAffinity(ctx.user.id, input?.viewerScope);
      return getAgeVerificationProgress(ctx.user.id);
    }),
  retryAgeVerification: protectedProcedure
    .input(
      z
        .object({ viewerScope: z.number().int().positive().optional() })
        .optional(),
    )
    .mutation(({ ctx, input }) => {
      assertAffinity(ctx.user.id, input?.viewerScope);
      return retryAgeVerification(ctx.user.id);
    }),
  ageStatus: protectedProcedure.query(({ ctx }): Promise<AgeStatus> =>
    getAgeStatus(ctx.user.id),
  ),
  confirmAge: protectedProcedure
    .input(confirmAgeInput)
    .mutation(({ ctx, input }): Promise<AgeStatus> =>
      confirmAge(ctx.user.id, input.dateOfBirth),
    ),
  introductionTarget: spaceProcedure
    .input(z.object({ circleId: z.number().int().positive() }))
    .query(({ ctx, input }): Promise<IntroductionTarget> =>
      getIntroductionTarget(ctx.user.id, input.circleId),
    ),
  status: protectedProcedure.query(({ ctx }): Promise<OnboardingStatus> =>
    getOnboardingStatus(ctx.user.id),
  ),

  save: spaceProcedure
    .input(saveOnboardingInput)
    .mutation(({ ctx, input }): Promise<OnboardingStatus> => {
      assertAffinity(ctx.user.id, input.viewerScope);
      return saveOnboarding(ctx.user.id, input);
    }),

  finish: spaceProcedure
    .input(
      z
        .object({ viewerScope: z.number().int().positive().optional() })
        .optional(),
    )
    .mutation(({ ctx, input }): Promise<OnboardingStatus> => {
      assertAffinity(ctx.user.id, input?.viewerScope);
      return finishOnboarding(ctx.user.id);
    }),

  recommendations: spaceProcedure
    .input(recommendationsInput)
    .query(({ ctx, input }): Promise<CircleRecommendations> => {
      assertAffinity(ctx.user.id, input.viewerScope);
      return getCircleRecommendations(ctx.user.id, input.limit);
    }),
});

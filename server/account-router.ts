import { apiError } from "./api-error";
import { getGoogleAccountStatus } from "./google-account-status";
import { z } from "zod";
import { publicProcedure, protectedProcedure, router } from "./_core/trpc";
import { clearAcceptedSessionCookies } from "./_core/cookies";
import { deleteAccount, exportAccountData } from "./account-service";
import {
  getProviderErasureProgress,
  reconcileProviderErasures,
} from "./provider-erasure";
import { AUTH_CAPABILITY_PATTERN } from "../shared/auth-lifecycle";

/**
 * Self-service data rights (UK GDPR): download everything we hold, and delete the account.
 * Deliberately `protectedProcedure`, not `spaceProcedure`: someone who has not finished the age
 * step, or who was refused as under 16, must still be able to export and erase their data.
 */
export const accountRouter = router({
  googleSecurity: protectedProcedure.query(({ ctx }) =>
    getGoogleAccountStatus(ctx.user.id),
  ),
  erasureStatus: publicProcedure
    .input(
      z.object({ receipt: z.string().regex(AUTH_CAPABILITY_PATTERN) }).strict(),
    )
    .mutation(({ input }) => getProviderErasureProgress(input.receipt)),
  retryErasure: publicProcedure
    .input(
      z.object({ receipt: z.string().regex(AUTH_CAPABILITY_PATTERN) }).strict(),
    )
    .mutation(async ({ input }) => {
      await reconcileProviderErasures({ receipt: input.receipt, limit: 8 });
      return getProviderErasureProgress(input.receipt);
    }),
  /** A mutation, not a query, so it is never cached or re-fetched in the background. */
  exportData: protectedProcedure
    .input(
      z
        .object({
          viewerScope: z.number().int().positive().optional(),
          section: z.string().min(1).max(60).optional(),
          afterId: z
            .union([z.number().int().min(0), z.string().min(1).max(96)])
            .optional(),
        })
        .strict()
        .optional(),
    )
    .mutation(async ({ ctx, input }) => {
      if (input?.viewerScope !== undefined && input.viewerScope !== ctx.user.id)
        apiError("FORBIDDEN", "Account changed. Please try again.");
      const exported = await exportAccountData(ctx.user.id, input ?? {});
      return { ...exported, exportActorId: ctx.user.id };
    }),

  delete: protectedProcedure
    .input(
      z
        .object({
          confirm: z.literal("DELETE"),
          viewerScope: z.number().int().positive().optional(),
          /** Password when the account has one; otherwise the exact account email. */
          password: z.string().min(1).max(200).optional(),
          confirmEmail: z.string().min(3).max(320).optional(),
          signInEmail: z.string().email().max(320).optional(),
          googleDeletionProof: z
            .string()
            .regex(AUTH_CAPABILITY_PATTERN)
            .optional(),
        })
        .strict(),
    )
    .mutation(async ({ ctx, input }) => {
      if (input.viewerScope !== undefined && input.viewerScope !== ctx.user.id)
        apiError("FORBIDDEN", "Account changed. Please try again.");
      const result = await deleteAccount(ctx.user.id, {
        password: input.password,
        confirmEmail: input.confirmEmail,
        signInEmail: input.signInEmail,
        googleDeletionProof: input.googleDeletionProof,
      });
      // The session rows are gone; also drop the browser cookie so the app signs out cleanly.
      clearAcceptedSessionCookies(ctx.req, ctx.res);
      return result;
    }),
});

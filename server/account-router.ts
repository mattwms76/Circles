import { z } from "zod";
import { protectedProcedure, router } from "./_core/trpc";
import { clearAcceptedSessionCookies } from "./_core/cookies";
import { deleteAccount, exportAccountData } from "./account-service";
import {
  getMemberPreferredLocale,
  setMemberPreferredLocale,
} from "./member-locale";

/**
 * Self-service data rights (UK GDPR): download everything we hold, and delete the account.
 * Deliberately `protectedProcedure`, not `spaceProcedure`: someone who has not finished the age
 * step, or who was refused as under 16, must still be able to export and erase their data.
 */
export const accountRouter = router({
  /** A mutation, not a query, so it is never cached or re-fetched in the background. */
  exportData: protectedProcedure
    .input(
      z
        .object({
          section: z.string().min(1).max(60).optional(),
          afterId: z
            .union([z.number().int().min(0), z.string().min(1).max(96)])
            .optional(),
        })
        .strict()
        .optional(),
    )
    .mutation(({ ctx, input }) => exportAccountData(ctx.user.id, input ?? {})),

  delete: protectedProcedure
    .input(
      z
        .object({
          confirm: z.literal("DELETE"),
          /** Password when the account has one; otherwise the exact account email. */
          password: z.string().min(1).max(200).optional(),
          confirmEmail: z.string().min(3).max(320).optional(),
        })
        .strict(),
    )
    .mutation(async ({ ctx, input }) => {
      const result = await deleteAccount(ctx.user.id, {
        password: input.password,
        confirmEmail: input.confirmEmail,
      });
      // The session rows are gone; also drop the browser cookie so the app signs out cleanly.
      clearAcceptedSessionCookies(ctx.req, ctx.res);
      return result;
    }),

  /** Preferred UI locale (en/es) for push and known server error localisation. */
  preferredLocale: protectedProcedure.query(({ ctx }) =>
    getMemberPreferredLocale(ctx.user.id),
  ),

  setPreferredLocale: protectedProcedure
    .input(z.object({ locale: z.enum(["en", "es"]) }).strict())
    .mutation(({ ctx, input }) =>
      setMemberPreferredLocale(ctx.user.id, input.locale),
    ),
});

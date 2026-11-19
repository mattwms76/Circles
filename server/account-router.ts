import { z } from "zod";
import { protectedProcedure, router } from "./_core/trpc";
import { clearAcceptedSessionCookies } from "./_core/cookies";
import { deleteAccount, exportAccountData } from "./account-service";

/**
 * Self-service data rights (UK GDPR): download everything we hold, and delete the account.
 * Deliberately `protectedProcedure`, not `spaceProcedure`: someone who has not finished the age
 * step, or who was refused as under 16, must still be able to export and erase their data.
 */
export const accountRouter = router({
  /** A mutation, not a query, so it is never cached or re-fetched in the background. */
  exportData: protectedProcedure.mutation(({ ctx }) =>
    exportAccountData(ctx.user.id),
  ),

  delete: protectedProcedure
    .input(z.object({ confirm: z.literal("DELETE") }).strict())
    .mutation(async ({ ctx }) => {
      const result = await deleteAccount(ctx.user.id);
      // The session rows are gone; also drop the browser cookie so the app signs out cleanly.
      clearAcceptedSessionCookies(ctx.req, ctx.res);
      return result;
    }),
});

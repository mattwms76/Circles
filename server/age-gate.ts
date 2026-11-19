import { TRPCError } from "@trpc/server";
import {
  ACCOUNT_SUSPENDED_MESSAGE,
  AGE_STEP_REQUIRED_MESSAGE,
  UNDER_MINIMUM_AGE_MESSAGE,
} from "../shared/age";
import { protectedProcedure } from "./_core/trpc";
import { getDb } from "./db";
import { readViewerAccess } from "./age-space";

/**
 * Every social read and write goes through this procedure. It requires a signed-in user whose
 * age step is complete (accepted and self-declared or verified) and adds their current age band
 * to the context. Existing accounts without a date of birth are stopped here until they finish
 * the age step, so they get no social access in the meantime. Suspended accounts are refused.
 */
export const spaceProcedure = protectedProcedure.use(async ({ ctx, next }) => {
  const db = await getDb();
  if (!db) {
    throw new TRPCError({
      code: "SERVICE_UNAVAILABLE",
      message: "The service is temporarily unavailable.",
    });
  }
  // Suspension and age state come from one query; suspension is enforced here, server-side,
  // before any social read or write.
  const state = await readViewerAccess(db, ctx.user.id);
  if (state.suspended) {
    throw new TRPCError({
      code: "FORBIDDEN",
      message: ACCOUNT_SUSPENDED_MESSAGE,
    });
  }
  if (state.status === "refused") {
    throw new TRPCError({
      code: "FORBIDDEN",
      message: UNDER_MINIMUM_AGE_MESSAGE,
    });
  }
  if (state.status !== "accepted" || !state.band) {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: AGE_STEP_REQUIRED_MESSAGE,
    });
  }
  return next({ ctx: { ...ctx, user: ctx.user, ageBand: state.band } });
});

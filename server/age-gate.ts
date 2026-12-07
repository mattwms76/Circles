import {
  ACCOUNT_SUSPENDED_MESSAGE,
  AGE_STEP_REQUIRED_MESSAGE,
  UNDER_MINIMUM_AGE_MESSAGE,
} from "../shared/age";
import { protectedProcedure } from "./_core/trpc";
import { requireDb } from "./require-db";
import { readViewerAccess } from "./age-space";
import { apiError } from "./api-error";
import { assertSocialWritesOpen } from "./platform-settings";

/**
 * Every social read and write goes through this procedure. It requires a signed-in user whose
 * age step is complete (accepted, and verified unless local self-declaration is opted in) and adds their current age band
 * to the context. Existing accounts without a date of birth are stopped here until they finish
 * the age step, so they get no social access in the meantime. Suspended accounts are refused.
 */
export const spaceProcedure = protectedProcedure.use(
  async ({ ctx, next, type }) => {
    const db = await requireDb();
    if (type === "mutation") await assertSocialWritesOpen(db);
    // Suspension and age state come from one query; suspension is enforced here, server-side,
    // before any social read or write.
    const state = await readViewerAccess(db, ctx.user.id);
    if (state.suspended) {
      apiError("FORBIDDEN", ACCOUNT_SUSPENDED_MESSAGE);
    }
    if (state.status === "refused") {
      apiError("FORBIDDEN", UNDER_MINIMUM_AGE_MESSAGE);
    }
    if (state.status !== "accepted" || !state.band) {
      apiError(
        "PRECONDITION_FAILED",
        AGE_STEP_REQUIRED_MESSAGE,
        "date_of_birth_required",
      );
    }
    return next({ ctx: { ...ctx, user: ctx.user, ageBand: state.band } });
  },
);

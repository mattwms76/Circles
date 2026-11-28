import { z } from "zod";
import {
  SAFETY_TARGET_TYPES,
  TAKEDOWN_TARGET_TYPES,
} from "../drizzle/safety-schema";
import { DATABASE_ID_MAX } from "../shared/limits";
import { REPORT_REASONS } from "../shared/safety-reasons";
import { adminProcedure, router } from "./_core/trpc";
import { spaceProcedure } from "./age-gate";
import {
  listSafetyQueue,
  resolveSafetyReport,
  restoreContent,
  submitSafetyReport,
  suspendAccount,
  takedownContent,
  unsuspendAccount,
} from "./safety-service";

// Exported so the id bound is testable without a session.
export const id = z.number().int().positive().max(DATABASE_ID_MAX);
const reason = z.string().trim().min(2).max(500);
const note = z.string().trim().max(500).optional();

/**
 * Platform safety. Members report through `report`; everything else is for platform admins
 * (users.role = 'admin') and is enforced here, server-side, not by hiding buttons.
 *
 * This router is deliberately not in scripts/recover-api.mjs SOURCE_ROUTERS: recovery probes
 * run as an ordinary user and must not call admin-only reads.
 */
export const safetyRouter = router({
  report: spaceProcedure
    .input(
      z.object({
        targetType: z.enum(SAFETY_TARGET_TYPES),
        targetId: id,
        // Members choose from the fixed list the app shows; free text is for admin actions only.
        reason: z.enum(REPORT_REASONS),
      }),
    )
    .mutation(({ ctx, input }) =>
      submitSafetyReport(
        ctx.user.id,
        input.targetType,
        input.targetId,
        input.reason,
      ),
    ),

  adminQueue: adminProcedure
    .input(
      z
        .object({
          status: z.enum(["open", "actioned", "dismissed"]).optional(),
          cursor: id.optional(),
          limit: z.number().int().min(1).max(100).optional(),
        })
        .optional(),
    )
    .query(({ input }) => listSafetyQueue(input ?? {})),

  adminResolve: adminProcedure
    .input(
      z.object({
        reportId: id,
        action: z.enum(["dismiss", "takedown", "suspend"]),
        note,
      }),
    )
    .mutation(({ ctx, input }) => resolveSafetyReport(ctx.user.id, input)),

  adminTakedown: adminProcedure
    .input(
      z.object({
        targetType: z.enum(TAKEDOWN_TARGET_TYPES),
        targetId: id,
        reason,
      }),
    )
    .mutation(({ ctx, input }) =>
      takedownContent(
        ctx.user.id,
        input.targetType,
        input.targetId,
        input.reason,
      ),
    ),

  adminRestore: adminProcedure
    .input(
      z.object({
        targetType: z.enum(TAKEDOWN_TARGET_TYPES),
        targetId: id,
        note,
      }),
    )
    .mutation(({ ctx, input }) =>
      restoreContent(ctx.user.id, input.targetType, input.targetId, input.note),
    ),

  adminSuspend: adminProcedure
    .input(z.object({ userId: id, reason }))
    .mutation(({ ctx, input }) =>
      suspendAccount(ctx.user.id, input.userId, input.reason),
    ),

  adminUnsuspend: adminProcedure
    .input(z.object({ userId: id, note }))
    .mutation(({ ctx, input }) =>
      unsuspendAccount(ctx.user.id, input.userId, input.note),
    ),
});

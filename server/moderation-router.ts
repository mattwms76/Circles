import { z } from "zod";
import {
  MODERATION_APPEAL_NOTE_MAX,
  MODERATION_APPEAL_REASON_MAX,
  MODERATION_NOTE_MAX,
  MODERATION_PAGE_MAX,
  moderationNote,
  moderationTextLength,
} from "../shared/moderation";
import { router } from "./_core/trpc";
import { spaceProcedure } from "./age-gate";
import { infiniteQueryDirection } from "./infinite-query-input";
import {
  decideModerationAppeal,
  getModerationCaseDetail,
  listModerationCases,
  resolveModerationCase,
  submitModerationAppeal,
} from "./moderation-service";
import { apiError } from "./api-error";

const id = z.number().int().positive().max(2_147_483_647);
const scope = z.object({ circleId: id, viewerScope: id }).strict();
const cursor = z.object({ id }).strict();
const note = z
  .string()
  .transform(moderationNote)
  .refine(
    (value) => moderationTextLength(value) <= MODERATION_NOTE_MAX,
    "Resolution note is too long",
  );

export const moderationListInput = scope
  .extend({
    filter: z.enum(["open", "resolved"]),
    cursor: cursor.optional(),
    limit: z.number().int().min(1).max(MODERATION_PAGE_MAX).optional(),
    direction: infiniteQueryDirection,
  })
  .strict();
export const moderationDetailInput = scope.extend({ caseId: id }).strict();
export const moderationResolveInput = scope
  .extend({ caseId: id, decision: z.enum(["keep", "remove"]), note })
  .strict();
const appealReason = z
  .string()
  .transform(moderationNote)
  .refine(
    (value) =>
      value.length > 0 &&
      moderationTextLength(value) <= MODERATION_APPEAL_REASON_MAX,
    "Appeal reason is required and must be 500 characters or fewer",
  );
const appealNote = z
  .string()
  .transform(moderationNote)
  .refine(
    (value) => moderationTextLength(value) <= MODERATION_APPEAL_NOTE_MAX,
    "Appeal decision note is too long",
  );
export const moderationAppealInput = scope
  .extend({ caseId: id, reason: appealReason })
  .strict();
export const moderationAppealDecisionInput = scope
  .extend({
    caseId: id,
    decision: z.enum(["uphold", "overturn"]),
    note: appealNote,
  })
  .strict();

function assertViewerScope(viewerId: number, viewerScope: number): void {
  if (viewerScope !== viewerId) {
    apiError("CONFLICT", "Account changed. Please try again.");
  }
}

/** Current protected context is authoritative; viewerScope is only an account-cache affinity key. */
export const moderationRouter = router({
  list: spaceProcedure.input(moderationListInput).query(({ ctx, input }) => {
    assertViewerScope(ctx.user.id, input.viewerScope);
    return listModerationCases(ctx.user.id, input);
  }),
  detail: spaceProcedure
    .input(moderationDetailInput)
    .query(({ ctx, input }) => {
      assertViewerScope(ctx.user.id, input.viewerScope);
      return getModerationCaseDetail(ctx.user.id, input);
    }),
  resolve: spaceProcedure
    .input(moderationResolveInput)
    .mutation(({ ctx, input }) => {
      assertViewerScope(ctx.user.id, input.viewerScope);
      return resolveModerationCase(ctx.user.id, input);
    }),
  submitAppeal: spaceProcedure
    .input(moderationAppealInput)
    .mutation(({ ctx, input }) => {
      assertViewerScope(ctx.user.id, input.viewerScope);
      return submitModerationAppeal(ctx.user.id, input);
    }),
  decideAppeal: spaceProcedure
    .input(moderationAppealDecisionInput)
    .mutation(({ ctx, input }) => {
      assertViewerScope(ctx.user.id, input.viewerScope);
      return decideModerationAppeal(ctx.user.id, input);
    }),
});

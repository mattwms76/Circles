import { z } from "zod";
import { ACTIVITY_ID_MAX, ACTIVITY_PAGE_MAX } from "../shared/activity";
import { router } from "./_core/trpc";
import { infiniteQueryDirection } from "./infinite-query-input";
import { spaceProcedure } from "./age-gate";
import {
  getActivityPreferences,
  getActivityUnread,
  listActivity,
  markActivityRead,
  markAllActivityRead,
  resolveActivityTarget,
  setActivityCircleMuted,
  updateActivityCategories,
} from "./activity-service";

const id = z.number().int().min(1).max(ACTIVITY_ID_MAX);
const scope = z.object({ viewerScope: id.optional() }).strict();
const listInput = scope
  .extend({
    limit: z.number().int().min(1).max(ACTIVITY_PAGE_MAX).optional(),
    cursor: z.object({ beforeId: id }).strict().optional(),
    direction: infiniteQueryDirection,
  })
  .strict();
const preferencesInput = scope.extend({ circleId: id.optional() }).strict();
const itemInput = scope.extend({ id }).strict();
const markAllInput = scope
  .extend({ throughId: z.number().int().min(0).max(ACTIVITY_ID_MAX) })
  .strict();
const categoriesInput = scope
  .extend({
    commentsEnabled: z.boolean().optional(),
    membershipApprovalsEnabled: z.boolean().optional(),
  })
  .strict()
  .refine(
    (value) =>
      value.commentsEnabled !== undefined ||
      value.membershipApprovalsEnabled !== undefined,
    { message: "Choose at least one activity category" },
  );
const circleMutedInput = scope
  .extend({ circleId: id, muted: z.boolean() })
  .strict();

/** Recipient-only inbox procedures; `viewerScope` rejects stale account cache affinity only. */
export const activityRouter = router({
  list: spaceProcedure
    .input(listInput.optional())
    .query(({ ctx, input }) => listActivity(ctx.user.id, input ?? {})),
  unreadCount: spaceProcedure
    .input(scope.optional())
    .query(({ ctx, input }) => getActivityUnread(ctx.user.id, input ?? {})),
  preferences: spaceProcedure
    .input(preferencesInput.optional())
    .query(({ ctx, input }) =>
      getActivityPreferences(ctx.user.id, input ?? {}),
    ),
  resolveTarget: spaceProcedure
    .input(itemInput)
    .query(({ ctx, input }) => resolveActivityTarget(ctx.user.id, input)),
  markRead: spaceProcedure
    .input(itemInput)
    .mutation(({ ctx, input }) => markActivityRead(ctx.user.id, input)),
  markAllRead: spaceProcedure
    .input(markAllInput)
    .mutation(({ ctx, input }) => markAllActivityRead(ctx.user.id, input)),
  updateCategories: spaceProcedure
    .input(categoriesInput)
    .mutation(({ ctx, input }) => updateActivityCategories(ctx.user.id, input)),
  setCircleMuted: spaceProcedure
    .input(circleMutedInput)
    .mutation(({ ctx, input }) => setActivityCircleMuted(ctx.user.id, input)),
});

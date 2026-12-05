import { z } from "zod";
import { publicProcedure } from "./_core/trpc";
import { spaceProcedure } from "./age-gate";
import { apiError } from "./api-error";
import { id } from "./social-router-inputs";
import {
  CIRCLE_INVITE_MIN_TTL_SECONDS,
  CIRCLE_INVITE_MAX_TTL_SECONDS,
  CIRCLE_INVITE_MAX_USES,
} from "../shared/circle-invites";
import {
  createCircleInvite,
  previewCircleInvite,
  acceptCircleInvite,
  revokeCircleInvite,
  listCircleInvitesPage,
} from "./social-circle-invites";

// Invalid bounded tokens deliberately reach the preview service's indistinguishable unavailable DTO.
export const circleInviteTokenInput = z
  .object({ token: z.string().max(128), viewerScope: id.nullable().optional() })
  .strict();
export const circleInviteCreateInput = z
  .object({
    circleId: id,
    viewerScope: id.optional(),
    expiresInSeconds: z
      .number()
      .int()
      .min(CIRCLE_INVITE_MIN_TTL_SECONDS)
      .max(CIRCLE_INVITE_MAX_TTL_SECONDS)
      .optional(),
    maxUses: z.number().int().min(1).max(CIRCLE_INVITE_MAX_USES).optional(),
  })
  .strict();
export const circleInviteRevokeInput = z
  .object({ circleId: id, inviteId: id, viewerScope: id.optional() })
  .strict();
function assertAffinity(
  actorId: number | null,
  viewerScope: number | null | undefined,
) {
  if (viewerScope !== undefined && viewerScope !== actorId)
    apiError("FORBIDDEN", "Account changed. Please try again.");
}
export const socialInviteProcedures = {
  invitesPage: spaceProcedure
    .input(
      z
        .object({
          circleId: id,
          cursor: id.optional(),
          direction: z.enum(["forward", "backward"]).optional(),
          viewerScope: id.optional(),
        })
        .strict(),
    )
    .query(({ ctx, input }) => {
      assertAffinity(ctx.user.id, input.viewerScope);
      return listCircleInvitesPage(ctx.user.id, input.circleId, input.cursor);
    }),
  createInvite: spaceProcedure
    .input(circleInviteCreateInput)
    .mutation(({ ctx, input }) => {
      assertAffinity(ctx.user.id, input.viewerScope);
      return createCircleInvite(ctx.user.id, input);
    }),
  previewInvite: publicProcedure
    .input(circleInviteTokenInput)
    .query(({ ctx, input }) => {
      if (ctx.authUnavailable)
        apiError("SERVICE_UNAVAILABLE", "Sign-in could not be checked");
      if (ctx.user?.isCron) apiError("UNAUTHORIZED", "Sign-in required");
      const actorId = ctx.user?.id ?? null;
      assertAffinity(actorId, input.viewerScope);
      return previewCircleInvite(actorId, input.token);
    }),
  acceptInvite: spaceProcedure
    .input(circleInviteTokenInput)
    .mutation(({ ctx, input }) => {
      assertAffinity(ctx.user.id, input.viewerScope);
      return acceptCircleInvite(ctx.user.id, input.token);
    }),
  revokeInvite: spaceProcedure
    .input(circleInviteRevokeInput)
    .mutation(({ ctx, input }) => {
      assertAffinity(ctx.user.id, input.viewerScope);
      return revokeCircleInvite(ctx.user.id, input.circleId, input.inviteId);
    }),
};

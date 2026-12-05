import { d6Copy } from "../../lib/design-d6-copy";
import { useSafetyActionScope } from "../use-safety-action-scope";
import { confirmAction } from "../../components/safety-actions";
import {
  circleManageActionTarget,
  type CircleManageAction,
  type CircleManagePendingAction,
} from "@/lib/circle-layout";

import type { useCircleBase } from "./use-circle-base";
import type { useCircleData } from "./use-circle-data";
import type { useCircleMembership } from "./use-circle-membership";
import { CircleManageOutcome } from "./shared";
import { t } from "../../lib/i18n";

type CircleData = ReturnType<typeof useCircleData>;
type CircleMemberItem = CircleData["memberItems"][number];
type CircleFeedItem = CircleData["feedItems"][number];

export function useCircleManage(
  ctx: Pick<
    ReturnType<typeof useCircleBase>,
    | "circleActionScope"
    | "circleId"
    | "homeEditorScope"
    | "isCurrentCircleActionScope"
    | "manageActionFlight"
    | "mountedMembershipScope"
    | "pendingManageActions"
    | "setManageOutcome"
    | "setPendingManageActions"
    | "user"
  > &
    Pick<
      ReturnType<typeof useCircleData>,
      | "canManageCircleContents"
      | "currentHome"
      | "feed"
      | "homeScopeKey"
      | "homeUi"
      | "isAdmin"
    > &
    Pick<
      ReturnType<typeof useCircleMembership>,
      | "approve"
      | "decline"
      | "deletePost"
      | "refresh"
      | "remove"
      | "role"
      | "utils"
    >,
) {
  const {
    approve,
    canManageCircleContents,
    circleActionScope,
    circleId,
    currentHome,
    decline,
    deletePost,
    feed,
    homeEditorScope,
    homeScopeKey,
    homeUi,
    isAdmin,
    isCurrentCircleActionScope,
    manageActionFlight,
    mountedMembershipScope,
    pendingManageActions,
    refresh,
    remove,
    role,
    setManageOutcome,
    setPendingManageActions,
    utils,
    user,
  } = ctx;
  const safetyScope = useSafetyActionScope(
    user?.id ?? null,
    circleActionScope ?? "unavailable",
    canManageCircleContents && circleActionScope !== null,
  );
  type ProtectedAction = CircleManagePendingAction & {
    boundary: NonNullable<ReturnType<typeof safetyScope.capture>>;
  };
  const isCurrentAction = (action: ProtectedAction) =>
    isCurrentCircleActionScope(action.operation) &&
    safetyScope.isCurrent(action.boundary);
  const beginManageAction = (
    action: CircleManageAction,
    targetKind: "member" | "post",
    targetId: number,
  ) => {
    const boundary = safetyScope.capture();
    const operation = mountedMembershipScope.current;
    const target = circleManageActionTarget(targetKind, targetId);
    if (
      !boundary ||
      !canManageCircleContents ||
      !operation ||
      operation.scope !== circleActionScope ||
      !target
    ) {
      return null;
    }

    const pendingAction = { action, operation, target, boundary };
    if (!manageActionFlight.current.start(pendingAction)) return null;

    setPendingManageActions((current) => [...current, pendingAction]);
    setManageOutcome(null);
    return pendingAction;
  };
  const finishManageAction = (pendingAction: ProtectedAction) => {
    manageActionFlight.current.finish(pendingAction);
    if (!isCurrentAction(pendingAction)) return false;

    setPendingManageActions((current) =>
      current.filter((action) => action !== pendingAction),
    );
    return true;
  };
  const completeManageAction = (
    pendingAction: ProtectedAction,
    outcome: Omit<CircleManageOutcome, "operation">,
  ) => {
    if (!finishManageAction(pendingAction)) return;
    setManageOutcome({ operation: pendingAction.operation, ...outcome });
  };
  const updateMemberRole = (member: CircleMemberItem) => {
    const pendingAction = beginManageAction(
      "set-member-role",
      "member",
      member.user.id,
    );
    if (!pendingAction) return;

    const removesModeratorRole = member.role === "moderator";
    role.mutate(
      {
        circleId,
        userId: member.user.id,
        role: removesModeratorRole ? "member" : "moderator",
      },
      {
        onSuccess: () => {
          completeManageAction(pendingAction, {
            tone: "success",
            message: removesModeratorRole
              ? t("circle.isNowAMember", { name: member.user.name })
              : t("circle.isNowAModerator", { name: member.user.name }),
          });
          if (isCurrentAction(pendingAction)) refresh();
        },
        onError: () =>
          completeManageAction(pendingAction, {
            tone: "error",
            message: t("circle.weCouldntUpdateSRoleTry", {
              name: member.user.name,
            }),
          }),
      },
    );
  };
  const removeManagedMember = (member: CircleMemberItem) => {
    const pendingAction = beginManageAction(
      "remove-member",
      "member",
      member.user.id,
    );
    if (!pendingAction) return;

    const declinesRequest = member.role === "pending";
    // A pending request is declined, never removed: removal bans, a decline lets them ask again.
    void (async () => {
      if (!declinesRequest) {
        const ok = await confirmAction(
          d6Copy("removeMemberTitle", {
            name: member.user.name,
            identity: member.user.handle?.trim()
              ? `@${member.user.handle.trim()}`
              : d6Copy("memberIdentity", { id: member.user.id }),
          }),
          d6Copy("removeMemberConsequence"),
          t("moderation.remove"),
        );
        if (!ok || !isCurrentAction(pendingAction)) {
          finishManageAction(pendingAction);
          return;
        }
      }
      (declinesRequest ? decline : remove).mutate(
        {
          circleId,
          userId: member.user.id,
          ...(!declinesRequest
            ? { viewerScope: pendingAction.boundary.actorId }
            : {}),
        },
        {
          onSuccess: () => {
            completeManageAction(pendingAction, {
              tone: "success",
              message: declinesRequest
                ? t("circle.sRequestWasDeclined", { name: member.user.name })
                : t("circle.wasRemovedFromTheCircle", {
                    name: member.user.name,
                  }),
            });
            if (isCurrentAction(pendingAction)) refresh();
          },
          onError: () =>
            completeManageAction(pendingAction, {
              tone: "error",
              message: declinesRequest
                ? t("circle.weCouldntDeclineSRequestTry", {
                    name: member.user.name,
                  })
                : t("circle.weCouldntRemoveTryAgain", {
                    name: member.user.name,
                  }),
            }),
        },
      );
    })();
  };
  const approveManagedMember = (member: CircleMemberItem) => {
    const pendingAction = beginManageAction(
      "approve-member",
      "member",
      member.user.id,
    );
    if (!pendingAction) return;

    approve.mutate(
      { circleId, userId: member.user.id },
      {
        onSuccess: () => {
          completeManageAction(pendingAction, {
            tone: "success",
            message: t("circle.isNowInYourCircle", { name: member.user.name }),
          });
          if (isCurrentAction(pendingAction)) refresh();
        },
        onError: () =>
          completeManageAction(pendingAction, {
            tone: "error",
            message: t("circle.weCouldntApproveSRequestTry", {
              name: member.user.name,
            }),
          }),
      },
    );
  };
  const removeManagedPost = (post: CircleFeedItem) => {
    const pendingAction = beginManageAction("delete-post", "post", post.id);
    if (!pendingAction) return;

    void (async () => {
      const ok = await confirmAction(
        t("moderation.removeThisMoment"),
        t("safety.itWillDisappearForEveryone"),
        t("moderation.remove"),
      );
      if (!ok || !isCurrentAction(pendingAction)) {
        finishManageAction(pendingAction);
        return;
      }
      deletePost.mutate(
        { postId: post.id, viewerScope: pendingAction.boundary.actorId },
        {
          onSuccess: () => {
            completeManageAction(pendingAction, {
              tone: "success",
              message: t("circle.thePostWasRemovedFromThe"),
            });
            if (!isCurrentAction(pendingAction)) return;
            void feed.refetch();
            void utils.circleHome.get.invalidate({ circleId });
            void utils.social.feedPage.invalidate({
              filter: "for-you",
              circleId,
              limit: 20,
            });
          },
          onError: () =>
            completeManageAction(pendingAction, {
              tone: "error",
              message: t("circle.weCouldntRemoveThatPostTry"),
            }),
        },
      );
    })();
  };
  const getPendingManageAction = (target: string | null) =>
    pendingManageActions.find(
      (action) =>
        action.target === target &&
        action.operation.scope === circleActionScope,
    );
  const canManageHome = homeUi.canEdit;
  const homeManagementWasDenied =
    homeUi.isAuthorityAvailable && currentHome?.canManage === false;
  // A fresh server denial hides the keyed editor and clears its local draft.
  // Errors and routine refetches retain it because authority is unavailable.
  const homeEditorIsOpen =
    homeEditorScope === homeScopeKey && !homeManagementWasDenied;
  const manageTabAvailable = isAdmin || canManageHome || homeEditorIsOpen;

  return {
    approveManagedMember,
    canManageHome,
    getPendingManageAction,
    homeEditorIsOpen,
    manageTabAvailable,
    removeManagedMember,
    removeManagedPost,
    updateMemberRole,
  };
}

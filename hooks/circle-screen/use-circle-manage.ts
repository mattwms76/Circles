import {
  circleManageActionTarget,
  type CircleManageAction,
  type CircleManagePendingAction,
} from "@/lib/circle-layout";

import type { useCircleBase } from "./use-circle-base";
import type { useCircleData } from "./use-circle-data";
import type { useCircleMembership } from "./use-circle-membership";
import { CircleManageOutcome } from "./shared";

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
      "approve" | "deletePost" | "refresh" | "remove" | "role" | "utils"
    >,
) {
  const {
    approve,
    canManageCircleContents,
    circleActionScope,
    circleId,
    currentHome,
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
  } = ctx;
  const beginManageAction = (
    action: CircleManageAction,
    targetKind: "member" | "post",
    targetId: number,
  ) => {
    const operation = mountedMembershipScope.current;
    const target = circleManageActionTarget(targetKind, targetId);
    if (
      !canManageCircleContents ||
      !operation ||
      operation.scope !== circleActionScope ||
      !target
    ) {
      return null;
    }

    const pendingAction = { action, operation, target };
    if (!manageActionFlight.current.start(pendingAction)) return null;

    setPendingManageActions((current) => [...current, pendingAction]);
    setManageOutcome(null);
    return pendingAction;
  };
  const finishManageAction = (pendingAction: CircleManagePendingAction) => {
    manageActionFlight.current.finish(pendingAction);
    if (!isCurrentCircleActionScope(pendingAction.operation)) return false;

    setPendingManageActions((current) =>
      current.filter((action) => action !== pendingAction),
    );
    return true;
  };
  const completeManageAction = (
    pendingAction: CircleManagePendingAction,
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
              ? `${member.user.name} is now a member.`
              : `${member.user.name} is now a moderator.`,
          });
          if (isCurrentCircleActionScope(pendingAction.operation)) refresh();
        },
        onError: () =>
          completeManageAction(pendingAction, {
            tone: "error",
            message: `We couldn’t update ${member.user.name}’s role. Try again.`,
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
    remove.mutate(
      { circleId, userId: member.user.id },
      {
        onSuccess: () => {
          completeManageAction(pendingAction, {
            tone: "success",
            message: declinesRequest
              ? `${member.user.name}’s request was declined.`
              : `${member.user.name} was removed from the circle.`,
          });
          if (isCurrentCircleActionScope(pendingAction.operation)) refresh();
        },
        onError: () =>
          completeManageAction(pendingAction, {
            tone: "error",
            message: declinesRequest
              ? `We couldn’t decline ${member.user.name}’s request. Try again.`
              : `We couldn’t remove ${member.user.name}. Try again.`,
          }),
      },
    );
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
            message: `${member.user.name} is now in your circle.`,
          });
          if (isCurrentCircleActionScope(pendingAction.operation)) refresh();
        },
        onError: () =>
          completeManageAction(pendingAction, {
            tone: "error",
            message: `We couldn’t approve ${member.user.name}’s request. Try again.`,
          }),
      },
    );
  };
  const removeManagedPost = (post: CircleFeedItem) => {
    const pendingAction = beginManageAction("delete-post", "post", post.id);
    if (!pendingAction) return;

    deletePost.mutate(
      { postId: post.id },
      {
        onSuccess: () => {
          completeManageAction(pendingAction, {
            tone: "success",
            message: "The post was removed from the circle.",
          });
          if (!isCurrentCircleActionScope(pendingAction.operation)) return;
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
            message: "We couldn’t remove that post. Try again.",
          }),
      },
    );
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

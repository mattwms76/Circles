import { useCircleMutations } from "../use-circle-mutations";
import { trpc } from "@/lib/trpc";
import { isPendingAccountResourceScope } from "@/lib/batch3-account-resource-scope";
import { invalidateCircleDirectories } from "@/lib/source-query-invalidation";
import {
  a26MembershipIntent,
  a26MembershipNotice,
  captureA26CircleChatOperation,
  isCurrentA26CircleChatOperation,
} from "../../lib/circle-ui";
import type { useCircleBase } from "./use-circle-base";
import type { useCircleData } from "./use-circle-data";
import { errorReasonMessage } from "../../lib/error-reason";
import { t } from "../../lib/i18n";

export function useCircleMembership(
  ctx: Pick<
    ReturnType<typeof useCircleBase>,
    | "chatFlight"
    | "circleActionScope"
    | "circleId"
    | "isCurrentCircleActionScope"
    | "membershipFlight"
    | "mountedMembershipScope"
    | "notify"
    | "pendingChatScope"
    | "pendingMembershipScope"
    | "requireAuth"
    | "router"
    | "setMembershipError"
    | "setPendingChatScope"
    | "setPendingMembershipScope"
  > &
    Pick<ReturnType<typeof useCircleData>, "circle" | "feed" | "group">,
) {
  const {
    chatFlight,
    circle,
    circleActionScope,
    circleId,
    feed,
    group,
    isCurrentCircleActionScope,
    membershipFlight,
    mountedMembershipScope,
    notify,
    pendingChatScope,
    pendingMembershipScope,
    requireAuth,
    router,
    setMembershipError,
    setPendingChatScope,
    setPendingMembershipScope,
  } = ctx;
  const utils = trpc.useUtils();
  const { membership, chat, role, remove, approve, decline, deletePost } =
    useCircleMutations();
  const refresh = () => {
    void circle.refetch();
    // The members and Banned lists refetch when their tab is next shown.
    void utils.social.membersPage.invalidate(
      { circleId },
      { refetchType: "none" },
    );
    void utils.social.bansPage.invalidate(
      { circleId },
      { refetchType: "none" },
    );
    void feed.refetch();
    void utils.circleHome.get.invalidate({ circleId });
    void invalidateCircleDirectories(utils);
  };
  const isMembershipPending = isPendingAccountResourceScope(
    pendingMembershipScope,
    circleActionScope,
  );
  const updateMembership = (joined: boolean) => {
    const intent = a26MembershipIntent(joined, group?.role);
    requireAuth(() => {
      const capturedScope = mountedMembershipScope.current;
      if (
        !capturedScope ||
        capturedScope.scope !== circleActionScope ||
        !membershipFlight.current.start(capturedScope)
      ) {
        return;
      }
      setPendingMembershipScope(capturedScope.scope);
      setMembershipError((current) =>
        current?.scope === capturedScope.scope ? null : current,
      );
      membership.mutate(
        { circleId, joined },
        {
          onSuccess: (result) => {
            membershipFlight.current.finish(capturedScope);
            if (!isCurrentCircleActionScope(capturedScope)) return;
            setPendingMembershipScope((current) =>
              current === capturedScope.scope ? null : current,
            );
            refresh();
            notify(
              a26MembershipNotice({
                intent,
                joined: result.joined,
                role: result.role,
              }),
              "success",
            );
          },
          onError: (error) => {
            membershipFlight.current.finish(capturedScope);
            if (!isCurrentCircleActionScope(capturedScope)) return;
            setPendingMembershipScope((current) =>
              current === capturedScope.scope ? null : current,
            );
            setMembershipError({
              scope: capturedScope.scope,
              message: errorReasonMessage(
                error,
                t("circle.weCouldntUpdateYourMembership"),
              ),
            });
          },
        },
      );
    });
  };
  const isChatPending = isPendingAccountResourceScope(
    pendingChatScope,
    circleActionScope,
  );
  const openCircleChat = () => {
    const operation = captureA26CircleChatOperation({
      mountedOperation: mountedMembershipScope.current,
      currentScope: circleActionScope,
      circleId,
      circleName: group?.name,
    });
    if (!operation || !chatFlight.current.start(operation)) return;

    setPendingChatScope(operation.operation.scope);
    chat.mutate(
      { circleId: operation.circleId },
      {
        onSuccess: (result) => {
          chatFlight.current.finish(operation);
          if (
            !isCurrentA26CircleChatOperation({
              capturedOperation: operation,
              mountedOperation: mountedMembershipScope.current,
              currentScope: circleActionScope,
            })
          ) {
            return;
          }
          setPendingChatScope((current) =>
            current === operation.operation.scope ? null : current,
          );
          router.push(
            `/chat/${result.id}?name=${encodeURIComponent(operation.circleName)}`,
          );
        },
        onError: () => {
          chatFlight.current.finish(operation);
          if (
            !isCurrentA26CircleChatOperation({
              capturedOperation: operation,
              mountedOperation: mountedMembershipScope.current,
              currentScope: circleActionScope,
            })
          ) {
            return;
          }
          setPendingChatScope((current) =>
            current === operation.operation.scope ? null : current,
          );
          notify(t("circle.weCouldntOpenTheCircleChat"), "error");
        },
      },
    );
  };

  return {
    approve,
    decline,
    deletePost,
    isChatPending,
    isMembershipPending,
    openCircleChat,
    refresh,
    remove,
    role,
    updateMembership,
    utils,
  };
}

import { useEffect, useRef, useState } from "react";
import { Pressable, useWindowDimensions, View } from "react-native";
import { Image } from "@/components/media-image";
import { useLocalSearchParams, useRouter } from "expo-router";
import { trpc } from "@/lib/trpc";
import { useCircles } from "@/hooks/circles-context";
import {
  batch3AccountResourceScope,
  isPendingAccountResourceScope,
  createBatch3AccountResourceSingleFlight,
  isCurrentBatch3AccountResourceOperation,
  type Batch3AccountResourceOperation,
} from "@/lib/batch3-account-resource-scope";
import {
  circleManageActionTarget,
  createCircleManageActionSingleFlight,
  type CircleManageAction,
  type CircleManagePendingAction,
} from "@/lib/design31-circle";
import { resolveFnd001QueryDisplayState } from "@/lib/fnd001-query-display-state";
import {
  resolveD28012CirclePageDisplayStates,
  type D28012CirclePageDisplayState,
} from "@/lib/d28-012-circle-pages";
import {
  createD28013ManagePostDisclosure,
  isCurrentD28013ManagePostDisclosure,
  type D28013ManagePostDisclosure,
} from "@/lib/d28-013-manage-post-disclosure";
import { parsePositiveSafeId } from "@/lib/feed-ui-helpers";
import { invalidateCircleDirectories } from "@/lib/source-query-invalidation";
import {
  a26MembershipIntent,
  a26MembershipNotice,
  captureA26CircleChatOperation,
  createA26CircleChatSingleFlight,
  isCurrentA26CircleChatOperation,
} from "../../lib/a26-circle-ui";
import { AppShell } from "@/components/app-shell";
import {
  CircleHomeEditor,
  CircleHomePanel,
} from "@/components/circle-home-panel";
import { CircleActivityPreference } from "@/components/activity-preferences";
import { PostCard } from "@/components/post-card";
import { countLabel } from "../../lib/count-copy";
import { StatusMessage } from "@/components/status-message";
import { UserAvatar } from "@/components/user-avatar";
import { SPACE } from "../../lib/ui-scales";
import {
  canReadCircleHome,
  circleHomeScopeKey,
  resolveCircleHomeUiState,
} from "@/lib/circle-home-ui";
import { canUseCircleActivityPreferences } from "@/lib/activity-ui";
import {
  Heading,
  Button,
  C,
  Empty,
  Icon,
  Loading,
  Pill,
  s,
  T,
} from "@/components/circles-ui";

type MembershipError = { scope: string; message: string };
type CircleManageOutcome = {
  operation: Batch3AccountResourceOperation;
  message: string;
  tone: "success" | "error";
};

function CircleRetainedPageRecovery({
  displayState,
  itemName,
  onRetryNextPage,
  onRefresh,
}: {
  displayState: D28012CirclePageDisplayState;
  itemName: string;
  onRetryNextPage: () => void;
  onRefresh: () => void;
}) {
  if (!displayState.showRetainedError || !displayState.retryMode) return null;

  const isContinuationError = displayState.retryMode === "next";
  return (
    <View style={{ gap: 8, marginTop: 8 }}>
      <StatusMessage
        message={
          isContinuationError
            ? `We couldn’t load more ${itemName}. The ${itemName} already here are still available.`
            : `We couldn’t refresh ${itemName}. The ${itemName} already here are still available.`
        }
        tone="error"
      />
      <Button
        title={
          isContinuationError
            ? `Retry loading more ${itemName}`
            : `Refresh ${itemName}`
        }
        secondary
        onPress={isContinuationError ? onRetryNextPage : onRefresh}
        style={{ alignSelf: "flex-start" }}
      />
    </View>
  );
}

export default function CircleScreen() {
  const { id } = useLocalSearchParams<{ id?: string | string[] }>();
  const routeCircleId = parsePositiveSafeId(id);
  const { user } = useCircles();
  const circleScope = batch3AccountResourceScope(
    user?.id,
    `circle:${routeCircleId ?? 0}`,
  );

  return (
    <CircleScreenInstance
      key={circleScope ?? `guest:circle:${routeCircleId ?? 0}`}
    />
  );
}

function CircleScreenInstance() {
  const { id } = useLocalSearchParams<{ id?: string | string[] }>();
  const routeCircleId = parsePositiveSafeId(id);
  const circleId = routeCircleId ?? 0;
  const router = useRouter();
  const { width } = useWindowDimensions();
  const narrowActions = width < 390;
  const compactIntro = width <= 390;
  const phone = width < 600;
  const coverAspectRatio = phone ? 2 : 3;
  const [descriptionExpanded, setDescriptionExpanded] = useState(false);
  const { user, requireAuth, notify } = useCircles();
  const circleActionScope = batch3AccountResourceScope(
    user?.id,
    `circle:${circleId}`,
  );
  const mountedMembershipScope = useRef<Batch3AccountResourceOperation | null>(
    null,
  );
  const membershipGeneration = useRef(0);
  const membershipFlight = useRef(createBatch3AccountResourceSingleFlight());
  const chatFlight = useRef(createA26CircleChatSingleFlight());
  const manageActionFlight = useRef(createCircleManageActionSingleFlight());
  const [pendingMembershipScope, setPendingMembershipScope] = useState<
    string | null
  >(null);
  const [pendingChatScope, setPendingChatScope] = useState<string | null>(null);
  const [pendingManageActions, setPendingManageActions] = useState<
    CircleManagePendingAction[]
  >([]);
  const [expandedManagePostDisclosure, setExpandedManagePostDisclosure] =
    useState<D28013ManagePostDisclosure | null>(null);
  const [membershipError, setMembershipError] =
    useState<MembershipError | null>(null);
  const [manageOutcome, setManageOutcome] =
    useState<CircleManageOutcome | null>(null);
  const [tab, setTab] = useState("Home");
  const [homeEditorScope, setHomeEditorScope] = useState<string | null>(null);
  const circle = trpc.social.circle.useQuery(
    { id: circleId },
    { enabled: !!routeCircleId },
  );
  const group = routeCircleId ? circle.data : undefined;
  const homeScope = { circleId, viewerId: user?.id ?? null };
  const homeScopeKey = circleHomeScopeKey(homeScope);
  const canReadHome = !!group && canReadCircleHome(group);
  const homeQueryEnabled =
    !!routeCircleId &&
    !!group &&
    canReadHome &&
    (group.privacy === "public" || !!user?.id);
  const home = trpc.circleHome.get.useQuery(
    { circleId, viewerScope: user?.id ?? null },
    {
      enabled: homeQueryEnabled,
      refetchOnMount: "always",
      retry: false,
      staleTime: 0,
    },
  );
  const homeUi = resolveCircleHomeUiState({
    home: home.data,
    scope: homeScope,
    homeQueryEnabled,
    isError: home.isError,
    isFetchedAfterMount: home.isFetchedAfterMount,
    isFetching: home.isFetching,
  });
  const currentHome = homeUi.home;
  const refetchHome = home.refetch;

  useEffect(() => {
    if (!circleActionScope) {
      mountedMembershipScope.current = null;
      return;
    }

    const operation = {
      scope: circleActionScope,
      generation: membershipGeneration.current + 1,
    };
    membershipGeneration.current = operation.generation;
    mountedMembershipScope.current = operation;

    return () => {
      if (
        isCurrentBatch3AccountResourceOperation(
          mountedMembershipScope.current,
          operation,
        )
      ) {
        mountedMembershipScope.current = null;
      }
    };
  }, [circleActionScope]);

  const isCurrentCircleActionScope = (
    capturedScope: Batch3AccountResourceOperation,
  ) =>
    isCurrentBatch3AccountResourceOperation(
      mountedMembershipScope.current,
      capturedScope,
    );

  useEffect(() => {
    if (homeQueryEnabled) void refetchHome();
  }, [homeQueryEnabled, homeScopeKey, refetchHome]);

  const circleDisplayState = resolveFnd001QueryDisplayState({
    isLoading: circle.isLoading,
    isError: circle.isError,
    hasContent: !!group,
  });
  const members = trpc.social.membersPage.useInfiniteQuery(
    { circleId, limit: 20 },
    {
      enabled:
        !!routeCircleId &&
        !!group &&
        (group.privacy === "public" || !!group.joined),
      getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
    },
  );
  const feed = trpc.social.feedPage.useInfiniteQuery(
    { filter: "for-you", circleId, limit: 20 },
    {
      enabled:
        !!routeCircleId &&
        !!group &&
        (group.privacy === "public" || !!group.joined),
      getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
    },
  );
  const memberItems = members.data?.pages.flatMap((page) => page.items) ?? [];
  const visibleMemberItems = memberItems.filter(
    (member) => member.role !== "pending",
  );
  const feedItems = feed.data?.pages.flatMap((page) => page.items) ?? [];
  const canReadCurrentCircleContents =
    !!routeCircleId &&
    !!group &&
    (group.privacy === "public" || !!group.joined);
  const {
    feed: feedDisplayState,
    members: membersDisplayState,
    manageMembers: manageMembersDisplayState,
    managePosts: managePostsDisplayState,
  } = resolveD28012CirclePageDisplayStates({
    canReadCurrentCircleContents,
    feed: {
      itemCount: feedItems.length,
      hasNextPage: !!feed.hasNextPage,
      isLoading: feed.isLoading,
      isError: feed.isError,
      isFetchNextPageError: feed.isFetchNextPageError,
      isRefetchError: feed.isRefetchError,
      error: feed.error,
    },
    members: {
      visibleItemCount: visibleMemberItems.length,
      manageableItemCount: memberItems.length,
      hasNextPage: !!members.hasNextPage,
      isLoading: members.isLoading,
      isError: members.isError,
      isFetchNextPageError: members.isFetchNextPageError,
      isRefetchError: members.isRefetchError,
      error: members.error,
    },
  });
  const isAdmin = group?.role === "owner" || group?.role === "moderator";
  const canManageCircleContents =
    isAdmin &&
    !membersDisplayState.isAuthorizationDenied &&
    !feedDisplayState.isAuthorizationDenied;
  const utils = trpc.useUtils();
  const refresh = () => {
    void circle.refetch();
    void members.refetch();
    void feed.refetch();
    void utils.circleHome.get.invalidate({ circleId });
    void invalidateCircleDirectories(utils);
  };
  const membership = trpc.social.setMembership.useMutation();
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
          onError: () => {
            membershipFlight.current.finish(capturedScope);
            if (!isCurrentCircleActionScope(capturedScope)) return;
            setPendingMembershipScope((current) =>
              current === capturedScope.scope ? null : current,
            );
            setMembershipError({
              scope: capturedScope.scope,
              message: "We couldn’t update your membership.",
            });
          },
        },
      );
    });
  };
  const chat = trpc.social.openCircleChat.useMutation();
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
          notify(
            "We couldn’t open the circle chat. Check your connection and try again.",
            "error",
          );
        },
      },
    );
  };
  const role = trpc.social.setRole.useMutation();
  const remove = trpc.social.removeMember.useMutation();
  const approve = trpc.social.approveMember.useMutation();
  const deletePost = trpc.social.deletePost.useMutation();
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
  const updateMemberRole = (member: (typeof memberItems)[number]) => {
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
  const removeManagedMember = (member: (typeof memberItems)[number]) => {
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
  const approveManagedMember = (member: (typeof memberItems)[number]) => {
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
  const removeManagedPost = (post: (typeof feedItems)[number]) => {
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

  return (
    <AppShell title={routeCircleId && group ? group.name : "Circle"}>
      {!routeCircleId ? (
        <Empty
          title="This circle link isn’t valid."
          text="Find a circle that feels like home."
          action="Find circles"
          onAction={() => router.replace("/circles")}
        />
      ) : circleDisplayState === "loading" ? (
        <Loading />
      ) : circleDisplayState === "error" ? (
        <Empty
          title="We couldn’t load this circle."
          text="Check your connection and try again."
          action="Try again"
          onAction={() => void circle.refetch()}
        />
      ) : !group ? (
        <Empty
          title="This circle couldn’t be opened."
          text="It may no longer be available."
          action="Find circles"
          onAction={() => router.replace("/circles")}
        />
      ) : (
        <>
          <View
            style={[
              s.between,
              {
                alignItems: "flex-start",
                flexWrap: "wrap",
                gap: 8,
                marginBottom: 15,
              },
            ]}
          >
            <Pressable
              onPress={() =>
                router.canGoBack() ? router.back() : router.replace("/circles")
              }
              accessibilityRole="button"
              accessibilityLabel="Back to your people"
              style={[
                s.row,
                {
                  alignSelf: "flex-start",
                  flexGrow: 1,
                  flexShrink: 1,
                  gap: 7,
                  minHeight: 44,
                  minWidth: 0,
                },
              ]}
            >
              <Icon name="arrow-back" size={17} />
              <T
                numberOfLines={2}
                style={{ color: C.muted, fontSize: 12, lineHeight: 18 }}
              >
                Back to your people
              </T>
            </Pressable>
            <T style={[s.eyebrow, { alignSelf: "center", flexShrink: 1 }]}>
              CIRCLE SPACE
            </T>
          </View>
          <View
            style={{
              borderRadius: 20,
              overflow: "hidden",
              backgroundColor: C.sage,
            }}
          >
            <Image
              source={{ uri: group.image }}
              style={{ width: "100%", aspectRatio: coverAspectRatio }}
              contentFit="cover"
            />
            <View
              style={{
                position: "absolute",
                left: 17,
                top: 17,
                backgroundColor: "#FFFFFFE8",
                paddingVertical: 6,
                paddingHorizontal: 10,
                borderRadius: 8,
                maxWidth: "80%",
              }}
            >
              <T
                accessibilityLabel={group.category}
                numberOfLines={2}
                ellipsizeMode="tail"
                variant="eyebrow"
                style={{ color: C.secondary }}
              >
                {group.category.toUpperCase()}
              </T>
            </View>
          </View>
          <View
            style={{
              paddingVertical: compactIntro ? SPACE[16] : SPACE[24],
              gap: compactIntro ? SPACE[10] : SPACE[12],
            }}
          >
            <View style={[s.between, { gap: SPACE[10] }]}>
              <Heading
                testID="circle-title"
                variant={phone ? "title" : "display"}
                style={{ flex: 1, minWidth: 0 }}
              >
                {group.name}
              </Heading>
              <View
                accessible={false}
                importantForAccessibility="no-hide-descendants"
              >
                <Icon name="ellipse-outline" color={C.coral} size={30} />
              </View>
            </View>
            <View style={[s.row, { gap: 7 }]}>
              <Icon
                name={
                  group.privacy === "private"
                    ? "lock-closed-outline"
                    : "globe-outline"
                }
                size={14}
                color={C.muted}
              />
              <T
                style={{
                  flex: 1,
                  color: C.muted,
                  fontSize: 12,
                  lineHeight: 18,
                }}
              >
                {group.privacy === "private"
                  ? "Private circle"
                  : "Public circle"}{" "}
                · {countLabel(group.memberCount, "member")}
                {group.role && group.role !== "pending"
                  ? ` · You’re ${group.role === "owner" ? "the owner" : `a ${group.role}`}`
                  : ""}
              </T>
            </View>
            <View style={{ gap: SPACE[4] }}>
              <T
                testID="circle-description"
                variant="body"
                numberOfLines={
                  phone &&
                  group.description.length > 180 &&
                  !descriptionExpanded
                    ? 3
                    : undefined
                }
                ellipsizeMode="tail"
                style={{ color: C.muted }}
              >
                {group.description}
              </T>
              {phone && group.description.length > 180 && (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={
                    descriptionExpanded
                      ? "Collapse circle description"
                      : "Read the full circle description"
                  }
                  accessibilityState={{ expanded: descriptionExpanded }}
                  onPress={() =>
                    setDescriptionExpanded((expanded) => !expanded)
                  }
                  style={{
                    alignSelf: "flex-start",
                    minHeight: 48,
                    minWidth: 44,
                    justifyContent: "center",
                    borderWidth: 1,
                    borderColor: C.controlBorder,
                    borderRadius: 12,
                    paddingHorizontal: SPACE[16],
                    paddingVertical: SPACE[8],
                  }}
                >
                  <T variant="bodyStrong" style={{ textAlign: "center" }}>
                    {descriptionExpanded
                      ? "Show less about this circle"
                      : "Read about this circle"}
                  </T>
                </Pressable>
              )}
            </View>
            <View style={[s.row, { gap: SPACE[8], marginTop: SPACE[4] }]}>
              {group.joined ? (
                <>
                  <Button
                    title="Circle chat"
                    icon="chatbubble-ellipses-outline"
                    onPress={openCircleChat}
                    loading={isChatPending}
                    disabled={isChatPending}
                    style={{ flex: 1 }}
                  />
                  <Button
                    title="Share"
                    secondary
                    icon="add"
                    onPress={() => router.push(`/create?circleId=${circleId}`)}
                    style={{ flex: 1 }}
                  />
                </>
              ) : (
                <Button
                  title={
                    group.role === "pending"
                      ? "Membership requested"
                      : group.privacy === "private"
                        ? "Request to join"
                        : "Join this circle"
                  }
                  icon={group.role === "pending" ? "time-outline" : "add"}
                  loading={isMembershipPending}
                  disabled={group.role === "pending" || isMembershipPending}
                  onPress={() => updateMembership(true)}
                  style={{ flex: 1 }}
                />
              )}
            </View>
            {group.role === "pending" && (
              <Button
                title="Cancel membership request"
                secondary
                loading={isMembershipPending}
                disabled={isMembershipPending}
                onPress={() => updateMembership(false)}
              />
            )}
            {membershipError?.scope === circleActionScope && (
              <StatusMessage
                message={`${membershipError.message} Try again when you’re ready.`}
                tone="error"
                style={{ fontSize: 12, lineHeight: 18 }}
              />
            )}
          </View>
          <View
            testID="circle-sections"
            accessibilityLabel="Circle sections"
            style={[
              s.row,
              { flexWrap: "wrap", gap: SPACE[8], marginBottom: SPACE[20] },
            ]}
          >
            {[
              "Home",
              "Feed",
              "Members",
              "About",
              ...(manageTabAvailable ? ["Manage"] : []),
            ].map((item) => (
              <Pill
                key={item}
                title={item}
                selected={tab === item}
                onPress={() => setTab(item)}
              />
            ))}
          </View>
          {tab === "Home" && (
            <CircleHomePanel
              key={homeScopeKey}
              canRead={canReadHome}
              home={currentHome}
              isLoading={homeUi.isLoading}
              isError={homeUi.isError}
              onRetry={() => void home.refetch()}
              showSetupHints={canManageHome}
              onOpenFeed={() => setTab("Feed")}
            />
          )}
          {tab === "Feed" &&
            (group.privacy === "private" && !group.joined ? (
              <Empty
                headingLevel={2}
                icon="lock-closed-outline"
                title="A little space, just for members."
                text="Request to join this circle to see its moments and join the conversation."
              />
            ) : feedDisplayState.kind === "loading" ? (
              <Loading />
            ) : feedDisplayState.kind === "error" ? (
              <Empty
                headingLevel={2}
                icon="images-outline"
                title="We couldn’t load this circle’s moments."
                text="Check your connection and try again."
                action="Try again"
                onAction={() => void feed.refetch()}
              />
            ) : feedDisplayState.kind === "empty" ? (
              <Empty
                headingLevel={2}
                icon="images-outline"
                title="Make the first connection."
                text="Share a moment with the circle and give people something to talk about."
                action="Share a moment"
                onAction={() =>
                  requireAuth(() => router.push(`/create?circleId=${circleId}`))
                }
              />
            ) : (
              feedItems.map((post) => <PostCard key={post.id} post={post} />)
            ))}
          {tab === "Feed" &&
            (group.privacy === "public" || !!group.joined) &&
            feedDisplayState.kind === "content" && (
              <>
                <CircleRetainedPageRecovery
                  displayState={feedDisplayState}
                  itemName="moments"
                  onRetryNextPage={() => void feed.fetchNextPage()}
                  onRefresh={() => void feed.refetch()}
                />
                {!feedDisplayState.showRetainedError &&
                  (feed.hasNextPage ? (
                    <Button
                      title="Show more moments"
                      secondary
                      loading={feed.isFetchingNextPage}
                      onPress={() => void feed.fetchNextPage()}
                      style={{ alignSelf: "center", marginTop: 8 }}
                    />
                  ) : (
                    <T
                      style={{
                        color: C.muted,
                        fontSize: 12,
                        textAlign: "center",
                        paddingVertical: 14,
                      }}
                    >
                      You’ve reached the end of these moments.
                    </T>
                  ))}
              </>
            )}
          {tab === "Members" &&
            (group.privacy === "private" && !group.joined ? (
              <Empty
                headingLevel={2}
                icon="lock-closed-outline"
                title="Members only."
                text="Join the circle to meet its people."
              />
            ) : membersDisplayState.kind === "loading" ? (
              <Loading />
            ) : membersDisplayState.kind === "error" ? (
              <Empty
                headingLevel={2}
                icon="people-outline"
                title="We couldn’t load the members."
                text="Check your connection and try again."
                action="Try again"
                onAction={() => void members.refetch()}
              />
            ) : membersDisplayState.kind === "empty" ? (
              <Empty
                headingLevel={2}
                icon="people-outline"
                title="No members to show yet."
                text="Approved members will appear here when they join the circle."
              />
            ) : (
              <View style={{ gap: 16 }}>
                {visibleMemberItems.map((member) => (
                  <Pressable
                    key={member.user.id}
                    onPress={() => router.push(`/person/${member.user.id}`)}
                    accessibilityRole="button"
                    accessibilityLabel={`Open ${member.user.name}’s profile`}
                    accessibilityHint="Opens this member’s profile."
                    style={[
                      s.row,
                      {
                        gap: 12,
                        minHeight: 48,
                        paddingBottom: 15,
                        borderBottomWidth: 1,
                        borderColor: C.border,
                      },
                    ]}
                  >
                    <UserAvatar
                      uri={member.user.avatar}
                      name={member.user.name}
                      size={42}
                      userId={member.user.id}
                    />
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <T style={{ fontWeight: "700", fontSize: 13 }}>
                        {member.user.name}
                      </T>
                      <T
                        style={{
                          fontSize: 12,
                          lineHeight: 18,
                          color: C.muted,
                        }}
                      >
                        @{member.user.handle}
                      </T>
                    </View>
                    <View
                      style={{
                        paddingHorizontal: 10,
                        paddingVertical: 4,
                        borderRadius: 8,
                        backgroundColor:
                          member.role === "owner" ? C.soft : C.sage,
                      }}
                    >
                      <T
                        style={{
                          fontSize: 12,
                          lineHeight: 16,
                          color: C.secondary,
                          fontWeight: "600",
                        }}
                      >
                        {member.role}
                      </T>
                    </View>
                  </Pressable>
                ))}
              </View>
            ))}
          {tab === "Members" &&
            (group.privacy === "public" || !!group.joined) &&
            membersDisplayState.kind === "content" && (
              <>
                <CircleRetainedPageRecovery
                  displayState={membersDisplayState}
                  itemName="members"
                  onRetryNextPage={() => void members.fetchNextPage()}
                  onRefresh={() => void members.refetch()}
                />
                {!membersDisplayState.showRetainedError &&
                  (members.hasNextPage ? (
                    <Button
                      title="Show more members"
                      secondary
                      loading={members.isFetchingNextPage}
                      onPress={() => void members.fetchNextPage()}
                      style={{ alignSelf: "center", marginTop: 8 }}
                    />
                  ) : (
                    <T
                      style={{
                        color: C.muted,
                        fontSize: 12,
                        textAlign: "center",
                        paddingVertical: 14,
                      }}
                    >
                      You’ve reached the end of these members.
                    </T>
                  ))}
              </>
            )}
          {tab === "About" && (
            <View style={[s.card, { padding: 22, gap: 16 }]}>
              <T style={{ fontSize: 19, fontWeight: "700" }}>
                A space for good company.
              </T>
              <T style={{ color: C.muted, fontSize: 14, lineHeight: 22 }}>
                {group.description}
              </T>
              <Heading level={2} style={s.eyebrow}>
                CIRCLE GUIDELINES
              </Heading>
              {canReadHome && currentHome?.rules.length ? (
                <View style={{ gap: 10 }}>
                  {currentHome.rules.map((rule, index) => (
                    <View
                      key={`${index}:${rule}`}
                      style={[s.row, { alignItems: "flex-start", gap: 9 }]}
                    >
                      <Icon
                        name="checkmark-circle-outline"
                        size={18}
                        color={C.green}
                      />
                      <T
                        style={{
                          flex: 1,
                          color: C.muted,
                          fontSize: 14,
                          lineHeight: 21,
                        }}
                      >
                        {rule}
                      </T>
                    </View>
                  ))}
                </View>
              ) : (
                <T style={{ color: C.muted, fontSize: 14, lineHeight: 21 }}>
                  {!canReadHome
                    ? "Circle guidelines are shared with approved members."
                    : currentHome
                      ? "This circle hasn’t configured any guidelines yet."
                      : homeUi.isLoading
                        ? "Checking this circle’s guidelines…"
                        : homeUi.isError
                          ? "We couldn’t confirm this circle’s guidelines right now."
                          : "Circle guidelines aren’t available right now."}
                </T>
              )}
              {user && canUseCircleActivityPreferences(group.role) && (
                <CircleActivityPreference
                  key={`activity-preferences:${circleId}:${user.id}`}
                  viewerId={user.id}
                  circleId={circleId}
                />
              )}
              {group.joined && group.role !== "owner" && (
                <Button
                  title="Leave this circle"
                  secondary
                  onPress={() => updateMembership(false)}
                  loading={isMembershipPending}
                  disabled={isMembershipPending}
                />
              )}
              {group.role === "owner" && (
                <T style={{ fontSize: 12, lineHeight: 18, color: C.secondary }}>
                  You own this circle. Appoint moderators in Manage to help care
                  for your community.
                </T>
              )}
            </View>
          )}
          {tab === "Manage" && manageTabAvailable && (
            <View style={{ gap: 20 }}>
              <Heading level={2} style={{ fontSize: 18, fontWeight: "700" }}>
                Look after your people.
              </Heading>
              <T style={{ color: C.muted, fontSize: 14, lineHeight: 21 }}>
                Owners appoint moderators. Owners and moderators keep the circle
                welcoming.
              </T>
              {isAdmin && (
                <View style={[s.card, { padding: 16, gap: 10 }]}>
                  <T style={{ fontSize: 17, fontWeight: "700" }}>Reports</T>
                  <T style={{ color: C.muted, fontSize: 14, lineHeight: 21 }}>
                    Review reported moments and record a final Keep or Remove
                    decision.
                  </T>
                  <Button
                    title="Open Reports"
                    secondary
                    icon="flag-outline"
                    disabled={!canManageCircleContents}
                    onPress={() => router.push(`/moderation/${circleId}`)}
                    style={{ alignSelf: "flex-start" }}
                  />
                </View>
              )}
              <View style={{ gap: 12 }}>
                <T style={{ fontSize: 17, fontWeight: "700" }}>Circle Home</T>
                {homeEditorIsOpen ? (
                  <CircleHomeEditor
                    key={homeScopeKey}
                    scopeKey={homeScopeKey}
                    circleId={circleId}
                    home={currentHome}
                    canEdit={canManageHome}
                    isAuthorityAvailable={homeUi.isAuthorityAvailable}
                    feedItems={feedItems}
                    hasNextFeedPage={!!feed.hasNextPage}
                    isFetchingNextFeedPage={feed.isFetchingNextPage}
                    onLoadMoreFeedItems={() => void feed.fetchNextPage()}
                    onClose={() => setHomeEditorScope(null)}
                  />
                ) : canManageHome ? (
                  <View style={[s.card, { padding: 16, gap: 10 }]}>
                    <T style={{ color: C.muted, fontSize: 14, lineHeight: 21 }}>
                      Set the welcome, circle guidelines, and one pinned
                      existing moment.
                    </T>
                    <Button
                      title="Edit Circle Home"
                      secondary
                      onPress={() => setHomeEditorScope(homeScopeKey)}
                      style={{ alignSelf: "flex-start" }}
                    />
                  </View>
                ) : (
                  <T style={{ color: C.muted, fontSize: 13, lineHeight: 20 }}>
                    {homeUi.isLoading
                      ? "Checking Home editing permission…"
                      : homeUi.isError
                        ? "Home editing is unavailable until permissions can be confirmed."
                        : "Home editing is unavailable until permissions can be confirmed."}
                  </T>
                )}
              </View>
              <View style={{ gap: 12 }}>
                <Heading level={2} style={{ fontSize: 17, fontWeight: "700" }}>
                  Manage members
                </Heading>
                {manageOutcome &&
                  manageOutcome.operation.scope === circleActionScope && (
                    <StatusMessage
                      message={manageOutcome.message}
                      tone={manageOutcome.tone}
                    />
                  )}
                {manageMembersDisplayState.kind === "loading" ? (
                  <Loading />
                ) : manageMembersDisplayState.kind === "error" ? (
                  <Empty
                    headingLevel={2}
                    icon="people-outline"
                    title="We couldn’t load members to manage."
                    text="Check your connection and try again."
                    action="Try again"
                    onAction={() => void members.refetch()}
                  />
                ) : manageMembersDisplayState.kind === "empty" ? (
                  <Empty
                    headingLevel={2}
                    icon="people-outline"
                    title="No member requests or members yet."
                    text="Join requests and members will appear here when there are people to manage."
                  />
                ) : (
                  <View style={{ gap: 12 }}>
                    {memberItems.map((member) => {
                      const pendingAction = getPendingManageAction(
                        circleManageActionTarget("member", member.user.id),
                      );
                      const memberActionPending = !!pendingAction;
                      const roleActionPending =
                        pendingAction?.action === "set-member-role";
                      const approveActionPending =
                        pendingAction?.action === "approve-member";
                      const removeActionPending =
                        pendingAction?.action === "remove-member";
                      const removesModeratorRole = member.role === "moderator";
                      const declinesRequest = member.role === "pending";

                      return (
                        <View
                          key={member.user.id}
                          style={[s.card, { padding: 15, gap: 12 }]}
                        >
                          <View
                            style={[
                              s.row,
                              { alignItems: "flex-start", gap: 10 },
                            ]}
                          >
                            <UserAvatar
                              uri={member.user.avatar}
                              name={member.user.name}
                              size={35}
                              userId={member.user.id}
                            />
                            <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                              <T
                                style={{
                                  fontSize: 14,
                                  lineHeight: 20,
                                  fontWeight: "700",
                                }}
                              >
                                {member.user.name}
                              </T>
                              <T
                                style={{
                                  color: C.secondary,
                                  fontSize: 12,
                                  lineHeight: 18,
                                }}
                              >
                                {member.role === "pending"
                                  ? "Requesting to join"
                                  : member.role}
                              </T>
                            </View>
                          </View>
                          {member.role !== "owner" &&
                            member.user.id !== user?.id && (
                              <View
                                style={[
                                  s.row,
                                  {
                                    gap: 8,
                                    flexWrap: "wrap",
                                    alignItems: "stretch",
                                  },
                                ]}
                              >
                                {member.role === "pending" ? (
                                  <Button
                                    title={
                                      approveActionPending
                                        ? "Approving request…"
                                        : "Approve request"
                                    }
                                    secondary
                                    loading={approveActionPending}
                                    disabled={
                                      memberActionPending ||
                                      !canManageCircleContents
                                    }
                                    onPress={() => approveManagedMember(member)}
                                    style={{
                                      flexGrow: 1,
                                      flexBasis: narrowActions ? "100%" : 148,
                                    }}
                                  />
                                ) : (
                                  group.role === "owner" && (
                                    <Button
                                      title={
                                        roleActionPending
                                          ? removesModeratorRole
                                            ? "Removing moderator role…"
                                            : "Appointing moderator…"
                                          : removesModeratorRole
                                            ? "Remove moderator role"
                                            : "Appoint moderator"
                                      }
                                      secondary
                                      loading={roleActionPending}
                                      disabled={
                                        memberActionPending ||
                                        !canManageCircleContents
                                      }
                                      onPress={() => updateMemberRole(member)}
                                      style={{
                                        flexGrow: 1,
                                        flexBasis: narrowActions ? "100%" : 148,
                                      }}
                                    />
                                  )
                                )}
                                {(group.role === "owner" ||
                                  member.role === "member" ||
                                  member.role === "pending") && (
                                  <Button
                                    title={
                                      removeActionPending
                                        ? declinesRequest
                                          ? "Declining request…"
                                          : "Removing member…"
                                        : declinesRequest
                                          ? "Decline"
                                          : "Remove member"
                                    }
                                    secondary
                                    loading={removeActionPending}
                                    disabled={
                                      memberActionPending ||
                                      !canManageCircleContents
                                    }
                                    onPress={() => removeManagedMember(member)}
                                    style={{
                                      flexGrow: 1,
                                      flexBasis: narrowActions ? "100%" : 148,
                                    }}
                                  />
                                )}
                              </View>
                            )}
                        </View>
                      );
                    })}
                    <CircleRetainedPageRecovery
                      displayState={manageMembersDisplayState}
                      itemName="members"
                      onRetryNextPage={() => void members.fetchNextPage()}
                      onRefresh={() => void members.refetch()}
                    />
                    {!manageMembersDisplayState.showRetainedError &&
                      members.hasNextPage && (
                        <Button
                          title="Show more members"
                          secondary
                          loading={members.isFetchingNextPage}
                          onPress={() => void members.fetchNextPage()}
                          style={{ alignSelf: "center" }}
                        />
                      )}
                  </View>
                )}
              </View>
              <T style={{ fontSize: 17, fontWeight: "700", marginTop: 8 }}>
                Moderate posts
              </T>
              {managePostsDisplayState.kind === "loading" ? (
                <Loading />
              ) : managePostsDisplayState.kind === "error" ? (
                <Empty
                  headingLevel={2}
                  icon="images-outline"
                  title="We couldn’t load posts to moderate."
                  text="Check your connection and try again."
                  action="Try again"
                  onAction={() => void feed.refetch()}
                />
              ) : managePostsDisplayState.kind === "empty" ? (
                <Empty
                  headingLevel={2}
                  icon="images-outline"
                  title="No circle posts to moderate."
                  text="Moments shared with this circle will appear here."
                />
              ) : (
                <View style={{ gap: 12 }}>
                  {feedItems.map((post) => {
                    const pendingAction = getPendingManageAction(
                      circleManageActionTarget("post", post.id),
                    );
                    const deleteActionPending =
                      pendingAction?.action === "delete-post";
                    const isManagePostExpanded =
                      isCurrentD28013ManagePostDisclosure({
                        disclosure: expandedManagePostDisclosure,
                        currentScope: circleActionScope,
                        postId: post.id,
                        canManage: canManageCircleContents,
                      });

                    return (
                      <View
                        key={post.id}
                        style={[s.card, { padding: 14, gap: 10 }]}
                      >
                        <T
                          style={{
                            fontWeight: "600",
                            fontSize: 14,
                            lineHeight: 20,
                          }}
                        >
                          {post.author.name}
                        </T>
                        <T
                          numberOfLines={isManagePostExpanded ? undefined : 2}
                          style={{
                            fontSize: 14,
                            lineHeight: 21,
                            color: C.muted,
                          }}
                        >
                          {post.text}
                        </T>
                        <Button
                          title={
                            isManagePostExpanded
                              ? "Show less"
                              : "Read full moment"
                          }
                          secondary
                          disabled={!canManageCircleContents}
                          onPress={() => {
                            if (!canManageCircleContents) return;
                            setExpandedManagePostDisclosure((current) =>
                              isCurrentD28013ManagePostDisclosure({
                                disclosure: current,
                                currentScope: circleActionScope,
                                postId: post.id,
                                canManage: canManageCircleContents,
                              })
                                ? null
                                : createD28013ManagePostDisclosure(
                                    circleActionScope,
                                    post.id,
                                  ),
                            );
                          }}
                        />
                        <Button
                          title={
                            deleteActionPending
                              ? "Removing post…"
                              : "Remove from circle"
                          }
                          secondary
                          icon="trash-outline"
                          loading={deleteActionPending}
                          disabled={!!pendingAction || !canManageCircleContents}
                          onPress={() => removeManagedPost(post)}
                        />
                      </View>
                    );
                  })}
                  <CircleRetainedPageRecovery
                    displayState={managePostsDisplayState}
                    itemName="posts"
                    onRetryNextPage={() => void feed.fetchNextPage()}
                    onRefresh={() => void feed.refetch()}
                  />
                  {!managePostsDisplayState.showRetainedError &&
                    feed.hasNextPage && (
                      <Button
                        title="Show more moments"
                        secondary
                        loading={feed.isFetchingNextPage}
                        onPress={() => void feed.fetchNextPage()}
                        style={{ alignSelf: "center" }}
                      />
                    )}
                </View>
              )}
            </View>
          )}
        </>
      )}
    </AppShell>
  );
}

import { AppShell } from "@/components/app-shell";
import { Empty, Loading } from "@/components/circles-ui";
import type { CircleScreenModel } from "../../hooks/circle-screen/use-circle-screen";
import { CircleTopBar } from "./circle-top-bar";
import { CircleCover } from "./circle-cover";
import { CircleHeader } from "./circle-header";
import { CircleTabs } from "./circle-tabs";
import { CircleHomeTab } from "./circle-home-tab";
import { CircleFeedTab } from "./circle-feed-tab";
import { CircleMembersTab } from "./circle-members-tab";
import { CircleEventsTab } from "./circle-events-tab";
import { CircleAboutTab } from "./circle-about-tab";
import { CircleManageTab } from "./circle-manage-tab";
import { t } from "../../lib/i18n";

export function CircleScreenView({
  approveManagedMember,
  canManageCircleContents,
  canManageHome,
  canReadHome,
  circle,
  circleActionScope,
  circleDisplayState,
  circleId,
  compactIntro,
  coverAspectRatio,
  currentHome,
  descriptionExpanded,
  expandedManagePostDisclosure,
  feed,
  feedDisplayState,
  feedItems,
  getPendingManageAction,
  group,
  home,
  homeEditorIsOpen,
  homeScopeKey,
  homeUi,
  isAdmin,
  isChatPending,
  isMembershipPending,
  manageMembersDisplayState,
  manageOutcome,
  managePostsDisplayState,
  manageTabAvailable,
  memberItems,
  members,
  membersDisplayState,
  membershipError,
  narrowActions,
  openCircleChat,
  phone,
  removeManagedMember,
  removeManagedPost,
  requireAuth,
  routeCircleId,
  router,
  setDescriptionExpanded,
  setExpandedManagePostDisclosure,
  setHomeEditorScope,
  setTab,
  tab,
  updateMemberRole,
  updateMembership,
  user,
  visibleMemberItems,
}: Pick<
  CircleScreenModel,
  | "approveManagedMember"
  | "canManageCircleContents"
  | "canManageHome"
  | "canReadHome"
  | "circle"
  | "circleActionScope"
  | "circleDisplayState"
  | "circleId"
  | "compactIntro"
  | "coverAspectRatio"
  | "currentHome"
  | "descriptionExpanded"
  | "expandedManagePostDisclosure"
  | "feed"
  | "feedDisplayState"
  | "feedItems"
  | "getPendingManageAction"
  | "group"
  | "home"
  | "homeEditorIsOpen"
  | "homeScopeKey"
  | "homeUi"
  | "isAdmin"
  | "isChatPending"
  | "isMembershipPending"
  | "manageMembersDisplayState"
  | "manageOutcome"
  | "managePostsDisplayState"
  | "manageTabAvailable"
  | "memberItems"
  | "members"
  | "membersDisplayState"
  | "membershipError"
  | "narrowActions"
  | "openCircleChat"
  | "phone"
  | "removeManagedMember"
  | "removeManagedPost"
  | "requireAuth"
  | "routeCircleId"
  | "router"
  | "setDescriptionExpanded"
  | "setExpandedManagePostDisclosure"
  | "setHomeEditorScope"
  | "setTab"
  | "tab"
  | "updateMemberRole"
  | "updateMembership"
  | "user"
  | "visibleMemberItems"
>) {
  return (
    <AppShell title={routeCircleId && group ? group.name : t("common.circle")}>
      {!routeCircleId ? (
        <Empty
          title={t("circle.thisCircleLinkIsntValid")}
          text={t("circle.findACircleThatFeelsLike")}
          action={t("common.findCircles")}
          onAction={() => router.replace("/circles")}
        />
      ) : circleDisplayState === "loading" ? (
        <Loading />
      ) : circleDisplayState === "error" ? (
        <Empty
          title={t("circle.weCouldntLoadThisCircle")}
          text={t("common.checkYourConnectionAndTryAgain")}
          action={t("common.tryAgain")}
          onAction={() => void circle.refetch()}
        />
      ) : !group ? (
        <Empty
          title={t("circle.thisCircleCouldntBeOpened")}
          text={t("circle.itMayNoLongerBeAvailable")}
          action={t("common.findCircles")}
          onAction={() => router.replace("/circles")}
        />
      ) : (
        <>
          <CircleTopBar router={router} />
          <CircleCover coverAspectRatio={coverAspectRatio} group={group} />
          <CircleHeader
            circleActionScope={circleActionScope}
            circleId={circleId}
            compactIntro={compactIntro}
            descriptionExpanded={descriptionExpanded}
            group={group}
            isChatPending={isChatPending}
            isMembershipPending={isMembershipPending}
            membershipError={membershipError}
            narrowActions={narrowActions}
            openCircleChat={openCircleChat}
            phone={phone}
            router={router}
            setDescriptionExpanded={setDescriptionExpanded}
            updateMembership={updateMembership}
          />
          <CircleTabs
            manageTabAvailable={manageTabAvailable}
            pendingRequestCount={
              memberItems.filter((member) => member.role === "pending").length
            }
            pendingRequestCountIsPartial={
              !!members.hasNextPage &&
              memberItems.some((member) => member.role === "pending")
            }
            setTab={setTab}
            tab={tab}
          />
          <CircleHomeTab
            canManageHome={canManageHome}
            canReadHome={canReadHome}
            currentHome={currentHome}
            home={home}
            homeScopeKey={homeScopeKey}
            homeUi={homeUi}
            setTab={setTab}
            tab={tab}
          />
          <CircleFeedTab
            circleId={circleId}
            feed={feed}
            feedDisplayState={feedDisplayState}
            feedItems={feedItems}
            group={group}
            requireAuth={requireAuth}
            router={router}
            tab={tab}
          />
          <CircleMembersTab
            group={group}
            members={members}
            membersDisplayState={membersDisplayState}
            router={router}
            tab={tab}
            visibleMemberItems={visibleMemberItems}
          />
          <CircleEventsTab
            circleId={circleId}
            group={group}
            isAdmin={isAdmin}
            tab={tab}
          />
          <CircleAboutTab
            canReadHome={canReadHome}
            circleId={circleId}
            currentHome={currentHome}
            group={group}
            homeUi={homeUi}
            isMembershipPending={isMembershipPending}
            tab={tab}
            updateMembership={updateMembership}
            user={user}
          />
          <CircleManageTab
            approveManagedMember={approveManagedMember}
            canManageCircleContents={canManageCircleContents}
            canManageHome={canManageHome}
            circleActionScope={circleActionScope}
            circleId={circleId}
            currentHome={currentHome}
            expandedManagePostDisclosure={expandedManagePostDisclosure}
            feed={feed}
            feedItems={feedItems}
            getPendingManageAction={getPendingManageAction}
            group={group}
            homeEditorIsOpen={homeEditorIsOpen}
            homeScopeKey={homeScopeKey}
            homeUi={homeUi}
            isAdmin={isAdmin}
            manageMembersDisplayState={manageMembersDisplayState}
            manageOutcome={manageOutcome}
            managePostsDisplayState={managePostsDisplayState}
            manageTabAvailable={manageTabAvailable}
            memberItems={memberItems}
            members={members}
            narrowActions={narrowActions}
            removeManagedMember={removeManagedMember}
            removeManagedPost={removeManagedPost}
            router={router}
            setExpandedManagePostDisclosure={setExpandedManagePostDisclosure}
            setHomeEditorScope={setHomeEditorScope}
            tab={tab}
            updateMemberRole={updateMemberRole}
            user={user}
          />
        </>
      )}
    </AppShell>
  );
}

import { View } from "react-native";
import { Heading, Button, C, s, T } from "@/components/circles-ui";
import type { CircleScreenModel } from "../../hooks/circle-screen/use-circle-screen";
import { CircleManageBans } from "./circle-manage-bans";
import { CircleManageHome } from "./circle-manage-home";
import { CircleManageMembers } from "./circle-manage-members";
import { CircleManagePosts } from "./circle-manage-posts";
import { CircleManageSettings } from "./circle-manage-settings";
import { t } from "../../lib/i18n";

export function CircleManageTab({
  approveManagedMember,
  canManageCircleContents,
  canManageHome,
  circleActionScope,
  circleId,
  currentHome,
  expandedManagePostDisclosure,
  feed,
  feedItems,
  getPendingManageAction,
  group,
  homeEditorIsOpen,
  homeScopeKey,
  homeUi,
  isAdmin,
  manageMembersDisplayState,
  manageOutcome,
  managePostsDisplayState,
  manageTabAvailable,
  memberItems,
  members,
  narrowActions,
  removeManagedMember,
  removeManagedPost,
  router,
  setExpandedManagePostDisclosure,
  setHomeEditorScope,
  tab,
  updateMemberRole,
  user,
}: Pick<
  CircleScreenModel,
  | "approveManagedMember"
  | "canManageCircleContents"
  | "canManageHome"
  | "circleActionScope"
  | "circleId"
  | "currentHome"
  | "expandedManagePostDisclosure"
  | "feed"
  | "feedItems"
  | "getPendingManageAction"
  | "homeEditorIsOpen"
  | "homeScopeKey"
  | "homeUi"
  | "isAdmin"
  | "manageMembersDisplayState"
  | "manageOutcome"
  | "managePostsDisplayState"
  | "manageTabAvailable"
  | "memberItems"
  | "members"
  | "narrowActions"
  | "removeManagedMember"
  | "removeManagedPost"
  | "router"
  | "setExpandedManagePostDisclosure"
  | "setHomeEditorScope"
  | "tab"
  | "updateMemberRole"
  | "user"
> & { group: NonNullable<CircleScreenModel["group"]> }) {
  return (
    <>
      {tab === "Manage" && manageTabAvailable && (
        <View style={{ gap: 20 }}>
          <Heading level={2} style={{ fontSize: 18, fontWeight: "700" }}>
            {t("circle.lookAfterYourPeople")}
          </Heading>
          <T style={{ color: C.muted, fontSize: 14, lineHeight: 21 }}>
            {t("circle.ownersAppointModeratorsOwnersAndModerators")}
          </T>
          {group.role === "owner" && (
            <CircleManageSettings
              key={`${group.id}:${group.name}:${group.description}:${group.category}:${group.privacy}:${group.image}`}
              group={group}
              memberItems={memberItems}
            />
          )}
          {isAdmin && (
            <View style={[s.card, { padding: 16, gap: 10 }]}>
              <T style={{ fontSize: 17, fontWeight: "700" }}>
                {t("common.reports")}
              </T>
              <T style={{ color: C.muted, fontSize: 14, lineHeight: 21 }}>
                {t("circle.reviewReportedMomentsAndRecordA")}
              </T>
              <Button
                title={t("circle.openReports")}
                secondary
                icon="flag-outline"
                disabled={!canManageCircleContents}
                onPress={() => router.push(`/moderation/${circleId}`)}
                style={{ alignSelf: "flex-start" }}
              />
            </View>
          )}
          <CircleManageHome
            canManageHome={canManageHome}
            circleId={circleId}
            currentHome={currentHome}
            feed={feed}
            feedItems={feedItems}
            homeEditorIsOpen={homeEditorIsOpen}
            homeScopeKey={homeScopeKey}
            homeUi={homeUi}
            setHomeEditorScope={setHomeEditorScope}
          />
          <CircleManageMembers
            approveManagedMember={approveManagedMember}
            canManageCircleContents={canManageCircleContents}
            circleActionScope={circleActionScope}
            getPendingManageAction={getPendingManageAction}
            group={group}
            manageMembersDisplayState={manageMembersDisplayState}
            manageOutcome={manageOutcome}
            memberItems={memberItems}
            members={members}
            narrowActions={narrowActions}
            removeManagedMember={removeManagedMember}
            updateMemberRole={updateMemberRole}
            user={user}
          />
          <CircleManageBans
            canManageCircleContents={canManageCircleContents}
            circleId={circleId}
            narrowActions={narrowActions}
            visible={group.role === "owner" || group.role === "moderator"}
          />
          <CircleManagePosts
            canManageCircleContents={canManageCircleContents}
            circleActionScope={circleActionScope}
            expandedManagePostDisclosure={expandedManagePostDisclosure}
            feed={feed}
            feedItems={feedItems}
            getPendingManageAction={getPendingManageAction}
            managePostsDisplayState={managePostsDisplayState}
            removeManagedPost={removeManagedPost}
            setExpandedManagePostDisclosure={setExpandedManagePostDisclosure}
          />
        </View>
      )}
    </>
  );
}

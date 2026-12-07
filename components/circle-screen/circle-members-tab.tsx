import {
  requestFeedRefresh,
  requestNextFeedPage,
  resolveFeedPagingControls,
} from "../../lib/feed-ui-helpers";
import { Pressable, View } from "react-native";
import { UserAvatar } from "@/components/user-avatar";
import { Button, C, Empty, Loading, s, T } from "@/components/circles-ui";
import { CircleRetainedPageRecovery } from "../circle-retained-page-recovery";
import type { CircleScreenModel } from "../../hooks/circle-screen/use-circle-screen";
import { t } from "../../lib/i18n";
import { roleLabel } from "../../lib/i18n/labels";

export function CircleMembersTab({
  group,
  members,
  membersDisplayState,
  router,
  tab,
  visibleMemberItems,
}: Pick<
  CircleScreenModel,
  "members" | "membersDisplayState" | "router" | "tab" | "visibleMemberItems"
> & { group: NonNullable<CircleScreenModel["group"]> }) {
  return (
    <>
      {tab === "Members" &&
        (group.privacy === "private" && !group.joined ? (
          <Empty
            headingLevel={2}
            icon="lock-closed-outline"
            title={t("circle.membersOnly")}
            text={t("circle.joinTheCircleToMeetIts")}
          />
        ) : membersDisplayState.kind === "loading" ? (
          <Loading />
        ) : membersDisplayState.kind === "error" ? (
          <Empty
            headingLevel={2}
            icon="people-outline"
            title={t("circle.weCouldntLoadTheMembers")}
            text={t("common.checkYourConnectionAndTryAgain")}
            action={t("common.tryAgain")}
            actionLoading={members.isFetching}
            onAction={() => requestFeedRefresh(members)}
          />
        ) : membersDisplayState.kind === "empty" ? (
          <Empty
            headingLevel={2}
            icon="people-outline"
            title={t("circle.noMembersToShowYet")}
            text={t("circle.approvedMembersWillAppearHereWhen")}
          />
        ) : (
          <View style={{ gap: 16 }}>
            {visibleMemberItems.map((member) => (
              <Pressable
                key={member.user.id}
                onPress={() => router.push(`/person/${member.user.id}`)}
                accessibilityRole="button"
                accessibilityLabel={t("circle.openSProfile", {
                  name: member.user.name,
                })}
                accessibilityHint={t("circle.opensThisMembersProfile")}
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
                    backgroundColor: member.role === "owner" ? C.soft : C.sage,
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
                    {roleLabel(member.role)}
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
              onRetryNextPage={() => requestNextFeedPage(members)}
              onRefresh={() => requestFeedRefresh(members)}
              pending={
                resolveFeedPagingControls({
                  displayState: membersDisplayState,
                  hasNextPage: members.hasNextPage,
                  isFetching: members.isFetching,
                  isFetchingNextPage: members.isFetchingNextPage,
                }).retryPending
              }
            />
            {!membersDisplayState.showRetainedError &&
              (members.hasNextPage ? (
                <Button
                  title={t("circle.showMoreMembers")}
                  secondary
                  loading={members.isFetchingNextPage}
                  onPress={() => requestNextFeedPage(members)}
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
                  {t("circle.youveReachedTheEndOfThese3")}
                </T>
              ))}
          </>
        )}
    </>
  );
}

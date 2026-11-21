import { View } from "react-native";
import { circleManageActionTarget } from "@/lib/circle-layout";
import { StatusMessage } from "@/components/status-message";
import { UserAvatar } from "@/components/user-avatar";
import {
  Heading,
  Button,
  C,
  Empty,
  Loading,
  s,
  T,
} from "@/components/circles-ui";
import { CircleRetainedPageRecovery } from "../circle-retained-page-recovery";
import type { CircleScreenModel } from "../../hooks/circle-screen/use-circle-screen";

export function CircleManageMembers({
  approveManagedMember,
  canManageCircleContents,
  circleActionScope,
  getPendingManageAction,
  group,
  manageMembersDisplayState,
  manageOutcome,
  memberItems,
  members,
  narrowActions,
  removeManagedMember,
  updateMemberRole,
  user,
}: Pick<
  CircleScreenModel,
  | "approveManagedMember"
  | "canManageCircleContents"
  | "circleActionScope"
  | "getPendingManageAction"
  | "manageMembersDisplayState"
  | "manageOutcome"
  | "memberItems"
  | "members"
  | "narrowActions"
  | "removeManagedMember"
  | "updateMemberRole"
  | "user"
> & { group: NonNullable<CircleScreenModel["group"]> }) {
  return (
    <View style={{ gap: 12 }}>
      <Heading level={2} style={{ fontSize: 17, fontWeight: "700" }}>
        Manage members
      </Heading>
      {manageOutcome && manageOutcome.operation.scope === circleActionScope && (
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
                <View style={[s.row, { alignItems: "flex-start", gap: 10 }]}>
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
                {member.role !== "owner" && member.user.id !== user?.id && (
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
                          memberActionPending || !canManageCircleContents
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
                            memberActionPending || !canManageCircleContents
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
                          memberActionPending || !canManageCircleContents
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
  );
}

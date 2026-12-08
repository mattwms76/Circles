import { Pressable, Share, View } from "react-native";
import { circleShareMessage } from "../../lib/post-link";
import { countLabel } from "../../lib/count-copy";
import { StatusMessage } from "@/components/status-message";
import { SPACE } from "../../lib/ui-scales";
import { Heading, Button, C, Icon, s, T } from "@/components/circles-ui";
import type { CircleScreenModel } from "../../hooks/circle-screen/use-circle-screen";
import { t } from "../../lib/i18n";

export function CircleHeader({
  circleActionScope,
  circleId,
  compactIntro,
  descriptionExpanded,
  group,
  isChatPending,
  isMembershipPending,
  membershipError,
  narrowActions,
  openCircleChat,
  phone,
  router,
  setDescriptionExpanded,
  updateMembership,
}: Pick<
  CircleScreenModel,
  | "circleActionScope"
  | "circleId"
  | "compactIntro"
  | "descriptionExpanded"
  | "isChatPending"
  | "isMembershipPending"
  | "membershipError"
  | "narrowActions"
  | "openCircleChat"
  | "phone"
  | "router"
  | "setDescriptionExpanded"
  | "updateMembership"
> & { group: NonNullable<CircleScreenModel["group"]> }) {
  const joinedActionStyle = {
    flexGrow: 1,
    flexBasis: narrowActions ? ("100%" as const) : undefined,
    flex: narrowActions ? undefined : 1,
  };
  return (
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
            ? t("circle.privateCircle")
            : t("circle.publicCircle")}{" "}
          · {countLabel(group.memberCount, "member")}
          {group.role && group.role !== "pending"
            ? t(
                group.role === "owner"
                  ? "circle.youreOwner"
                  : group.role === "moderator"
                    ? "circle.youreModerator"
                    : "circle.youreMember",
              )
            : ""}
        </T>
      </View>
      {group.paused === true && (
        <StatusMessage message={t("circle.pausedActivityNotice")} tone="info" />
      )}
      <View style={{ gap: SPACE[4] }}>
        <T
          testID="circle-description"
          variant="body"
          numberOfLines={
            phone && group.description.length > 180 && !descriptionExpanded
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
                ? t("circle.collapseCircleDescription")
                : t("circle.readTheFullCircleDescription")
            }
            accessibilityState={{ expanded: descriptionExpanded }}
            onPress={() => setDescriptionExpanded((expanded) => !expanded)}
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
                ? t("circle.showLessAboutThisCircle")
                : t("circle.readAboutThisCircle")}
            </T>
          </Pressable>
        )}
      </View>
      <View
        style={[
          s.row,
          {
            gap: SPACE[8],
            marginTop: SPACE[4],
            flexWrap: "wrap",
            alignItems: narrowActions ? "stretch" : "center",
          },
        ]}
      >
        {group.joined ? (
          <>
            <Button
              title={t("circle.circleChat")}
              icon="chatbubble-ellipses-outline"
              onPress={openCircleChat}
              loading={isChatPending}
              disabled={isChatPending}
              style={joinedActionStyle}
            />
            <Button
              title={t("circle.postHere")}
              secondary
              icon="add"
              onPress={() => router.push(`/create?circleId=${circleId}`)}
              disabled={group.paused === true}
              style={joinedActionStyle}
            />
            <Button
              title={t("circle.invite")}
              secondary
              icon="share-outline"
              onPress={() => {
                void Share.share({
                  message: circleShareMessage(group.name, circleId),
                }).catch(() => undefined);
              }}
              style={joinedActionStyle}
            />
          </>
        ) : (
          <Button
            title={
              group.role === "pending"
                ? t("circle.membershipRequested")
                : group.privacy === "private"
                  ? t("circle.requestToJoin")
                  : t("circle.joinThisCircle")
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
          title={t("circle.cancelMembershipRequest")}
          secondary
          loading={isMembershipPending}
          disabled={isMembershipPending}
          onPress={() => updateMembership(false)}
        />
      )}
      {membershipError?.scope === circleActionScope && (
        <StatusMessage
          message={t("circle.tryAgainWhenYoureReady", {
            message: membershipError.message,
          })}
          tone="error"
          style={{ fontSize: 12, lineHeight: 18 }}
        />
      )}
    </View>
  );
}

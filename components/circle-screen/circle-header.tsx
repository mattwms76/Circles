import { Pressable, View } from "react-native";
import { countLabel } from "../../lib/count-copy";
import { StatusMessage } from "@/components/status-message";
import { SPACE } from "../../lib/ui-scales";
import { Heading, Button, C, Icon, s, T } from "@/components/circles-ui";
import type { CircleScreenModel } from "../../hooks/circle-screen/use-circle-screen";

export function CircleHeader({
  circleActionScope,
  circleId,
  compactIntro,
  descriptionExpanded,
  group,
  isChatPending,
  isMembershipPending,
  membershipError,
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
  | "openCircleChat"
  | "phone"
  | "router"
  | "setDescriptionExpanded"
  | "updateMembership"
> & { group: NonNullable<CircleScreenModel["group"]> }) {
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
          {group.privacy === "private" ? "Private circle" : "Public circle"} ·{" "}
          {countLabel(group.memberCount, "member")}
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
                ? "Collapse circle description"
                : "Read the full circle description"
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
  );
}

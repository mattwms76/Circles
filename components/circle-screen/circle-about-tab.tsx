import { View } from "react-native";
import { CircleActivityPreference } from "@/components/activity-preferences";
import { canUseCircleActivityPreferences } from "@/lib/activity-ui";
import { confirmAction } from "../../lib/confirm-action";
import { Heading, Button, C, Icon, s, T } from "@/components/circles-ui";
import type { CircleScreenModel } from "../../hooks/circle-screen/use-circle-screen";
import { t } from "../../lib/i18n";

export function CircleAboutTab({
  canReadHome,
  circleId,
  currentHome,
  group,
  homeUi,
  isMembershipPending,
  tab,
  updateMembership,
  user,
}: Pick<
  CircleScreenModel,
  | "canReadHome"
  | "circleId"
  | "currentHome"
  | "homeUi"
  | "isMembershipPending"
  | "tab"
  | "updateMembership"
  | "user"
> & { group: NonNullable<CircleScreenModel["group"]> }) {
  return (
    <>
      {tab === "About" && (
        <View style={[s.card, { padding: 22, gap: 16 }]}>
          <T style={{ fontSize: 19, fontWeight: "700" }}>
            {t("circle.aSpaceForGoodCompany")}
          </T>
          <T style={{ color: C.muted, fontSize: 14, lineHeight: 22 }}>
            {group.description}
          </T>
          <Heading level={2} style={s.eyebrow}>
            {t("circle.circleGuidelines")}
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
                ? t("circle.circleGuidelinesAreSharedWithApproved")
                : currentHome
                  ? t("circle.thisCircleHasntConfiguredAnyGuidelines")
                  : homeUi.isLoading
                    ? t("circle.checkingThisCirclesGuidelines")
                    : homeUi.isError
                      ? t("circle.weCouldntConfirmThisCirclesGuidelines")
                      : t("circle.circleGuidelinesArentAvailableRightNow")}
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
              title={t("circle.leaveThisCircle")}
              secondary
              onPress={() => {
                void confirmAction(
                  t("circle.leaveThisCircleQuestion"),
                  t("circle.leaveThisCircleNote"),
                  t("circle.leaveCircleConfirm"),
                ).then((confirmed) => {
                  if (confirmed) updateMembership(false);
                });
              }}
              loading={isMembershipPending}
              disabled={isMembershipPending}
            />
          )}
          {group.role === "owner" && (
            <T style={{ fontSize: 12, lineHeight: 18, color: C.secondary }}>
              {t("circle.youOwnThisCircleAppointModerators")}
            </T>
          )}
        </View>
      )}
    </>
  );
}

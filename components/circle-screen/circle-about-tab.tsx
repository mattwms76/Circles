import { View } from "react-native";
import { CircleActivityPreference } from "@/components/activity-preferences";
import { canUseCircleActivityPreferences } from "@/lib/activity-ui";
import { Heading, Button, C, Icon, s, T } from "@/components/circles-ui";
import type { CircleScreenModel } from "../../hooks/circle-screen/use-circle-screen";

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
              You own this circle. Appoint moderators in Manage to help care for
              your community.
            </T>
          )}
        </View>
      )}
    </>
  );
}

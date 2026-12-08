import { View } from "react-native";
import { SPACE } from "../../lib/ui-scales";
import { C, Pill, s, T } from "@/components/circles-ui";
import type { CircleScreenModel } from "../../hooks/circle-screen/use-circle-screen";
import { t } from "../../lib/i18n";
import { tabLabel } from "../../lib/i18n/labels";

export function CircleTabs({
  manageTabAvailable,
  pendingRequestCount,
  pendingRequestCountIsPartial,
  setTab,
  tab,
}: Pick<CircleScreenModel, "manageTabAvailable" | "setTab" | "tab"> & {
  pendingRequestCount: number;
  pendingRequestCountIsPartial: boolean;
}) {
  return (
    <View
      testID="circle-sections"
      accessibilityLabel={t("circle.circleSections")}
      style={[
        s.row,
        { flexWrap: "wrap", gap: SPACE[8], marginBottom: SPACE[20] },
      ]}
    >
      {[
        "Home",
        "Feed",
        "Members",
        "Events",
        "About",
        ...(manageTabAvailable ? ["Manage"] : []),
      ].map((item) => {
        const pill = (
          <Pill
            key={item}
            title={tabLabel(item)}
            selected={tab === item}
            onPress={() => setTab(item)}
          />
        );
        if (item !== "Manage" || pendingRequestCount === 0) return pill;
        return (
          <View
            key={item}
            style={[s.row, { alignItems: "center", gap: SPACE[6] }]}
          >
            <Pill
              title={tabLabel(item)}
              selected={tab === item}
              onPress={() => setTab(item)}
            />
            <T
              accessibilityLabel={t(
                pendingRequestCountIsPartial
                  ? "tabs.manageRequestsPartial"
                  : "tabs.manageRequests",
                { count: pendingRequestCount },
              )}
              style={{
                color: C.action,
                fontSize: 12,
                fontWeight: "700",
                lineHeight: 18,
              }}
            >
              {t(
                pendingRequestCountIsPartial
                  ? "tabs.manageRequestsPartial"
                  : "tabs.manageRequests",
                { count: pendingRequestCount },
              )}
            </T>
          </View>
        );
      })}
    </View>
  );
}

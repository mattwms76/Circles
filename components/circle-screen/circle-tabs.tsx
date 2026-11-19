import { View } from "react-native";
import { SPACE } from "../../lib/ui-scales";
import { Pill, s } from "@/components/circles-ui";
import type { CircleScreenModel } from "../../hooks/circle-screen/use-circle-screen";

export function CircleTabs({
  manageTabAvailable,
  setTab,
  tab,
}: Pick<CircleScreenModel, "manageTabAvailable" | "setTab" | "tab">) {
  return (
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
  );
}

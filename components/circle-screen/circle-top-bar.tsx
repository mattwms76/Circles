import { Pressable, View } from "react-native";

import { C, Icon, s, T } from "@/components/circles-ui";
import { InPageBackControl } from "../../hooks/use-shell-back-control";
import type { CircleScreenModel } from "../../hooks/circle-screen/use-circle-screen";
import { t } from "../../lib/i18n";

export function CircleTopBar({ router }: Pick<CircleScreenModel, "router">) {
  // On narrow layouts the shell header shows the back control and the "Circle" title, so this
  // bar would only repeat them.
  return (
    <InPageBackControl>
      <View
        style={[
          s.between,
          {
            alignItems: "flex-start",
            flexWrap: "wrap",
            gap: 8,
            marginBottom: 15,
          },
        ]}
      >
        <Pressable
          onPress={() =>
            router.canGoBack() ? router.back() : router.replace("/circles")
          }
          accessibilityRole="button"
          accessibilityLabel={t("circle.backToYourPeople")}
          style={[
            s.row,
            {
              alignSelf: "flex-start",
              flexGrow: 1,
              flexShrink: 1,
              gap: 7,
              minHeight: 44,
              minWidth: 0,
            },
          ]}
        >
          <Icon name="arrow-back" size={17} />
          <T
            numberOfLines={2}
            style={{ color: C.muted, fontSize: 12, lineHeight: 18 }}
          >
            {t("circle.backToYourPeople")}
          </T>
        </Pressable>
        <T style={[s.eyebrow, { alignSelf: "center", flexShrink: 1 }]}>
          {t("circle.circleSpace")}
        </T>
      </View>
    </InPageBackControl>
  );
}

import { View } from "react-native";
import { Image } from "@/components/media-image";
import { C, T } from "@/components/circles-ui";
import type { CircleScreenModel } from "../../hooks/circle-screen/use-circle-screen";
import { circleCategoryLabel } from "../../lib/i18n/labels";
import { t } from "../../lib/i18n";
import { inkOnBackground } from "../../lib/ui-accessibility";

export function CircleCover({
  coverAspectRatio,
  group,
}: Pick<CircleScreenModel, "coverAspectRatio"> & {
  group: NonNullable<CircleScreenModel["group"]>;
}) {
  const circleInitial = (group.name.trim()[0] ?? "C").toUpperCase();
  const placeholderFill = group.color || C.sage;
  const placeholderInk = inkOnBackground(placeholderFill);
  const placeholder = (
    <View
      style={{
        width: "100%",
        aspectRatio: coverAspectRatio,
        backgroundColor: placeholderFill,
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <T
        style={{
          fontSize: 48,
          fontWeight: "800",
          color: placeholderInk,
          opacity: 0.9,
        }}
      >
        {circleInitial}
      </T>
    </View>
  );

  return (
    <View
      style={{
        borderRadius: 20,
        overflow: "hidden",
        backgroundColor: placeholderFill,
      }}
    >
      {group.image ? (
        <Image
          accessible={false}
          source={{ uri: group.image }}
          style={{ width: "100%", aspectRatio: coverAspectRatio }}
          contentFit="cover"
          unavailableLabel={t("common.photoUnavailable")}
          fallback={placeholder}
        />
      ) : (
        placeholder
      )}
      <View
        style={{
          position: "absolute",
          left: 17,
          top: 17,
          backgroundColor: "#FFFFFFE8",
          paddingVertical: 6,
          paddingHorizontal: 10,
          borderRadius: 8,
          maxWidth: "80%",
        }}
      >
        <T
          accessibilityLabel={circleCategoryLabel(group.category)}
          numberOfLines={2}
          ellipsizeMode="tail"
          variant="eyebrow"
          style={{ color: C.secondary }}
        >
          {circleCategoryLabel(group.category).toUpperCase()}
        </T>
      </View>
    </View>
  );
}

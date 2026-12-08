import { View } from "react-native";
import { Image } from "@/components/media-image";
import { CircleCoverMark } from "@/components/circle-cover-mark";
import { C, T } from "@/components/circles-ui";
import type { CircleScreenModel } from "../../hooks/circle-screen/use-circle-screen";
import { circleCategoryLabel } from "../../lib/i18n/labels";

export function CircleCover({
  coverAspectRatio,
  group,
}: Pick<CircleScreenModel, "coverAspectRatio"> & {
  group: NonNullable<CircleScreenModel["group"]>;
}) {
  const fill = group.color || C.sage;
  const mark = (
    <CircleCoverMark
      name={group.name}
      fill={fill}
      aspectRatio={coverAspectRatio}
    />
  );
  return (
    <View
      style={{
        borderRadius: 20,
        overflow: "hidden",
        backgroundColor: fill,
      }}
    >
      {group.image ? (
        <Image
          accessible={false}
          source={{ uri: group.image }}
          style={{ width: "100%", aspectRatio: coverAspectRatio }}
          contentFit="cover"
          fallback={<CircleCoverMark name={group.name} fill={fill} />}
        />
      ) : (
        mark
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

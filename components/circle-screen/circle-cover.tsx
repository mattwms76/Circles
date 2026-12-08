import { useEffect, useState } from "react";
import { View } from "react-native";
import { Image } from "@/components/media-image";
import { C, T } from "@/components/circles-ui";
import { CircleInitialCover } from "@/components/circle-initial-cover";
import type { CircleScreenModel } from "../../hooks/circle-screen/use-circle-screen";
import { circleCategoryLabel } from "../../lib/i18n/labels";

export function CircleCover({
  coverAspectRatio,
  group,
}: Pick<CircleScreenModel, "coverAspectRatio"> & {
  group: NonNullable<CircleScreenModel["group"]>;
}) {
  const [coverFailed, setCoverFailed] = useState(false);
  useEffect(() => {
    setCoverFailed(false);
  }, [group.image]);
  return (
    <View
      style={{
        borderRadius: 20,
        overflow: "hidden",
        backgroundColor: C.sage,
      }}
    >
      {group.image && !coverFailed ? (
        <Image
          accessible={false}
          source={{ uri: group.image }}
          style={{ width: "100%", aspectRatio: coverAspectRatio }}
          contentFit="cover"
          onError={() => setCoverFailed(Boolean(1))}
        />
      ) : (
        <CircleInitialCover
          name={group.name}
          color={group.color || C.sage}
          aspectRatio={coverAspectRatio}
        />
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

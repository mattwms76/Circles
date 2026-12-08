import { useState } from "react";
import { ScrollView, View, type LayoutChangeEvent } from "react-native";
import { Image } from "@/components/media-image";
import { StatusMessage } from "@/components/status-message";
import { C, T } from "@/components/circles-ui";
import { PostVideo } from "../post-video";
import { SPACE } from "../../lib/ui-scales";
import type { PostCardModel } from "../../hooks/post-card/use-post-card";
import { t } from "../../lib/i18n";

function PhotoFrame({
  uri,
  accessibilityLabel,
  width,
}: {
  uri: string;
  accessibilityLabel: string;
  width?: number;
}) {
  return (
    <Image
      source={{ uri }}
      style={{
        width: width ?? "100%",
        aspectRatio: 1.38,
      }}
      contentFit="cover"
      transition={180}
      accessible
      accessibilityRole="image"
      accessibilityLabel={accessibilityLabel}
      unavailableLabel={t("common.photoUnavailable")}
      retryLabel={t("common.retryPhoto")}
      unavailableContent={
        <StatusMessage
          message={t("common.photoUnavailable2")}
          tone="error"
          style={{ fontSize: 14, fontWeight: "700", textAlign: "center" }}
        />
      }
    />
  );
}

export function PostCardMedia({
  mediaAccessibilityLabel,
  post,
}: Pick<PostCardModel, "mediaAccessibilityLabel" | "post">) {
  const extras = (post.mediaExtras ?? []).filter(
    (uri): uri is string => typeof uri === "string" && uri.trim().length > 0,
  );
  const photos =
    post.media && post.mediaType === "photo" ? [post.media, ...extras] : extras;
  const [activeIndex, setActiveIndex] = useState(0);
  const [pageWidth, setPageWidth] = useState(0);

  if (post.media && post.mediaType === "video") {
    return (
      <PostVideo
        uri={post.media}
        {...(post.mediaPoster ? { poster: post.mediaPoster } : {})}
        accessibilityLabel={mediaAccessibilityLabel}
      />
    );
  }

  if (!photos.length) return null;

  if (photos.length === 1) {
    return (
      <PhotoFrame
        uri={photos[0]!}
        accessibilityLabel={mediaAccessibilityLabel}
      />
    );
  }

  function onLayout(event: LayoutChangeEvent) {
    const next = Math.round(event.nativeEvent.layout.width);
    if (next > 0 && next !== pageWidth) setPageWidth(next);
  }

  return (
    <View onLayout={onLayout}>
      {pageWidth > 0 ? (
        <ScrollView
          horizontal
          pagingEnabled
          showsHorizontalScrollIndicator={false}
          onMomentumScrollEnd={(event) => {
            const width =
              pageWidth || event.nativeEvent.layoutMeasurement.width || 1;
            const next = Math.round(event.nativeEvent.contentOffset.x / width);
            setActiveIndex(
              Math.max(
                0,
                Math.min(photos.length - 1, Number.isFinite(next) ? next : 0),
              ),
            );
          }}
        >
          {photos.map((uri, index) => (
            <View key={`${uri}:${index}`} style={{ width: pageWidth }}>
              <PhotoFrame
                uri={uri}
                width={pageWidth}
                accessibilityLabel={
                  index === 0
                    ? mediaAccessibilityLabel
                    : t("feed.photoOf", {
                        current: index + 1,
                        total: photos.length,
                      })
                }
              />
            </View>
          ))}
        </ScrollView>
      ) : (
        <View style={{ width: "100%", aspectRatio: 1.38 }} />
      )}
      <T
        variant="meta"
        style={{
          color: C.secondary,
          textAlign: "center",
          fontWeight: "700",
          paddingTop: SPACE[10],
        }}
      >
        {t("feed.photoOf", {
          current: activeIndex + 1,
          total: photos.length,
        })}
      </T>
    </View>
  );
}

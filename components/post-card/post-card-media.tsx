import { Image } from "@/components/media-image";
import { StatusMessage } from "@/components/status-message";
import { PostVideo } from "../post-video";
import type { PostCardModel } from "../../hooks/post-card/use-post-card";

export function PostCardMedia({
  mediaAccessibilityLabel,
  post,
}: Pick<PostCardModel, "mediaAccessibilityLabel" | "post">) {
  return (
    <>
      {post.media &&
        (post.mediaType === "video" ? (
          <PostVideo
            uri={post.media}
            {...(post.mediaPoster ? { poster: post.mediaPoster } : {})}
            accessibilityLabel={mediaAccessibilityLabel}
          />
        ) : (
          <Image
            source={{ uri: post.media }}
            style={{ width: "100%", aspectRatio: 1.38 }}
            contentFit="cover"
            transition={180}
            accessible
            accessibilityRole="image"
            accessibilityLabel={mediaAccessibilityLabel}
            unavailableLabel="Photo unavailable"
            retryLabel="Retry photo"
            unavailableContent={
              <StatusMessage
                message="Photo unavailable."
                tone="error"
                style={{ fontSize: 14, fontWeight: "700", textAlign: "center" }}
              />
            }
          />
        ))}
    </>
  );
}

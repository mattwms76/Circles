import { MediaPlaceholder, useMediaSource } from "@/components/media-image";
import { StatusMessage } from "@/components/status-message";
import { useEffect, useState } from "react";

import { useVideoPlayer, VideoView } from "expo-video";

export function PostVideo({
  uri,
  accessibilityLabel,
}: {
  uri: string;
  accessibilityLabel: string;
}) {
  const [retryAttempt, setRetryAttempt] = useState(0);
  return (
    <PostVideoSource
      key={`${uri}:${retryAttempt}`}
      uri={uri}
      accessibilityLabel={accessibilityLabel}
      onRetry={
        retryAttempt === 0
          ? () => setRetryAttempt((attempt) => attempt + 1)
          : undefined
      }
    />
  );
}

export function PostVideoSource({
  uri,
  accessibilityLabel,
  onRetry,
}: {
  uri: string;
  accessibilityLabel: string;
  onRetry?: () => void;
}) {
  const source = useMediaSource(uri);
  const player = useVideoPlayer(source, (p) => {
    p.loop = true;
  });
  const [failed, setFailed] = useState(() => player.status === "error");

  useEffect(() => {
    const subscription = player.addListener("statusChange", ({ status }) => {
      if (status === "error") setFailed(true);
    });
    return () => subscription.remove();
  }, [player]);

  if (source === null) {
    return (
      <MediaPlaceholder
        label={`${accessibilityLabel} loading`}
        style={{ width: "100%", aspectRatio: 1.38 }}
      />
    );
  }

  if (failed) {
    return (
      <MediaPlaceholder
        label="Video unavailable"
        style={{ width: "100%", aspectRatio: 1.38 }}
        retryLabel="Retry video"
        onRetry={onRetry}
      >
        <StatusMessage
          message="Video unavailable."
          tone="error"
          style={{ fontSize: 14, fontWeight: "700", textAlign: "center" }}
        />
      </MediaPlaceholder>
    );
  }

  return (
    <VideoView
      player={player}
      style={{ width: "100%", aspectRatio: 1.38 }}
      nativeControls
      contentFit="cover"
      accessible
      accessibilityRole="image"
      accessibilityLabel={accessibilityLabel}
    />
  );
}

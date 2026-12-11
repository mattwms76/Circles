import { MediaPlaceholder, useMediaSource } from "@/components/media-image";
import { StatusMessage } from "@/components/status-message";
import { useEffect, useState } from "react";
import { Platform, type TextStyle } from "react-native";

import { useVideoPlayer, VideoView } from "expo-video";
import { useForegroundState } from "../hooks/use-foreground-state";
import { t } from "../lib/i18n";

// Web long tokens must contribute a shrinkable min-content width. Native Text
// retains its normal wrapping, without web CSS or message truncation.
export const webLongTextWrap: TextStyle =
  Platform.OS === "web" ? ({ overflowWrap: "anywhere" } as TextStyle) : {};

export function ChatVideo({ uri, width }: { uri: string; width: number }) {
  const [retryAttempt, setRetryAttempt] = useState(0);
  return (
    <ChatVideoSource
      key={`${uri}:${retryAttempt}`}
      uri={uri}
      width={width}
      onRetry={
        retryAttempt === 0
          ? () => setRetryAttempt((attempt) => attempt + 1)
          : undefined
      }
    />
  );
}

function ChatVideoSource({
  uri,
  width,
  onRetry,
}: {
  uri: string;
  width: number;
  onRetry?: () => void;
}) {
  const source = useMediaSource(uri);
  if (source === null) {
    return (
      <MediaPlaceholder
        label={t("chat.videoAttachmentLoading")}
        style={{ width, aspectRatio: 1.38 }}
      />
    );
  }
  return (
    <AuthorizedChatVideo source={source} width={width} onRetry={onRetry} />
  );
}

function AuthorizedChatVideo({
  source,
  width,
  onRetry,
}: {
  source: { uri: string; headers?: Record<string, string> };
  width: number;
  onRetry?: () => void;
}) {
  const player = useVideoPlayer({ ...source, useCaching: false });
  const [failed, setFailed] = useState(() => player.status === "error");
  const foreground = useForegroundState();

  useEffect(() => {
    if (!foreground) player.pause();
  }, [foreground, player]);

  useEffect(() => {
    const subscription = player.addListener("statusChange", ({ status }) => {
      if (status === "error") setFailed(true);
    });
    return () => subscription.remove();
  }, [player]);

  if (failed) {
    return (
      <MediaPlaceholder
        label={t("common.videoUnavailable")}
        style={{ width, aspectRatio: 1.38 }}
        retryLabel={t("common.retryVideo")}
        onRetry={onRetry}
      >
        <StatusMessage
          message={t("common.videoUnavailable2")}
          tone="error"
          style={{ fontSize: 12, fontWeight: "700", textAlign: "center" }}
        />
      </MediaPlaceholder>
    );
  }

  return (
    <VideoView
      player={player}
      accessible
      accessibilityLabel={t("chat.videoAttachment")}
      style={{ width, aspectRatio: 1.38 }}
      nativeControls
      contentFit="contain"
    />
  );
}

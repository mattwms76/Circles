import {
  Image,
  MediaPlaceholder,
  useMediaSource,
} from "@/components/media-image";
import { StatusMessage } from "@/components/status-message";
import { C, Icon } from "@/components/circles-ui";
import { useEffect, useState } from "react";
import { Pressable, View } from "react-native";

import { useVideoPlayer, VideoView } from "expo-video";
import { useForegroundState } from "../hooks/use-foreground-state";
import { t } from "../lib/i18n";

const VIDEO_FRAME = { width: "100%", aspectRatio: 1.38 } as const;

/**
 * Feed video. Until the member presses play, only the small poster image (if the post has one)
 * is fetched; the video itself is not requested, so a scrolled feed never downloads clips nobody
 * plays. Both requests go through the same authorized /api/media/ path.
 */
export function PostVideo({
  uri,
  poster,
  accessibilityLabel,
}: {
  uri: string;
  poster?: string | null;
  accessibilityLabel: string;
}) {
  const [playing, setPlaying] = useState(false);
  const [retryAttempt, setRetryAttempt] = useState(0);
  if (!playing) {
    return (
      <PostVideoPoster
        poster={poster ?? null}
        accessibilityLabel={accessibilityLabel}
        onPlay={() => setPlaying(true)}
      />
    );
  }
  return (
    <PostVideoSource
      key={`${uri}:${retryAttempt}`}
      uri={uri}
      accessibilityLabel={accessibilityLabel}
      onRetry={() => setRetryAttempt((attempt) => attempt + 1)}
    />
  );
}

export function PostVideoPoster({
  poster,
  accessibilityLabel,
  onPlay,
}: {
  poster: string | null;
  accessibilityLabel: string;
  onPlay: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t("feed.play", { accessibilityLabel })}
      onPress={onPlay}
      style={[VIDEO_FRAME, styles.poster]}
    >
      {poster ? (
        <Image
          source={{ uri: poster }}
          style={FILL}
          contentFit="cover"
          transition={180}
          accessible={false}
          fallback={<View style={styles.posterFallback} />}
        />
      ) : (
        <View style={[FILL, styles.posterFallback]} />
      )}
      <View style={styles.playButton} pointerEvents="none">
        <Icon name="play" size={30} color={C.actionText} />
      </View>
    </Pressable>
  );
}

function PostVideoSource({
  uri,
  accessibilityLabel,
  onRetry,
}: {
  uri: string;
  accessibilityLabel: string;
  onRetry?: () => void;
}) {
  const source = useMediaSource(uri);
  if (source === null) {
    return (
      <MediaPlaceholder
        label={t("feed.mediaLoading", { label: accessibilityLabel })}
        style={VIDEO_FRAME}
      />
    );
  }
  return (
    <AuthorizedPostVideo
      source={source}
      accessibilityLabel={accessibilityLabel}
      onRetry={onRetry}
    />
  );
}

function AuthorizedPostVideo({
  source,
  accessibilityLabel,
  onRetry,
}: {
  source: { uri: string; headers?: Record<string, string> };
  accessibilityLabel: string;
  onRetry?: () => void;
}) {
  const player = useVideoPlayer({ ...source, useCaching: false }, (p) => {
    p.loop = true;
    // Mounted only after the member pressed play and the authorized source resolved.
    p.play();
  });
  const [failed, setFailed] = useState(() => player.status === "error");
  const foreground = useForegroundState();

  // A clip must not keep playing, with sound, after the app is backgrounded or the tab hidden.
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
        style={VIDEO_FRAME}
        retryLabel={t("common.retryVideo")}
        onRetry={onRetry}
      >
        <StatusMessage
          message={t("common.videoUnavailable2")}
          tone="error"
          style={{ fontSize: 14, fontWeight: "700", textAlign: "center" }}
        />
      </MediaPlaceholder>
    );
  }

  return (
    <VideoView
      player={player}
      style={VIDEO_FRAME}
      nativeControls
      contentFit="cover"
      accessibilityLabel={accessibilityLabel}
    />
  );
}

const FILL = {
  position: "absolute",
  top: 0,
  right: 0,
  bottom: 0,
  left: 0,
} as const;

const styles = {
  poster: {
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
    backgroundColor: "#E8E9E2",
  },
  posterFallback: {
    backgroundColor: "#E8E9E2",
  },
  playButton: {
    width: 64,
    height: 64,
    borderRadius: 32,
    alignItems: "center",
    justifyContent: "center",
    paddingLeft: 4,
    backgroundColor: C.action,
    borderWidth: 2,
    borderColor: "#FFFFFF",
  },
} as const;

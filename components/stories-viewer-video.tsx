import { useEffect, useState } from "react";
import { ActivityIndicator, AppState, View } from "react-native";
import { useNavigation } from "expo-router";
import { useEvent, useEventListener } from "expo";
import { useVideoPlayer, VideoView } from "expo-video";
import { useMediaSource } from "@/components/media-image";
import { styles } from "./stories-viewer-styles";
import { storyPlaybackDuration } from "../lib/stories-viewer";
import { t } from "../lib/i18n";

/** Readiness of one piece of story media, reported by whichever player is mounted. */
export type MediaReadiness = {
  ready: boolean;
  error: boolean;
  durationMs: number;
};

/** Only the currently displayed video's authorized source is mounted. The hook releases its player on unmount. */
export function StoryVideoMedia({
  uri,
  paused,
  onReadiness,
  label,
  onEnded,
}: {
  uri: string;
  paused: boolean;
  onReadiness: (state: MediaReadiness) => void;
  label: string;
  onEnded?: () => void;
}) {
  const source = useMediaSource(uri);
  if (!source)
    return (
      <View style={styles.media}>
        <ActivityIndicator
          color="#FFFFFF"
          accessibilityLabel={t("stories.preparingAuthorizedVideo")}
        />
      </View>
    );
  return (
    <AuthorizedStoryVideo
      source={source}
      paused={paused}
      onReadiness={onReadiness}
      label={label}
      onEnded={onEnded}
    />
  );
}
function AuthorizedStoryVideo({
  source,
  paused,
  onReadiness,
  label,
  onEnded,
}: {
  source: { uri: string; headers?: Record<string, string> };
  paused: boolean;
  onReadiness: (state: MediaReadiness) => void;
  label: string;
  onEnded?: () => void;
}) {
  const player = useVideoPlayer({ ...source, useCaching: false }, (video) => {
    video.loop = false;
    video.staysActiveInBackground = false;
    video.timeUpdateEventInterval = 0.1;
  });
  const { status } = useEvent(player, "statusChange", {
    status: player.status,
  });
  const { isPlaying } = useEvent(player, "playingChange", {
    isPlaying: player.playing,
  });
  const loadedSource = useEvent(player, "sourceLoad");
  const [firstFrame, setFirstFrame] = useState(false);
  const navigation = useNavigation();
  const durationMs = storyPlaybackDuration("video", loadedSource?.duration);
  useEventListener(player, "playToEnd", () => onEnded?.());
  useEffect(() => {
    onReadiness({
      ready: firstFrame && status === "readyToPlay" && (isPlaying || paused),
      error: status === "error",
      durationMs,
    });
  }, [durationMs, firstFrame, isPlaying, onReadiness, paused, status]);
  useEffect(() => {
    if (
      paused ||
      status !== "readyToPlay" ||
      !navigation.isFocused() ||
      AppState.currentState !== "active"
    )
      player.pause();
    else player.play();
  }, [navigation, paused, player, status]);
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => {
      if (state !== "active") player.pause();
    });
    const blur = navigation.addListener("blur", () => player.pause());
    return () => {
      subscription.remove();
      blur();
    };
  }, [navigation, player]);
  return (
    <VideoView
      player={player}
      nativeControls={false}
      contentFit="contain"
      fullscreenOptions={{ enable: false }}
      allowsPictureInPicture={false}
      startsPictureInPictureAutomatically={false}
      playsInline
      onFirstFrameRender={() => setFirstFrame(true)}
      accessibilityLabel={label}
      style={styles.media}
    />
  );
}

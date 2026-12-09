/**
 * Video trim before upload.
 *
 * Circles already depends on expo-image-picker and react-native-compressor.
 * There is no separate trim encoder in the tree, so the practical approach is:
 *
 * 1. Native library picks use `allowsEditing: true` (wired in use-create-media),
 *    which opens the OS trim UI on iOS before the asset is returned.
 * 2. Recorded clips are already duration-capped by the in-app recorder
 *    (30s / 60s), then re-encoded by video-compression.native.ts.
 * 3. Web / Expo Go cannot trim; the original file is uploaded unchanged, matching
 *    the existing compression fail-open behaviour.
 *
 * This module documents the contract and exposes a small helper so publish
 * code can refuse an out-of-range trim window without inventing a new encoder.
 */

export type VideoTrimWindow = {
  /** Inclusive start, milliseconds from the beginning of the source. */
  startMs: number;
  /** Exclusive end, milliseconds from the beginning of the source. */
  endMs: number;
  /** Known source duration when available. */
  durationMs?: number;
};

export const VIDEO_TRIM_MIN_MS = 500;
export const VIDEO_TRIM_MAX_MS = 60_000;

/** Returns an error message when the window is unusable, otherwise null. */
export function videoTrimIssue(window: VideoTrimWindow): string | null {
  if (
    !Number.isFinite(window.startMs) ||
    !Number.isFinite(window.endMs) ||
    window.startMs < 0 ||
    window.endMs <= window.startMs
  ) {
    return "Choose a trim range that starts before it ends.";
  }
  const length = window.endMs - window.startMs;
  if (length < VIDEO_TRIM_MIN_MS) {
    return "That clip is too short to share.";
  }
  if (length > VIDEO_TRIM_MAX_MS) {
    return "Trim the video to 60 seconds or less.";
  }
  if (
    typeof window.durationMs === "number" &&
    Number.isFinite(window.durationMs) &&
    window.endMs > window.durationMs + 250
  ) {
    return "That trim range is longer than the video.";
  }
  return null;
}

/**
 * True when the platform is expected to present a native trim UI via ImagePicker
 * `allowsEditing`. Web never does; native may, depending on OS support.
 */
export function nativeVideoTrimPreferred(
  platformOS: string = typeof process !== "undefined"
    ? process.env.EXPO_OS || ""
    : "",
): boolean {
  return platformOS === "ios" || platformOS === "android";
}

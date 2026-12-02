import { MAX_UPLOAD_BYTES, MAX_VIDEO_POSTER_EDGE } from "../shared/limits";

/**
 * Client-side video preparation targets. Native builds re-encode picked and recorded videos to
 * roughly 720p H.264 MP4 before upload; the server limit stays 20 MB either way.
 */
export const VIDEO_COMPRESSION_TARGET = {
  /** Longest edge: 1280 x 720 for landscape, 720 x 1280 for portrait. */
  maxEdge: 1280,
  /** About 2 Mbps keeps a 60-second clip near 15 MB, comfortably under the 20 MB limit. */
  bitrate: 2_000_000,
} as const;

/** One still frame for the feed poster, taken just after the start to skip black lead-in frames. */
export const VIDEO_POSTER_CAPTURE = {
  timeMs: 500,
  quality: 0.7,
  maxEdge: MAX_VIDEO_POSTER_EDGE,
} as const;

/**
 * Upload the re-encoded file only when it is a real, smaller MP4 within the limit. A failed or
 * larger encode (already small sources often grow) falls back to the original file.
 */
export function shouldUseCompressedVideo({
  originalBytes,
  compressedBytes,
  maxBytes = MAX_UPLOAD_BYTES,
}: {
  originalBytes: number | null | undefined;
  compressedBytes: number | null | undefined;
  maxBytes?: number;
}): boolean {
  if (
    typeof compressedBytes !== "number" ||
    !Number.isSafeInteger(compressedBytes) ||
    compressedBytes <= 0 ||
    compressedBytes > Math.min(maxBytes, MAX_UPLOAD_BYTES)
  ) {
    return false;
  }
  if (
    typeof originalBytes !== "number" ||
    !Number.isSafeInteger(originalBytes) ||
    originalBytes <= 0
  ) {
    // An unknown original size can still be replaced by a valid in-limit encode.
    return true;
  }
  return compressedBytes < originalBytes;
}

/** Scales a frame to fit inside `maxEdge` on both sides, never enlarging it. */
export function fitWithinEdge(
  width: number,
  height: number,
  maxEdge: number = VIDEO_POSTER_CAPTURE.maxEdge,
): { width: number; height: number } | null {
  if (
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    width <= 0 ||
    height <= 0
  ) {
    return null;
  }
  const scale = Math.min(1, maxEdge / Math.max(width, height));
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

/** Seconds into the video for the poster frame: 0.5 s, or the midpoint of a shorter clip. */
export function posterCaptureSeconds(durationSeconds: number): number {
  const preferred = VIDEO_POSTER_CAPTURE.timeMs / 1000;
  if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) return 0;
  return Math.min(preferred, durationSeconds / 2);
}

/** Native compressors return either a file:// URI or a bare absolute path. */
export function fileUriFromCompressorOutput(output: string): string {
  return output.startsWith("/") ? `file://${output}` : output;
}

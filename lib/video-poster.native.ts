import { File } from "expo-file-system";
import { getThumbnailAsync } from "expo-video-thumbnails";
import { MAX_UPLOAD_BYTES } from "../shared/limits";
import { VIDEO_POSTER_CAPTURE } from "./video-upload-policy";

/**
 * Grabs one JPEG frame from a local video for its feed poster. expo-video-thumbnails is part of
 * the Expo SDK, so this also works in Expo Go. Returns null on any failure: a video post without
 * a poster still publishes and shows a plain play card.
 */
export async function createVideoPosterBase64(
  uri: string,
): Promise<string | null> {
  let thumbnailUri: string | null = null;
  try {
    const thumbnail = await getThumbnailAsync(uri, {
      time: VIDEO_POSTER_CAPTURE.timeMs,
      quality: VIDEO_POSTER_CAPTURE.quality,
    });
    thumbnailUri = thumbnail.uri;
    const file = new File(thumbnail.uri);
    if (!file.exists || file.size <= 0 || file.size > MAX_UPLOAD_BYTES)
      return null;
    return await file.base64();
  } catch {
    return null;
  } finally {
    if (thumbnailUri) {
      try {
        const file = new File(thumbnailUri);
        if (file.exists) file.delete();
      } catch {
        // Best-effort cleanup of the thumbnail cache file.
      }
    }
  }
}

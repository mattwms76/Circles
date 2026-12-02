import type {
  RecordedVideoDraft,
  RecordingDuration,
} from "../shared/recorded-video";
import { t } from "./i18n";

function unsupported(): Error {
  return new Error(t("recording.recordingIsAvailableInTheNative"));
}

/** Web has no native CameraView cache output to inspect or adopt. */
export async function prepareRecordedVideo(
  _uri: string,
  _maxDurationSeconds: RecordingDuration,
  _maxBytes: number,
): Promise<RecordedVideoDraft> {
  throw unsupported();
}

/** There is no app-owned native recording cache on web. */
export async function deleteRecordedVideo(_uri: string): Promise<void> {
  // Intentional no-op: never attempt filesystem deletion from the web shim.
}

/** Web recording is unsupported for this MP4-only capture flow. */
export async function recordedVideoBase64(
  _draft: RecordedVideoDraft,
  _maxBytes: number,
): Promise<string> {
  throw unsupported();
}

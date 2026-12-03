import Constants from "expo-constants";
import { File } from "expo-file-system";
import { inspectRecordedMp4 } from "../shared/recorded-video";
import { base64FromBytes } from "./recorded-video-files.native";
import {
  fileUriFromCompressorOutput,
  shouldUseCompressedVideo,
  VIDEO_COMPRESSION_TARGET,
} from "./video-upload-policy";

type CompressorModule = typeof import("react-native-compressor");

/**
 * react-native-compressor is a native (Nitro) module, present only in development and release
 * builds. Expo Go has no such module, so it is loaded lazily and any load failure means "upload
 * the original".
 */
function loadCompressor(): CompressorModule | null {
  if (
    Constants.appOwnership === "expo" ||
    Constants.executionEnvironment === "storeClient"
  )
    return null;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require("react-native-compressor") as CompressorModule;
  } catch {
    return null;
  }
}

function safeDelete(uri: string | null, keep: string) {
  if (!uri || uri === keep) return;
  try {
    const file = new File(uri);
    if (file.exists) file.delete();
  } catch {
    // Best-effort cleanup of the compressor's cache output.
  }
}

/**
 * Re-encodes a local video to roughly 720p H.264 MP4 and returns it as base64, or null when the
 * original should be uploaded instead (Expo Go, encoder failure, or no size saving). Location and
 * other source metadata are dropped from the re-encoded file. A recording's re-encode is checked
 * against the same duration and size rules the server applies to recordings.
 */
export async function compressedVideoBase64(
  source: { uri: string; fileSize?: number | null },
  options: {
    maxBytes: number;
    recording?: { maxDurationSeconds: 30 | 60 };
  },
): Promise<string | null> {
  const compressor = loadCompressor();
  if (!compressor) return null;
  let outputUri: string | null = null;
  try {
    const output = await compressor.Video.compress(source.uri, {
      compressionMethod: "manual",
      maxSize: VIDEO_COMPRESSION_TARGET.maxEdge,
      bitrate: VIDEO_COMPRESSION_TARGET.bitrate,
      minimumFileSizeForCompress: 0,
      preserveMetadata: false,
    });
    outputUri = fileUriFromCompressorOutput(output);
    if (outputUri === source.uri) return null;
    const file = new File(outputUri);
    let originalBytes = source.fileSize ?? null;
    if (!originalBytes) {
      try {
        originalBytes = new File(source.uri).size;
      } catch {
        originalBytes = null;
      }
    }
    if (
      !file.exists ||
      !shouldUseCompressedVideo({
        originalBytes,
        compressedBytes: file.size,
        maxBytes: options.maxBytes,
      })
    ) {
      return null;
    }
    const bytes = await file.bytes();
    if (bytes.byteLength !== file.size) return null;
    if (options.recording) {
      inspectRecordedMp4(bytes, {
        maxDurationSeconds: options.recording.maxDurationSeconds,
        maxBytes: options.maxBytes,
      });
    }
    return base64FromBytes(bytes);
  } catch {
    return null;
  } finally {
    safeDelete(outputUri, source.uri);
  }
}

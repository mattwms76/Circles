/**
 * Web and test fallback: there is no on-device video encoder, so the original file is uploaded
 * unchanged. Native builds use video-compression.native.ts.
 */
export async function compressedVideoBase64(
  _source: { uri: string; fileSize?: number | null },
  _options: {
    maxBytes: number;
    recording?: { maxDurationSeconds: 30 | 60 };
  },
): Promise<string | null> {
  return null;
}

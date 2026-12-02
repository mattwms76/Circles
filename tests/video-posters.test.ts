import { readFileSync } from "node:fs";
import sharp from "sharp";
import { moduleFamilySource } from "./helpers/social-source";
import { describe, expect, it } from "vitest";
import { canonicalPostPublishPayload } from "../lib/post-publish-attempt";
import {
  fileUriFromCompressorOutput,
  fitWithinEdge,
  posterCaptureSeconds,
  shouldUseCompressedVideo,
  VIDEO_COMPRESSION_TARGET,
} from "../lib/video-upload-policy";
import { postPublicationPayloadHash } from "../server/social-posts";
import {
  createPostInput,
  validateVideoPosterUpload,
} from "../server/social-router";
import {
  MAX_UPLOAD_BYTES,
  MAX_VIDEO_POSTER_BYTES,
  MAX_VIDEO_POSTER_EDGE,
} from "../shared/limits";

const VIDEO =
  "/media/social-encrypted/7/123e4567-e89b-42d3-a456-426614174000.mp4.enc";
const POSTER =
  "/media/social-encrypted/7/223e4567-e89b-42d3-a456-426614174000.jpg.enc";
const validH264AacMp4 = readFileSync(
  new URL("./fixtures/sec27-valid-h264-aac.mp4", import.meta.url),
);
const source = (path: string) =>
  readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

async function raster(
  width: number,
  height: number,
  format: "png" | "webp" | "jpeg",
): Promise<Buffer> {
  return sharp({
    create: {
      width,
      height,
      channels: 4,
      background: { r: 237, g: 96, b: 74, alpha: 0.5 },
    },
  })
    .toFormat(format)
    .toBuffer();
}

describe("client video compression policy", () => {
  it("targets roughly 720p within the unchanged 20 MB limit", () => {
    expect(VIDEO_COMPRESSION_TARGET.maxEdge).toBe(1280);
    expect(VIDEO_COMPRESSION_TARGET.bitrate).toBeLessThanOrEqual(2_500_000);
    expect(MAX_UPLOAD_BYTES).toBe(20 * 1024 * 1024);
  });

  it("uploads the encode only when it is smaller and within the limit", () => {
    expect(
      shouldUseCompressedVideo({
        originalBytes: 18_000_000,
        compressedBytes: 6_000_000,
      }),
    ).toBe(true);
    expect(
      shouldUseCompressedVideo({
        originalBytes: 2_000_000,
        compressedBytes: 2_400_000,
      }),
    ).toBe(false);
    expect(
      shouldUseCompressedVideo({
        originalBytes: 40_000_000,
        compressedBytes: MAX_UPLOAD_BYTES + 1,
      }),
    ).toBe(false);
    expect(
      shouldUseCompressedVideo({
        originalBytes: 40_000_000,
        compressedBytes: 9_000_000,
        maxBytes: 8_000_000,
      }),
    ).toBe(false);
    expect(
      shouldUseCompressedVideo({ originalBytes: 1, compressedBytes: 0 }),
    ).toBe(false);
    expect(
      shouldUseCompressedVideo({
        originalBytes: undefined,
        compressedBytes: 5_000_000,
      }),
    ).toBe(true);
    expect(
      shouldUseCompressedVideo({
        originalBytes: 5_000_000,
        compressedBytes: null,
      }),
    ).toBe(false);
  });

  it("fits poster frames inside the edge without enlarging", () => {
    expect(fitWithinEdge(1920, 1080)).toEqual({ width: 1280, height: 720 });
    expect(fitWithinEdge(1080, 1920)).toEqual({ width: 720, height: 1280 });
    expect(fitWithinEdge(640, 360)).toEqual({ width: 640, height: 360 });
    expect(fitWithinEdge(0, 360)).toBeNull();
    expect(fitWithinEdge(Number.NaN, 360)).toBeNull();
  });

  it("captures the poster just after the start, or mid-way through very short clips", () => {
    expect(posterCaptureSeconds(12)).toBe(0.5);
    expect(posterCaptureSeconds(0.4)).toBeCloseTo(0.2);
    expect(posterCaptureSeconds(Number.NaN)).toBe(0);
  });

  it("normalizes compressor output paths to file URIs", () => {
    expect(fileUriFromCompressorOutput("/tmp/a.mp4")).toBe("file:///tmp/a.mp4");
    expect(fileUriFromCompressorOutput("file:///tmp/a.mp4")).toBe(
      "file:///tmp/a.mp4",
    );
  });

  it("falls back to the original file on web, in Expo Go, and on encoder failure", () => {
    const web = source("lib/video-compression.ts");
    expect(web).toMatch(/return null/);
    const native = source("lib/video-compression.native.ts");
    expect(native).toContain('require("react-native-compressor")');
    expect(native).toContain('appOwnership === "expo"');
    expect(native).toContain('"storeClient"');
    expect(native).toContain("preserveMetadata: false");
    expect(native).toMatch(/catch[\s\S]*return null/);
    expect(source("lib/video-poster.native.ts")).toContain(
      "expo-video-thumbnails",
    );
  });
});

describe("server video poster validation", () => {
  it("re-encodes a large poster to a bounded JPEG", async () => {
    const verified = await validateVideoPosterUpload(
      await raster(2400, 1350, "png"),
      "image/png",
    );
    expect(verified.mimeType).toBe("image/jpeg");
    expect(verified.bytes.length).toBeLessThanOrEqual(MAX_VIDEO_POSTER_BYTES);
    const meta = await sharp(verified.bytes).metadata();
    expect(meta.format).toBe("jpeg");
    expect(meta.width).toBe(MAX_VIDEO_POSTER_EDGE);
    expect(meta.height).toBe(720);
  });

  it("keeps small posters at their size", async () => {
    const verified = await validateVideoPosterUpload(
      await raster(320, 180, "webp"),
      "image/webp",
    );
    const meta = await sharp(verified.bytes).metadata();
    expect([meta.format, meta.width, meta.height]).toEqual(["jpeg", 320, 180]);
  });

  it("rejects videos, mismatched and non-raster bytes as posters", async () => {
    await expect(
      validateVideoPosterUpload(validH264AacMp4, "video/mp4"),
    ).rejects.toThrow(/poster must be a JPEG, PNG, or WEBP/);
    await expect(
      validateVideoPosterUpload(validH264AacMp4, "image/jpeg"),
    ).rejects.toThrow();
    await expect(
      validateVideoPosterUpload(Buffer.from("<svg></svg>"), "image/png"),
    ).rejects.toThrow();
  });

  it("routes poster uploads through the poster validator and refuses poster recordings", () => {
    const router = moduleFamilySource("social-router");
    expect(router).toContain('purpose: z.literal("videoPoster").optional()');
    expect(router).toMatch(
      /input\.purpose === "videoPoster"\s*\?\s*await validateVideoPosterUpload/,
    );
    expect(router).toContain("A video poster cannot be a recording");
  });
});

describe("createPost poster input", () => {
  const base = { text: "", media: VIDEO, mediaType: "video" as const };

  it("accepts a managed poster on a video post", () => {
    expect(
      createPostInput.parse({ ...base, mediaPoster: POSTER }).mediaPoster,
    ).toBe(POSTER);
    expect(createPostInput.parse(base).mediaPoster).toBeUndefined();
  });

  it("rejects posters on photo posts and unmanaged poster URLs", () => {
    expect(
      createPostInput.safeParse({
        text: "",
        media: POSTER,
        mediaType: "photo",
        mediaPoster: POSTER,
      }).success,
    ).toBe(false);
    expect(
      createPostInput.safeParse({
        ...base,
        mediaPoster: "https://images.example/poster.jpg",
      }).success,
    ).toBe(false);
  });

  it("keeps pre-poster publication hashes stable and binds the poster when sent", () => {
    const withoutPoster = postPublicationPayloadHash(base);
    expect(withoutPoster).toBe(
      postPublicationPayloadHash({ ...base, mediaPoster: "  " }),
    );
    expect(
      postPublicationPayloadHash({ ...base, mediaPoster: POSTER }),
    ).not.toBe(withoutPoster);
  });

  it("carries the poster in the client's canonical retry payload only when present", () => {
    expect(
      canonicalPostPublishPayload({ ...base, mediaPoster: ` ${POSTER} ` }),
    ).toEqual({
      ...base,
      media: VIDEO,
      mediaPoster: POSTER,
      circleId: undefined,
    });
    expect(canonicalPostPublishPayload(base)).not.toHaveProperty("mediaPoster");
  });
});

import { describe, expect, it } from "vitest";
import {
  nativeVideoTrimPreferred,
  videoTrimIssue,
  VIDEO_TRIM_MAX_MS,
  VIDEO_TRIM_MIN_MS,
} from "../lib/video-trim";

describe("videoTrimIssue", () => {
  it("accepts a normal clip under the max length", () => {
    expect(
      videoTrimIssue({ startMs: 0, endMs: 12_000, durationMs: 20_000 }),
    ).toBeNull();
  });

  it("rejects inverted or empty ranges", () => {
    expect(videoTrimIssue({ startMs: 5_000, endMs: 5_000 })).toMatch(/starts/);
    expect(videoTrimIssue({ startMs: -1, endMs: 2_000 })).toMatch(/starts/);
  });

  it("rejects clips shorter than the minimum", () => {
    expect(
      videoTrimIssue({
        startMs: 0,
        endMs: VIDEO_TRIM_MIN_MS - 1,
      }),
    ).toMatch(/too short/);
  });

  it("rejects clips longer than 60 seconds", () => {
    expect(
      videoTrimIssue({
        startMs: 0,
        endMs: VIDEO_TRIM_MAX_MS + 1,
        durationMs: VIDEO_TRIM_MAX_MS + 1,
      }),
    ).toMatch(/60 seconds/);
  });

  it("rejects a window past the source duration", () => {
    expect(
      videoTrimIssue({ startMs: 0, endMs: 10_000, durationMs: 5_000 }),
    ).toMatch(/longer than the video/);
  });
});

describe("nativeVideoTrimPreferred", () => {
  it("is true on iOS and Android only", () => {
    expect(nativeVideoTrimPreferred("ios")).toBe(true);
    expect(nativeVideoTrimPreferred("android")).toBe(true);
    expect(nativeVideoTrimPreferred("web")).toBe(false);
  });
});

/**
 * Adaptive video quality for a live host. Pure decision logic, so the step-down and step-up rules
 * are testable without a camera or a network. The session applies the chosen tier to the outgoing
 * video sender; this module never touches WebRTC itself.
 */

export type VideoTier = "high" | "medium" | "low";

export type VideoTierSettings = {
  tier: VideoTier;
  maxBitrate: number;
  scaleResolutionDownBy: number;
};

/** Ordered best to worst. Stepping down means a higher index. */
export const VIDEO_TIERS: readonly VideoTierSettings[] = [
  { tier: "high", maxBitrate: 1_200_000, scaleResolutionDownBy: 1 },
  { tier: "medium", maxBitrate: 500_000, scaleResolutionDownBy: 2 },
  { tier: "low", maxBitrate: 200_000, scaleResolutionDownBy: 4 },
];

/** One reading of the connection, taken from the outgoing video path. */
export type QualitySample = {
  /** Round-trip time in milliseconds. */
  roundTripMs: number;
  /** Share of packets lost, from 0 to 1. */
  lossRatio: number;
};

export type QualityState = {
  index: number;
  badStreak: number;
  goodStreak: number;
};

/** Two bad readings in a row step down; three good readings in a row step back up. */
export const STEP_DOWN_AFTER = 2;
export const STEP_UP_AFTER = 3;

export const INITIAL_QUALITY_STATE: QualityState = {
  index: 0,
  badStreak: 0,
  goodStreak: 0,
};

export function classifySample(
  sample: QualitySample,
): "good" | "bad" | "severe" | "neutral" {
  if (sample.roundTripMs > 800 || sample.lossRatio > 0.2) return "severe";
  if (sample.roundTripMs > 400 || sample.lossRatio > 0.08) return "bad";
  if (sample.roundTripMs < 250 && sample.lossRatio < 0.02) return "good";
  return "neutral";
}

/**
 * Advance the quality state by one sample. A severe reading drops straight to the lowest tier,
 * because a stream that is freezing should not wait for two more samples.
 */
export function nextQualityState(
  state: QualityState,
  sample: QualitySample,
): QualityState {
  const lowest = VIDEO_TIERS.length - 1;
  switch (classifySample(sample)) {
    case "severe":
      return { index: lowest, badStreak: 0, goodStreak: 0 };
    case "bad": {
      const badStreak = state.badStreak + 1;
      if (badStreak >= STEP_DOWN_AFTER) {
        return {
          index: Math.min(lowest, state.index + 1),
          badStreak: 0,
          goodStreak: 0,
        };
      }
      return { ...state, badStreak, goodStreak: 0 };
    }
    case "good": {
      const goodStreak = state.goodStreak + 1;
      if (goodStreak >= STEP_UP_AFTER) {
        return {
          index: Math.max(0, state.index - 1),
          badStreak: 0,
          goodStreak: 0,
        };
      }
      return { ...state, goodStreak, badStreak: 0 };
    }
    case "neutral":
      return { ...state, badStreak: 0, goodStreak: 0 };
  }
}

export function settingsFor(state: QualityState): VideoTierSettings {
  return VIDEO_TIERS[state.index] ?? VIDEO_TIERS[VIDEO_TIERS.length - 1];
}

/**
 * Read the video path's round trip and loss from a stats report. Returns null when the report has
 * no remote video reading yet, so a missing reading never looks like a good one.
 */
export function qualitySampleFromStats(
  stats: Iterable<unknown>,
): QualitySample | null {
  for (const entry of stats) {
    const report = entry as {
      type?: unknown;
      kind?: unknown;
      roundTripTime?: unknown;
      fractionLost?: unknown;
    };
    if (report.type !== "remote-inbound-rtp" || report.kind !== "video") {
      continue;
    }
    if (
      typeof report.roundTripTime !== "number" ||
      typeof report.fractionLost !== "number"
    ) {
      continue;
    }
    return {
      roundTripMs: report.roundTripTime * 1000,
      lossRatio: Math.min(1, Math.max(0, report.fractionLost)),
    };
  }
  return null;
}

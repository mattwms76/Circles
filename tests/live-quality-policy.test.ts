import { describe, expect, it } from "vitest";
import {
  INITIAL_QUALITY_STATE,
  nextQualityState,
  qualitySampleFromStats,
  settingsFor,
  type QualityState,
} from "../components/live-quality-policy";

const GOOD = { roundTripMs: 120, lossRatio: 0 };
const BAD = { roundTripMs: 500, lossRatio: 0.1 };
const SEVERE = { roundTripMs: 900, lossRatio: 0 };
const NEUTRAL = { roundTripMs: 300, lossRatio: 0.03 };

function run(
  state: QualityState,
  samples: { roundTripMs: number; lossRatio: number }[],
) {
  return samples.reduce(nextQualityState, state);
}

describe("adaptive video quality", () => {
  it("starts at the highest tier", () => {
    expect(settingsFor(INITIAL_QUALITY_STATE).tier).toBe("high");
  });

  it("steps down only after two bad readings in a row, not on one blip", () => {
    const once = run(INITIAL_QUALITY_STATE, [BAD]);
    expect(settingsFor(once).tier).toBe("high");
    const twice = run(INITIAL_QUALITY_STATE, [BAD, BAD]);
    expect(settingsFor(twice).tier).toBe("medium");
  });

  it("drops straight to the lowest tier on a severe reading", () => {
    expect(settingsFor(run(INITIAL_QUALITY_STATE, [SEVERE])).tier).toBe("low");
  });

  it("steps back up only after three good readings in a row", () => {
    const down = run(INITIAL_QUALITY_STATE, [SEVERE]);
    expect(settingsFor(run(down, [GOOD, GOOD])).tier).toBe("low");
    expect(settingsFor(run(down, [GOOD, GOOD, GOOD])).tier).toBe("medium");
  });

  it("never steps above the top or below the bottom tier", () => {
    expect(
      settingsFor(run(INITIAL_QUALITY_STATE, [GOOD, GOOD, GOOD, GOOD])).tier,
    ).toBe("high");
    expect(
      settingsFor(run(INITIAL_QUALITY_STATE, [SEVERE, SEVERE, BAD, BAD, BAD]))
        .tier,
    ).toBe("low");
  });

  it("a neutral reading resets both streaks", () => {
    const state = run(INITIAL_QUALITY_STATE, [BAD, NEUTRAL, BAD]);
    expect(settingsFor(state).tier).toBe("high");
  });

  it("reads remote video round trip and loss from a stats report", () => {
    const stats = [
      { type: "outbound-rtp", kind: "video" },
      {
        type: "remote-inbound-rtp",
        kind: "video",
        roundTripTime: 0.25,
        fractionLost: 0.05,
      },
    ];
    expect(qualitySampleFromStats(stats)).toEqual({
      roundTripMs: 250,
      lossRatio: 0.05,
    });
  });

  it("returns null when there is no reading, so silence never counts as good", () => {
    expect(
      qualitySampleFromStats([{ type: "outbound-rtp", kind: "video" }]),
    ).toBeNull();
    expect(
      qualitySampleFromStats([
        {
          type: "remote-inbound-rtp",
          kind: "audio",
          roundTripTime: 0.1,
          fractionLost: 0,
        },
      ]),
    ).toBeNull();
  });
});

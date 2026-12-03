import { describe, expect, it } from "vitest";
import { d28LiveMediaBadgeLabel } from "../lib/live-media-badge";
import { sourceWithDataHooks } from "./helpers/with-data-hooks";

const liveScreenSource = sourceWithDataHooks("app/live/[id].tsx");

describe("D28-017 Live media badge", () => {
  it("uses truthful phase-specific copy while retaining the ready and connecting labels", () => {
    expect(d28LiveMediaBadgeLabel("error")).toBe("VIDEO UNAVAILABLE");
    expect(d28LiveMediaBadgeLabel("ready")).toBe("LIVE");
    expect(d28LiveMediaBadgeLabel("joining")).toBe("CONNECTING");
    expect(d28LiveMediaBadgeLabel("admitted")).toBe("CONNECTING");
  });

  it("uses the phase mapping in the existing over-video badge without changing its viewer count", () => {
    expect(liveScreenSource).toContain(
      "d28LiveMediaBadgeLabel(mediaState.phase)",
    );
    expect(liveScreenSource).toContain("· {Number(live.viewers)} watching");
  });
});

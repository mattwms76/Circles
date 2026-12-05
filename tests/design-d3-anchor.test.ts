import { describe, expect, it, vi } from "vitest";
import {
  createTranscriptAnchor,
  TRANSCRIPT_ANCHOR_TOLERANCE_PX,
  TRANSCRIPT_NEAR_BOTTOM_PX,
} from "../lib/transcript-anchor";

function fixture() {
  const anchor = createTranscriptAnchor();
  let actualOffset = 0;
  const scroll = {
    scrollTo: vi.fn(({ y }: { y: number; animated: boolean }) => {
      actualOffset = y;
    }),
    scrollToEnd: vi.fn(),
  };
  anchor.onViewportLayout(400, scroll);
  anchor.onContentSizeChange(1800, 1, scroll);
  anchor.onMessagesChange(20, false, [10, 20], scroll);
  anchor.onMessageLayout(10, 450, 110, scroll);
  anchor.onMessageLayout(20, 1600, 110, scroll);
  anchor.onScroll(480, 400);
  actualOffset = 480;
  scroll.scrollToEnd.mockClear();
  scroll.scrollTo.mockClear();
  return { anchor, scroll, offset: () => actualOffset };
}

describe("D3 coordinated transcript geometry (synthetic layout units, not browser/device pixels)", () => {
  it("documents the 80px near-bottom and 4px stability targets", () => {
    expect(TRANSCRIPT_NEAR_BOTTOM_PX).toBe(80);
    expect(TRANSCRIPT_ANCHOR_TOLERANCE_PX).toBe(4);
  });
  it.each(["size-first", "row-first"])(
    "retains the visible message through prepended history and late media/reflow growth: %s",
    (order) => {
      const { anchor, scroll, offset } = fixture();
      const viewportTop = 450 - offset();
      anchor.holdPosition();
      if (order === "size-first") anchor.onContentSizeChange(3000, 2, scroll);
      anchor.onMessageLayout(10, 1650, 110, scroll);
      if (order === "row-first") anchor.onContentSizeChange(3000, 2, scroll);
      expect(Math.abs(1650 - offset() - viewportTop)).toBeLessThanOrEqual(4);
      anchor.onScroll(offset(), 400); // the host acknowledges the compensation
      anchor.onContentSizeChange(3327.5, 2, scroll);
      anchor.onMessageLayout(10, 1977.5, 110, scroll);
      expect(Math.abs(1977.5 - offset() - viewportTop)).toBeLessThanOrEqual(4);
      expect(scroll.scrollToEnd).not.toHaveBeenCalled();
      expect(anchor.position().away).toBe(true);
    },
  );
  it("incoming arrival and below-anchor media growth do not move an older reader", () => {
    const { anchor, scroll, offset } = fixture();
    anchor.onMessagesChange(21, false, [10, 20, 21], scroll);
    anchor.onContentSizeChange(2060, 1, scroll);
    anchor.onMessageLayout(21, 1840, 190, scroll);
    expect(offset()).toBe(480);
    expect(scroll.scrollToEnd).not.toHaveBeenCalled();
    expect(anchor.position()).toEqual({ away: true, newMessages: true });
  });
  it.each([80, 79, 0])(
    "auto-follows incoming and content growth at distance %i",
    (distance) => {
      const { anchor, scroll } = fixture();
      anchor.onScroll(1800 - 400 - distance, 400);
      anchor.onMessagesChange(21, false, [10, 20, 21], scroll);
      anchor.onContentSizeChange(2000, 1, scroll);
      expect(scroll.scrollToEnd).toHaveBeenCalled();
      expect(anchor.position()).toEqual({ away: false, newMessages: false });
    },
  );
  it("81px is older reading; an own arrival or explicit jump overrides it", () => {
    const { anchor, scroll } = fixture();
    anchor.onScroll(1800 - 400 - 81, 400);
    anchor.onMessagesChange(21, false, [10, 20, 21], scroll);
    expect(scroll.scrollToEnd).not.toHaveBeenCalled();
    expect(anchor.position().newMessages).toBe(true);
    anchor.onMessagesChange(22, true, [10, 20, 21, 22], scroll);
    expect(scroll.scrollToEnd).toHaveBeenCalledWith({ animated: false });
    anchor.onScroll(480, 400);
    anchor.followLatest(scroll, true);
    expect(scroll.scrollToEnd).toHaveBeenLastCalledWith({ animated: true });
    expect(anchor.position()).toEqual({ away: false, newMessages: false });
  });
  it("a viewport shrink follows latest only when already following", () => {
    const { anchor, scroll } = fixture();
    anchor.onViewportLayout(250, scroll);
    expect(scroll.scrollToEnd).not.toHaveBeenCalled();
    anchor.followLatest(scroll);
    scroll.scrollToEnd.mockClear();
    anchor.onViewportLayout(200, scroll);
    expect(scroll.scrollToEnd).toHaveBeenCalledOnce();
  });
  it("history fallback compensates exactly once and never forces a later bottom jump", () => {
    const anchor = createTranscriptAnchor();
    const scroll = { scrollTo: vi.fn(), scrollToEnd: vi.fn() };
    anchor.onContentSizeChange(900, 1, scroll);
    anchor.onScroll(320, 400);
    anchor.onContentSizeChange(2100, 2, scroll);
    anchor.onContentSizeChange(2200, 2, scroll);
    expect(scroll.scrollTo).toHaveBeenCalledExactlyOnceWith({
      y: 1520,
      animated: false,
    });
    expect(scroll.scrollToEnd).toHaveBeenCalledOnce();
  });
  it("subscriber cleanup prevents late position updates", () => {
    const { anchor, scroll } = fixture();
    const listener = vi.fn();
    const unsubscribe = anchor.subscribe(listener);
    unsubscribe();
    anchor.followLatest(scroll);
    expect(listener).toHaveBeenCalledOnce();
  });
});

// These doubles exercise the installed web geometry seam, not observed browser pixels.
describe("D3 proactive geometry when a row moves without onLayout", () => {
  it("reads the current visible row and restores content growth without any sibling layout event", async () => {
    const { findD3WebVisibleRow, measureD3WebRow } =
      await import("../lib/design-d3-scroll-state");
    const { anchor, scroll, offset } = fixture();
    let y = 450;
    const node = {
      getBoundingClientRect: () => ({
        top: 100 + y - offset(),
        bottom: 100 + y - offset() + 110,
        height: 110,
      }),
    };
    const scrollNode = {
      get scrollTop() {
        return offset();
      },
      getBoundingClientRect: () => ({ top: 100, bottom: 500, height: 400 }),
    };
    const measured = findD3WebVisibleRow(scrollNode, [{ id: 10, node }]);
    expect(measured).toEqual({ id: 10, y: 450, height: 110 });
    anchor.onScroll(offset(), 400, measured);
    const capture = anchor.captureMeasurement();
    expect(capture).not.toBeNull();
    y += 327.5;
    anchor.onContentSizeChange(2127.5, 1, scroll);
    const growth = measureD3WebRow(scrollNode, { id: 10, node });
    anchor.onMeasuredAnchor(capture!, growth!.y, growth!.height, scroll);
    expect(Math.abs(y - offset() - -30)).toBeLessThanOrEqual(4);
    expect(scroll.scrollToEnd).not.toHaveBeenCalled();
  });
  it("late native measurements cannot override a newer reader position or explicit jump", () => {
    const { anchor, scroll } = fixture();
    const oldCapture = anchor.captureMeasurement();
    anchor.onScroll(600, 400);
    anchor.onMeasuredAnchor(oldCapture!, 950, 110, scroll);
    expect(scroll.scrollTo).not.toHaveBeenCalled();
    const laterCapture = anchor.captureMeasurement();
    anchor.followLatest(scroll);
    anchor.onMeasuredAnchor(laterCapture!, 1000, 110, scroll);
    expect(scroll.scrollTo).not.toHaveBeenCalled();
  });
  it("visible-row lookup is logarithmic and refuses absent or malformed geometry", async () => {
    const { findD3WebVisibleRow, measureD3WebRow } =
      await import("../lib/design-d3-scroll-state");
    let reads = 0;
    const scrollNode = {
      scrollTop: 5000,
      getBoundingClientRect: () => ({ top: 0, bottom: 400, height: 400 }),
    };
    const rows = Array.from({ length: 1024 }, (_, index) => ({
      id: index + 1,
      node: {
        getBoundingClientRect: () => {
          reads += 1;
          return {
            top: index * 100 - 5000,
            bottom: index * 100 - 5000 + 80,
            height: 80,
          };
        },
      },
    }));
    expect(findD3WebVisibleRow(scrollNode, rows)?.id).toBe(51);
    expect(reads).toBeLessThanOrEqual(11);
    expect(findD3WebVisibleRow({}, rows)).toBeNull();
    expect(measureD3WebRow(scrollNode, { id: 1, node: null })).toBeNull();
  });
});

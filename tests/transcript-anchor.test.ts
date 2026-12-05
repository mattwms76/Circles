import { describe, expect, it, vi } from "vitest";
import { createTranscriptAnchor } from "../lib/transcript-anchor";

function harness() {
  const anchor = createTranscriptAnchor();
  const scrollView = {
    scrollToEnd: vi.fn(),
    scrollTo: vi.fn(),
  };
  const sizeChange = (height: number, pageCount: number | undefined) =>
    anchor.onContentSizeChange(height, pageCount, scrollView);
  return { anchor, scrollView, sizeChange };
}

describe("transcript anchor", () => {
  it("pins to the newest message on first layout", () => {
    const { scrollView, sizeChange } = harness();
    sizeChange(900, 1);
    expect(scrollView.scrollToEnd).toHaveBeenCalledWith({ animated: false });
    expect(scrollView.scrollTo).not.toHaveBeenCalled();
  });

  it("follows content growth when within the near-bottom threshold", () => {
    const { anchor, scrollView, sizeChange } = harness();
    sizeChange(900, 1);
    anchor.onScroll(420, 400); // 80px from bottom, inclusive.
    sizeChange(1040, 1);
    expect(scrollView.scrollToEnd).toHaveBeenCalledTimes(2);
    expect(scrollView.scrollTo).not.toHaveBeenCalled();
  });

  it("anchors the reader when a history page prepends instead of jumping to the newest message", () => {
    const { anchor, scrollView, sizeChange } = harness();
    sizeChange(900, 1);
    anchor.onScroll(420);
    // The reader is 420px into the transcript. Loading 1200px of earlier
    // messages prepends them above the viewport; the reader must stay on the
    // same message, i.e. land at 420 + 1200.
    sizeChange(2100, 2);
    expect(scrollView.scrollToEnd).toHaveBeenCalledTimes(1);
    expect(scrollView.scrollTo).toHaveBeenCalledWith({
      y: 1620,
      animated: false,
    });
  });

  it("does not treat the very first layout as a history page", () => {
    const { scrollView, sizeChange } = harness();
    sizeChange(900, 2);
    expect(scrollView.scrollToEnd).toHaveBeenCalledTimes(1);
    expect(scrollView.scrollTo).not.toHaveBeenCalled();
  });

  it("keeps the historical reading position after a page settles and later content grows", () => {
    const { anchor, scrollView, sizeChange } = harness();
    sizeChange(900, 1);
    anchor.onScroll(300, 400);
    sizeChange(2100, 2);
    sizeChange(2200, 2);
    expect(scrollView.scrollToEnd).toHaveBeenCalledTimes(1);
    expect(scrollView.scrollTo).toHaveBeenLastCalledWith({
      y: 1500,
      animated: false,
    });
  });
});

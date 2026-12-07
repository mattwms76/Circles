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

  it("pins to the newest message when a new message grows the transcript", () => {
    const { anchor, scrollView, sizeChange } = harness();
    sizeChange(900, 1);
    anchor.onScroll(912);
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

  it("does not drag a reader who scrolled up to the newest message", () => {
    const { anchor, scrollView, sizeChange } = harness();
    anchor.onLayout(600);
    sizeChange(2000, 1);
    anchor.onScroll(300);
    expect(sizeChange(2140, 1)).toBe("held");
    expect(scrollView.scrollToEnd).toHaveBeenCalledTimes(1);
    expect(anchor.isNearBottom()).toBe(false);
  });

  it("follows new messages while the reader is near the end", () => {
    const { anchor, scrollView, sizeChange } = harness();
    anchor.onLayout(600);
    sizeChange(2000, 1);
    anchor.onScroll(1350);
    expect(sizeChange(2100, 1)).toBe("pinned");
    expect(scrollView.scrollToEnd).toHaveBeenCalledTimes(2);
  });

  it("always follows after the reader sends a message", () => {
    const { anchor, scrollView, sizeChange } = harness();
    anchor.onLayout(600);
    sizeChange(2000, 1);
    anchor.onScroll(100);
    anchor.pinNext();
    expect(sizeChange(2100, 1)).toBe("pinned");
    expect(scrollView.scrollToEnd).toHaveBeenCalledTimes(2);
    expect(sizeChange(2200, 1)).toBe("held");
  });

  it("keeps a mid-transcript reader in place after a history page settles", () => {
    const { anchor, scrollView, sizeChange } = harness();
    anchor.onLayout(600);
    sizeChange(900, 1);
    anchor.onScroll(500);
    sizeChange(2100, 2);
    sizeChange(2200, 2);
    expect(scrollView.scrollToEnd).toHaveBeenCalledTimes(1);
  });
});

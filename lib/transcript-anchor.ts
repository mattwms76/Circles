/**
 * Transcript scroll anchoring for chat-style transcripts rendered in a plain
 * ScrollView (oldest first, newest at the bottom).
 *
 * Two different content growths arrive through `onContentSizeChange`:
 * - a prepended history page (from "load earlier messages"), which must keep the
 *   reader anchored to the message they were reading, and
 * - a new message (or any other growth), which keeps the viewport pinned to the
 *   newest message only while the reader is near the end.
 *
 * React Query clears `isFetchingNextPage` in the same commit that renders the
 * prepended page, so fetch-in-flight flags cannot distinguish the two. The page
 * count seen by the last layout pass can: a history page is exactly a page-count
 * increase. Anchoring compensates by the exact content growth so the message the
 * reader was on stays at the same viewport position.
 */
export type TranscriptScrollView = {
  scrollToEnd: (options: { animated: boolean }) => void;
  scrollTo: (options: { y: number; animated: boolean }) => void;
};

/** How close to the end still counts as "reading the latest messages". */
const NEAR_BOTTOM_PX = 100;

export type TranscriptGrowth = "pinned" | "held" | "anchored" | "none";

export function createTranscriptAnchor() {
  let height = 0;
  let offset = 0;
  let viewport = 0;
  let pageCount: number | undefined;
  let pinNextGrowth = false;

  const nearBottom = (contentHeight: number) =>
    contentHeight - (offset + viewport) <= NEAR_BOTTOM_PX;

  return {
    onScroll(offsetY: number) {
      offset = offsetY;
    },
    onLayout(viewportHeight: number) {
      viewport = viewportHeight;
    },
    /** True when the reader is at, or close to, the newest message. */
    isNearBottom() {
      return nearBottom(height);
    },
    /** The next growth always follows the newest message, e.g. after the reader sends one. */
    pinNext() {
      pinNextGrowth = true;
    },
    onContentSizeChange(
      contentHeight: number,
      currentPageCount: number | undefined,
      scrollView: TranscriptScrollView | null,
    ): TranscriptGrowth {
      if (!scrollView) return "none";
      const previousHeight = height;
      height = contentHeight;
      const historyPageArrived =
        pageCount !== undefined &&
        currentPageCount !== undefined &&
        currentPageCount > pageCount &&
        previousHeight > 0;
      pageCount = currentPageCount;
      if (historyPageArrived) {
        const growth = contentHeight - previousHeight;
        if (growth > 0) {
          scrollView.scrollTo({ y: offset + growth, animated: false });
        }
        return "anchored";
      }
      // New content only pulls the reader down when they were already at the end (or just sent a
      // message). Someone reading earlier messages keeps their place.
      const follow =
        pinNextGrowth || previousHeight === 0 || nearBottom(previousHeight);
      pinNextGrowth = false;
      if (!follow) return "held";
      scrollView.scrollToEnd({ animated: false });
      return "pinned";
    },
  };
}

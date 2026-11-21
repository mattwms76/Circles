/**
 * Transcript scroll anchoring for chat-style transcripts rendered in a plain
 * ScrollView (oldest first, newest at the bottom).
 *
 * Two different content growths arrive through `onContentSizeChange`:
 * - a prepended history page (from "load earlier messages"), which must keep the
 *   reader anchored to the message they were reading, and
 * - a new message (or any other growth), which must keep the viewport pinned to
 *   the newest message.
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

export function createTranscriptAnchor() {
  let height = 0;
  let offset = 0;
  let pageCount: number | undefined;

  return {
    onScroll(offsetY: number) {
      offset = offsetY;
    },
    onContentSizeChange(
      contentHeight: number,
      currentPageCount: number | undefined,
      scrollView: TranscriptScrollView | null,
    ) {
      if (!scrollView) return;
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
        return;
      }
      scrollView.scrollToEnd({ animated: false });
    },
  };
}

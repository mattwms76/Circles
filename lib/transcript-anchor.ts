/** Plain oldest-first transcript. All arrival, growth and viewport scrolling uses this policy. */
export const TRANSCRIPT_NEAR_BOTTOM_PX = 80;
export const TRANSCRIPT_ANCHOR_TOLERANCE_PX = 4;

export type TranscriptScrollView = {
  scrollToEnd: (options: { animated: boolean }) => void;
  scrollTo: (options: { y: number; animated: boolean }) => void;
};
export type TranscriptPosition = { away: boolean; newMessages: boolean };
export type TranscriptMeasurement = Readonly<{ id: number; viewportY: number }>;

/**
 * Follow initial layout, confirmed own sends and arrivals within 80 CSS px of the bottom.
 * While reading history, preserve a measured message's viewport top (target <=4 CSS px).
 * Row layout updates also compensate media/reflow growth ABOVE that message, not just
 * prepended pages. If no row has measured yet, history uses exact total-growth fallback.
 * Native layout units follow the same policy; actual device geometry is a separate gate.
 */
export function createTranscriptAnchor() {
  let height = 0;
  let viewport = 0;
  let offset = 0;
  let programmedOffset: number | null = null;
  let following = true;
  let newMessages = false;
  let pageCount: number | undefined;
  let newestId: number | undefined;
  let visibleAnchor: TranscriptMeasurement | null = null;
  const rows = new Map<number, { y: number; height: number }>();
  const listeners = new Set<(position: TranscriptPosition) => void>();
  const position = (): TranscriptPosition => ({
    away: !following,
    newMessages,
  });
  const announce = () => listeners.forEach((listener) => listener(position()));
  const nearBottom = () =>
    viewport > 0 && height - viewport - offset <= TRANSCRIPT_NEAR_BOTTOM_PX;
  const captureAnchor = () => {
    const row = [...rows.entries()]
      .filter(([, layout]) => layout.y + layout.height > offset)
      .sort((a, b) => a[1].y - b[1].y)[0];
    visibleAnchor = row ? { id: row[0], viewportY: row[1].y - offset } : null;
  };
  const restoreAnchor = (scrollView: TranscriptScrollView | null) => {
    if (!visibleAnchor || !scrollView) return;
    const layout = rows.get(visibleAnchor.id);
    if (!layout) return;
    const target = Math.max(0, layout.y - visibleAnchor.viewportY);
    if (Math.abs(target - offset) > 0.5) {
      offset = target;
      programmedOffset = target;
      scrollView.scrollTo({ y: target, animated: false });
    }
  };
  const followLatest = (
    scrollView: TranscriptScrollView | null,
    animated = false,
  ) => {
    following = true;
    newMessages = false;
    visibleAnchor = null;
    offset = Math.max(0, height - viewport);
    programmedOffset = offset;
    scrollView?.scrollToEnd({ animated });
    announce();
  };

  return {
    position,
    subscribe(listener: (value: TranscriptPosition) => void) {
      listeners.add(listener);
      listener(position());
      return () => {
        listeners.delete(listener);
      };
    },
    followLatest,
    captureMeasurement() {
      return following ? null : visibleAnchor;
    },
    onMeasuredAnchor(
      measurement: TranscriptMeasurement,
      y: number,
      rowHeight: number,
      scrollView: TranscriptScrollView | null,
    ) {
      // Reader movement, jump, own-send or a replaced thread invalidates this capture.
      if (following || measurement !== visibleAnchor) return;
      rows.set(measurement.id, { y, height: rowHeight });
      restoreAnchor(scrollView);
    },
    holdPosition() {
      following = false;
      captureAnchor();
      announce();
    },
    onViewportLayout(
      viewportHeight: number,
      scrollView: TranscriptScrollView | null,
    ) {
      viewport = viewportHeight;
      if (following) followLatest(scrollView);
      else restoreAnchor(scrollView);
    },
    onScroll(
      offsetY: number,
      viewportHeight?: number,
      measuredRow?: { id: number; y: number; height: number } | null,
    ) {
      offset = Math.max(0, offsetY);
      if (viewportHeight !== undefined) viewport = viewportHeight;
      if (
        programmedOffset !== null &&
        Math.abs(offset - programmedOffset) <= 0.5
      ) {
        // Acknowledge our correction without reselecting from partly updated sibling rows.
        programmedOffset = null;
        return;
      }
      programmedOffset = null;
      following = nearBottom();
      if (following) {
        newMessages = false;
        visibleAnchor = null;
      } else if (measuredRow) {
        rows.set(measuredRow.id, {
          y: measuredRow.y,
          height: measuredRow.height,
        });
        visibleAnchor = {
          id: measuredRow.id,
          viewportY: measuredRow.y - offset,
        };
      } else captureAnchor();
      announce();
    },
    onMessagesChange(
      id: number | undefined,
      own: boolean,
      ids: readonly number[],
      scrollView: TranscriptScrollView | null,
    ) {
      for (const rowId of rows.keys())
        if (!ids.includes(rowId)) rows.delete(rowId);
      const arrived =
        newestId !== undefined && id !== undefined && id > newestId;
      newestId = id;
      if (!arrived) return;
      if (own || following || nearBottom()) followLatest(scrollView);
      else {
        newMessages = true;
        announce();
      }
    },
    onMessageLayout(
      id: number,
      y: number,
      rowHeight: number,
      scrollView: TranscriptScrollView | null,
    ) {
      rows.set(id, { y, height: rowHeight });
      if (!following) restoreAnchor(scrollView);
    },
    onContentSizeChange(
      contentHeight: number,
      currentPageCount: number | undefined,
      scrollView: TranscriptScrollView | null,
    ) {
      const previousHeight = height;
      height = contentHeight;
      const historyArrived =
        pageCount !== undefined &&
        currentPageCount !== undefined &&
        currentPageCount > pageCount &&
        previousHeight > 0;
      pageCount = currentPageCount;
      if (historyArrived && !visibleAnchor) {
        // Loading earlier is a reading action, even if it started near the bottom.
        following = false;
        offset += Math.max(0, contentHeight - previousHeight);
        programmedOffset = offset;
        scrollView?.scrollTo({ y: offset, animated: false });
        announce();
      } else if (following) followLatest(scrollView);
      else restoreAnchor(scrollView);
    },
  };
}

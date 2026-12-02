export const D28_024_COMPACT_TAB_MAX_WIDTH = 360;
export const D28_024_LARGE_TEXT_SCALE = 1.5;
/**
 * Estimated 1× width of the widest caption ("Discover", 12-point bold). Measured
 * at 47 points in a Roboto web render; the headroom covers wider system fonts.
 */
export const D28_024_WIDEST_CAPTION_WIDTH = 52;
/** Bar gutters (2 × 10) plus the central Create target (44 + 2 × 5 margin). */
const TAB_BAR_FIXED_WIDTH = 20 + 54;
/** Horizontal padding inside each tab (2 × 2). */
const TAB_CAPTION_PADDING = 4;

/** Caption measure available to each of the four equal-width tabs. */
export function d28024TabCaptionMeasure(availableWidth: number): number {
  return (availableWidth - TAB_BAR_FIXED_WIDTH) / 4 - TAB_CAPTION_PADDING;
}

/**
 * Keeps tabs icon-first when platform text enlargement would otherwise force
 * four labels around the central Create target. Besides the compact 1.5× rule,
 * switch whenever the widest caption would no longer fit on one line of its
 * tab, so intermediate scales never break a single word mid-letter
 * ("Disc/over") on any phone width.
 */
export function d28024TabCaptionMode(
  availableWidth: number,
  fontScale: number | undefined,
): "all" | "selected" {
  if (!Number.isFinite(availableWidth)) return "all";
  const scale =
    typeof fontScale === "number" && Number.isFinite(fontScale) && fontScale > 0
      ? fontScale
      : 1;
  const hasCompactWidth = availableWidth <= D28_024_COMPACT_TAB_MAX_WIDTH;
  const hasLargeText = scale >= D28_024_LARGE_TEXT_SCALE;
  const captionWouldBreak =
    D28_024_WIDEST_CAPTION_WIDTH * scale >
    d28024TabCaptionMeasure(availableWidth);

  return (hasCompactWidth && hasLargeText) || captionWouldBreak
    ? "selected"
    : "all";
}

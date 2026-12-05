import { isRecord } from "../shared/guards";

export type D3MeasuredRow = { id: number; y: number; height: number };
function rectOf(
  node: unknown,
): { top: number; bottom: number; height: number } | null {
  if (!isRecord(node) || typeof node.getBoundingClientRect !== "function")
    return null;
  const rect: unknown = node.getBoundingClientRect.call(node);
  if (
    !isRecord(rect) ||
    typeof rect.top !== "number" ||
    typeof rect.bottom !== "number" ||
    typeof rect.height !== "number"
  )
    return null;
  return [rect.top, rect.bottom, rect.height].every(Number.isFinite)
    ? { top: rect.top, bottom: rect.bottom, height: rect.height }
    : null;
}
function viewportOf(node: unknown) {
  const rect = rectOf(node);
  return rect &&
    isRecord(node) &&
    typeof node.scrollTop === "number" &&
    Number.isFinite(node.scrollTop)
    ? { ...rect, offset: node.scrollTop }
    : null;
}

/** RN Web ResizeObserver does not announce a same-size row that moved. Read actual geometry. */
export function measureD3WebRow(
  scrollNode: unknown,
  row: { id: number; node: unknown },
): D3MeasuredRow | null {
  const viewport = viewportOf(scrollNode);
  const rect = rectOf(row.node);
  return viewport && rect
    ? {
        id: row.id,
        y: rect.top - viewport.top + viewport.offset,
        height: rect.height,
      }
    : null;
}

/** Chronological rows have monotone bottoms: O(log n) DOM reads, no per-scroll full scan. */
export function findD3WebVisibleRow(
  scrollNode: unknown,
  rows: readonly { id: number; node: unknown }[],
): D3MeasuredRow | null {
  const viewport = viewportOf(scrollNode);
  if (!viewport || !rows.length) return null;
  let low = 0;
  let high = rows.length - 1;
  let candidate: {
    id: number;
    rect: NonNullable<ReturnType<typeof rectOf>>;
  } | null = null;
  while (low <= high) {
    const index = Math.floor((low + high) / 2);
    const row = rows[index];
    const rect = rectOf(row.node);
    // Unmounted/unmeasured rows must not become a fabricated anchor.
    if (!rect) return null;
    if (rect.bottom > viewport.top) {
      candidate = { id: row.id, rect };
      high = index - 1;
    } else low = index + 1;
  }
  return candidate && candidate.rect.top < viewport.bottom
    ? {
        id: candidate.id,
        y: candidate.rect.top - viewport.top + viewport.offset,
        height: candidate.rect.height,
      }
    : null;
}

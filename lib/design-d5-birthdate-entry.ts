import { parseDateOfBirth } from "../shared/age";
import { getFormattingLocale } from "./i18n";

export type BirthdateSelection = { start: number; end: number };

function formatDigits(digits: string): string {
  return [digits.slice(0, 4), digits.slice(4, 6), digits.slice(6, 8)]
    .filter(Boolean)
    .join("-");
}

function caretForDigits(value: string, count: number): number {
  if (count === 0) return 0;
  let seen = 0;
  for (let index = 0; index < value.length; index += 1) {
    if (/\d/.test(value[index])) seen += 1;
    if (seen === count) return index + 1;
  }
  return value.length;
}

/** Year-first direct entry; never reinterpret a day-first paste or truncate a date. */
export function updateBirthdateEntry(
  previous: string,
  next: string,
  selection: BirthdateSelection = {
    start: previous.length,
    end: previous.length,
  },
): { value: string; selection: BirthdateSelection } {
  let start = 0;
  while (
    start < previous.length &&
    start < next.length &&
    previous[start] === next[start]
  )
    start += 1;
  let end = previous.length;
  let nextEnd = next.length;
  while (
    end > start &&
    nextEnd > start &&
    previous[end - 1] === next[nextEnd - 1]
  ) {
    end -= 1;
    nextEnd -= 1;
  }
  // Use the native selection to disambiguate edits in repeated digits.
  const insertedLength =
    next.length - (previous.length - (selection.end - selection.start));
  if (
    insertedLength >= 0 &&
    next.slice(0, selection.start) === previous.slice(0, selection.start) &&
    next.slice(selection.start + insertedLength) ===
      previous.slice(selection.end)
  ) {
    start = selection.start;
    end = selection.end;
    nextEnd = start + insertedLength;
  }
  let raw = next;
  let caret = nextEnd;
  // Backspace/Delete at a generated separator removes the adjacent digit too,
  // rather than reinserting the separator and trapping the cursor.
  if (nextEnd === start && previous.slice(start, end) === "-") {
    if (selection.start > start) {
      const removeAt = start - 1;
      raw = next.slice(0, removeAt) + next.slice(removeAt + 1);
      caret = removeAt;
    } else {
      raw = next.slice(0, start) + next.slice(start + 1);
      caret = start;
    }
  }
  const digits = raw.replace(/[\s/-]/g, "");
  // Malformed/overlong paste remains visible and invalid; no silent normalization
  // into a different valid birthday. The shared parser remains the authority.
  if (!/^\d{0,8}$/.test(digits)) {
    return { value: raw, selection: { start: caret, end: caret } };
  }
  const digitCaret = raw.slice(0, caret).replace(/\D/g, "").length;
  const value = formatDigits(digits);
  const position = caretForDigits(value, digitCaret);
  return { value, selection: { start: position, end: position } };
}

/** Calendar-only preview, with UTC fixed so a timezone cannot change the date. */
export function birthdatePreview(value: string): string | null {
  const date = parseDateOfBirth(value);
  if (!date) return null;
  try {
    return new Intl.DateTimeFormat(getFormattingLocale(), {
      year: "numeric",
      month: "long",
      day: "numeric",
      timeZone: "UTC",
    }).format(new Date(Date.UTC(date.year, date.month - 1, date.day)));
  } catch {
    return value;
  }
}

import { hasMessage, t } from "./i18n";

/**
 * Shared visible and accessible count copy; callers retain their own number
 * formatting. Nouns with a `counts.<noun>` catalog entry are translated with the
 * active locale's plural rules; any other noun keeps the English singular/plural.
 */
export function countNoun(
  count: number,
  singular: string,
  plural = `${singular}s`,
) {
  const key = `counts.${singular}Noun`;
  if (hasMessage(key)) {
    return t(key as "counts.memberNoun", { count });
  }
  return count === 1 ? singular : plural;
}

export function countLabel(
  count: number,
  singular: string,
  plural = `${singular}s`,
) {
  const key = `counts.${singular}`;
  if (hasMessage(key)) {
    return t(key as "counts.member", { count });
  }
  return `${count} ${countNoun(count, singular, plural)}`;
}

const WORD_JOINER = "\u2060";

/**
 * Keeps hyphenated words such as "sign-in" on one line.
 *
 * Without this, a compact heading like "Add email sign-in" can break after
 * the hyphen and strand "in" on its own line. Word joiners are invisible,
 * ignored by screen readers and respected by web and native text layout, so
 * the hyphenated word wraps as a single unit.
 */
export function keepHyphenatedWordsTogether(text: string): string {
  return text.replace(/(\w)-(\w)/g, `$1${WORD_JOINER}-${WORD_JOINER}$2`);
}

/** Canonical stored English labels; UI labels are localized separately. Migration 0065. */
export const CIRCLE_CATEGORIES = [
  "Lifestyle",
  "Outdoors",
  "Design",
  "Photography",
  "Fitness",
  "Music",
  "Food",
  "Travel",
  "Books",
  "Gaming",
  "Technology",
  "Art",
] as const;
export type CircleCategory = (typeof CIRCLE_CATEGORIES)[number];
export const DEFAULT_CIRCLE_CATEGORY: CircleCategory = "Lifestyle";
export const LEGACY_CIRCLE_CATEGORIES: Readonly<
  Record<string, CircleCategory>
> = {
  running: "Fitness",
  mountains: "Outdoors",
  coffee: "Food",
  photo: "Photography",
};
/** ECMAScript trim whitespace. SQL uses this same set, not PostgreSQL's space-only btrim. */
export const CIRCLE_CATEGORY_TRIM_CHARACTERS =
  "\u0009\u000a\u000b\u000c\u000d\u0020\u00a0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a\u2028\u2029\u202f\u205f\u3000\ufeff";
const BY_LOWER_CASE = new Map<string, CircleCategory>([
  ...Object.entries(LEGACY_CIRCLE_CATEGORIES),
  ...CIRCLE_CATEGORIES.map(
    (category) => [category.toLowerCase(), category] as const,
  ),
]);
export function normalizeCircleCategory(value: unknown): CircleCategory | null {
  return typeof value === "string"
    ? (BY_LOWER_CASE.get(value.trim().toLowerCase()) ?? null)
    : null;
}
export function isCircleCategory(value: unknown): value is CircleCategory {
  return (
    typeof value === "string" &&
    (CIRCLE_CATEGORIES as readonly string[]).includes(value)
  );
}
/** Bounded, exact pre-migration spellings; never a LIKE pattern. */
export function circleCategoryStoredValues(category: CircleCategory): string[] {
  return [
    category,
    category.toLowerCase(),
    ...Object.entries(LEGACY_CIRCLE_CATEGORIES)
      .filter(([, replacement]) => replacement === category)
      .map(([legacy]) => legacy),
  ];
}

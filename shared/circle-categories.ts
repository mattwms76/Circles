/**
 * The one list of circle categories. Discover filters, Create choices, onboarding interests,
 * server validation and the database check constraint (migration 0064) all use it.
 *
 * The English name is what is stored on the circle; members see it translated through
 * `circleCategoryLabel`. Adding a category needs a translation in every catalog and a
 * migration that replaces `circles_category_check`.
 */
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

/**
 * Values stored before the shared list existed (the example seed used these), mapped to the
 * category that replaces them. Migration 0064 applies the same mapping to stored circles.
 */
export const LEGACY_CIRCLE_CATEGORIES: Readonly<
  Record<string, CircleCategory>
> = {
  running: "Fitness",
  mountains: "Outdoors",
  coffee: "Food",
  photo: "Photography",
};

const BY_LOWER_CASE = new Map<string, CircleCategory>([
  ...Object.entries(LEGACY_CIRCLE_CATEGORIES),
  ...CIRCLE_CATEGORIES.map(
    (category) => [category.toLowerCase(), category] as const,
  ),
]);

/**
 * Every stored value a category filter should match: the category itself plus the older
 * spellings migration 0064 replaces, so Discover works before and after that migration.
 */
export function circleCategoryStoredValues(category: CircleCategory): string[] {
  return [
    category,
    category.toLowerCase(),
    ...Object.entries(LEGACY_CIRCLE_CATEGORIES)
      .filter(([, replacement]) => replacement === category)
      .map(([legacy]) => legacy),
  ];
}

export function isCircleCategory(value: unknown): value is CircleCategory {
  return (
    typeof value === "string" &&
    (CIRCLE_CATEGORIES as readonly string[]).includes(value)
  );
}

/**
 * The stored category for a value from a client, ignoring case and surrounding space and
 * accepting legacy values, or null when it is not a category.
 */
export function normalizeCircleCategory(value: string): CircleCategory | null {
  return BY_LOWER_CASE.get(value.trim().toLowerCase()) ?? null;
}

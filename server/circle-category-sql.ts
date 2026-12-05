import { inArray, sql, type SQLWrapper } from "drizzle-orm";
import {
  CIRCLE_CATEGORY_TRIM_CHARACTERS,
  circleCategoryStoredValues,
  normalizeCircleCategory,
} from "../shared/circle-categories";
import { apiError } from "./api-error";
export function requireCircleCategory(value: unknown) {
  const category = normalizeCircleCategory(value);
  if (!category) apiError("BAD_REQUEST", "Choose a supported circle category");
  return category;
}
export function normalizedStoredCategorySql(column: SQLWrapper) {
  return sql<string>`lower(btrim(${column}, ${CIRCLE_CATEGORY_TRIM_CHARACTERS}))`;
}
export function circleCategoryFilterSql(column: SQLWrapper, value: string) {
  return inArray(
    normalizedStoredCategorySql(column),
    circleCategoryStoredValues(requireCircleCategory(value)).map((item) =>
      item.toLowerCase(),
    ),
  );
}

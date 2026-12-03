import { readFileSync } from "node:fs";
import path from "node:path";
import { PgDialect, getTableConfig } from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";
import { circles } from "../drizzle/schema";
import { en } from "../lib/i18n/catalog/en";
import { es } from "../lib/i18n/catalog/es";
import { circleCategoryLabel } from "../lib/i18n/labels";
import { circleCategoryFilterSql } from "../server/social-circles-core";
import { circleCategoryInput } from "../server/social-router-inputs";
import {
  CIRCLE_CATEGORIES,
  DEFAULT_CIRCLE_CATEGORY,
  LEGACY_CIRCLE_CATEGORIES,
  circleCategoryStoredValues,
  isCircleCategory,
  normalizeCircleCategory,
} from "../shared/circle-categories";
import { INTERESTS } from "../shared/onboarding";

const root = path.resolve(import.meta.dirname, "..");
const read = (file: string) => readFileSync(path.join(root, file), "utf8");
const migration = read("operations/migrations/0064_circles_category_list.sql");

describe("shared circle category list", () => {
  it("has 12 distinct categories and a default from the list", () => {
    expect(CIRCLE_CATEGORIES).toHaveLength(12);
    expect(new Set(CIRCLE_CATEGORIES).size).toBe(12);
    expect(isCircleCategory(DEFAULT_CIRCLE_CATEGORY)).toBe(true);
  });

  it("matches the onboarding interests one for one", () => {
    expect(INTERESTS.map((interest) => interest.category)).toEqual([
      ...CIRCLE_CATEGORIES,
    ]);
  });

  it("has a translated label for every category in every catalog", () => {
    const keys = CIRCLE_CATEGORIES.map((category) => category.toLowerCase());
    expect(Object.keys(en.categories).sort()).toEqual(["all", ...keys].sort());
    expect(Object.keys(es.categories).sort()).toEqual(["all", ...keys].sort());
    for (const category of CIRCLE_CATEGORIES) {
      expect(circleCategoryLabel(category)).toBe(
        en.categories[category.toLowerCase() as keyof typeof en.categories],
      );
    }
  });

  it("maps legacy values only onto categories from the list", () => {
    expect(LEGACY_CIRCLE_CATEGORIES).toEqual({
      running: "Fitness",
      mountains: "Outdoors",
      coffee: "Food",
      photo: "Photography",
    });
    for (const category of Object.values(LEGACY_CIRCLE_CATEGORIES)) {
      expect(isCircleCategory(category)).toBe(true);
    }
  });

  it("normalises case, surrounding space and legacy values, and rejects the rest", () => {
    expect(normalizeCircleCategory("outdoors")).toBe("Outdoors");
    expect(normalizeCircleCategory("  TECHNOLOGY ")).toBe("Technology");
    expect(normalizeCircleCategory("design")).toBe("Design");
    expect(normalizeCircleCategory("running")).toBe("Fitness");
    expect(normalizeCircleCategory("Knitting")).toBeNull();
    expect(normalizeCircleCategory("")).toBeNull();
    expect(isCircleCategory("outdoors")).toBe(false);
  });

  it("lists the stored spellings a filter should match", () => {
    expect(circleCategoryStoredValues("Outdoors")).toEqual([
      "Outdoors",
      "outdoors",
      "mountains",
    ]);
    expect(circleCategoryStoredValues("Travel")).toEqual(["Travel", "travel"]);
  });
});

describe("server category validation and filtering", () => {
  it("stores the category from the list for create and edit", () => {
    expect(circleCategoryInput.parse(" outdoors ")).toBe("Outdoors");
    expect(circleCategoryInput.parse("coffee")).toBe("Food");
    expect(circleCategoryInput.parse("Art")).toBe("Art");
  });

  it("rejects values that are not categories", () => {
    for (const value of ["Knitting", "", "   ", "x".repeat(81), "Outdoors%"]) {
      expect(circleCategoryInput.safeParse(value).success, value).toBe(false);
    }
  });

  it("filters by exact stored values, never by a LIKE pattern", () => {
    const dialect = new PgDialect();
    const known = dialect.sqlToQuery(circleCategoryFilterSql("outdoors"));
    expect(known.sql).toMatch(/"category" in \(\$1, \$2, \$3\)/);
    expect(known.params).toEqual(["Outdoors", "outdoors", "mountains"]);

    const unknown = dialect.sqlToQuery(circleCategoryFilterSql(" %out_ "));
    expect(unknown.sql).toMatch(/"category" = \$1/);
    expect(unknown.sql).not.toMatch(/ilike/i);
    expect(unknown.params).toEqual(["%out_"]);
  });
});

describe("Discover and Create use the shared list", () => {
  it("has no hard-coded category list left in either screen", () => {
    for (const file of [
      "app/(tabs)/circles.tsx",
      "components/create/create-circle-settings.tsx",
    ]) {
      const source = read(file);
      expect(source, file).toMatch(/CIRCLE_CATEGORIES/);
      expect(source, file).not.toMatch(/"Photography",\s*"Fitness"/);
    }
  });
});

describe("migration 0064", () => {
  it("is marked applied and owner-gated", () => {
    expect(migration.split("\n")[0]).toMatch(/^-- APPLIED live on 3 Dec 2026/);
    expect(migration).toMatch(
      /SET circles\.dbpolicy_approval = 'DBPOLICY_OWNER_APPROVED_V1'/,
    );
    expect(migration).toMatch(/session_user <> 'postgres'/);
  });

  it("checks for exactly the shared list, in order", () => {
    const check = migration.match(
      /ADD CONSTRAINT circles_category_check CHECK \(\s*category IN \(([^)]*)\)/,
    );
    expect(check).not.toBeNull();
    const values = [...check![1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
    expect(values).toEqual([...CIRCLE_CATEGORIES]);
  });

  it("maps every lower-case category and legacy value, and nothing else", () => {
    const block = migration.match(
      /INSERT INTO circle_category_map \(stored_value, category\) VALUES([\s\S]*?);/,
    );
    expect(block).not.toBeNull();
    const rows = Object.fromEntries(
      [...block![1].matchAll(/\('([^']+)', '([^']+)'\)/g)].map((m) => [
        m[1],
        m[2],
      ]),
    );
    expect(rows).toEqual({
      ...Object.fromEntries(
        CIRCLE_CATEGORIES.map((category) => [category.toLowerCase(), category]),
      ),
      ...LEGACY_CIRCLE_CATEGORIES,
    });
  });

  it("is mirrored by the Drizzle schema check", () => {
    const config = getTableConfig(circles);
    const check = config.checks.find(
      (entry) => entry.name === "circles_category_check",
    );
    expect(check).toBeDefined();
    const text = new PgDialect().sqlToQuery(check!.value).sql;
    for (const category of CIRCLE_CATEGORIES)
      expect(text).toContain(`'${category}'`);
  });
});

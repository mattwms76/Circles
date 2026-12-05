import { describe, expect, it } from "vitest";
import { en } from "../lib/i18n/catalog/en";
import { es } from "../lib/i18n/catalog/es";
import { catalogCoverageProblems } from "../lib/i18n/coverage";
import {
  CRITICAL_NAMESPACES,
  LOCALES,
  isCompleteDefinition,
  matchLocaleDefinitions,
} from "../lib/i18n/locales";
import { setLocale, t } from "../lib/i18n";

describe("complete locale admission", () => {
  it("covers every critical and feature message with exact variables and plural forms", () => {
    for (const definition of Object.values(LOCALES)) {
      expect(
        catalogCoverageProblems(en, definition.catalog, CRITICAL_NAMESPACES),
      ).toEqual([]);
      expect(catalogCoverageProblems(en, definition.catalog)).toEqual([]);
      expect(isCompleteDefinition(definition)).toBe(true);
    }
    expect(Object.keys(es).sort()).toEqual(Object.keys(en).sort());
  });
  it("does not count untranslated English as complete except reviewed brands and format-only templates", () => {
    const intentional = new Set([
      "account.graduationBannerLabel",
      "auth.actionWithCooldown",
      "categories.fitness",
      "create.sMib",
      "profile.languageBeta",
      "recording.s",
      "recording.s2",
      "shell.n2026Circles",
      "shell.circles2",
      "stories.railAuthorLabel",
    ]);
    const identical: string[] = [];
    for (const [namespace, messages] of Object.entries(en)) {
      for (const [key, message] of Object.entries(messages)) {
        const translated = (
          es as unknown as Record<string, Record<string, unknown>>
        )[namespace]?.[key];
        if (JSON.stringify(message) === JSON.stringify(translated))
          identical.push(`${namespace}.${key}`);
      }
    }
    expect(identical.filter((key) => !intentional.has(key))).toEqual([]);
    expect([...intentional].filter((key) => !identical.includes(key))).toEqual(
      [],
    );
  });
  it("refuses stale complete metadata and beta auto-selection while leaving manual availability", () => {
    const partial = { ...LOCALES.es, catalog: { ...es, auth: {} } };
    expect(isCompleteDefinition(partial)).toBe(false);
    expect(
      matchLocaleDefinitions(["es-MX", "en-GB"], {
        en: LOCALES.en,
        es: partial,
      }),
    ).toBe("en");
    expect(
      matchLocaleDefinitions(["es"], {
        en: LOCALES.en,
        es: { ...LOCALES.es, status: "beta" },
      }),
    ).toBe("en");
    expect(isCompleteDefinition({ ...LOCALES.es, semanticReview: null })).toBe(
      false,
    );
  });
  it("detects dropped, renamed, blank and per-form interpolation changes rather than key counts", () => {
    const sample = {
      auth: { message: "Hello {name}" },
      counts: { member: { one: "{count} member", other: "{count} members" } },
    };
    expect(
      catalogCoverageProblems(sample, { auth: { message: "Hola" } }),
    ).toContain("auth.message: variables");
    expect(
      catalogCoverageProblems(sample, { auth: { message: " " } }),
    ).toContain("auth.message: unfinished");
    expect(
      catalogCoverageProblems(sample, {
        counts: { member: { one: "miembro", other: "{count} miembros" } },
      }),
    ).toContain("counts.member.one: variables or unfinished");
    expect(
      catalogCoverageProblems(sample, { counts: { member: "miembros" } }),
    ).toContain("counts.member: shape");
  });
  it("renders Spanish security, retention and plural copy without unresolved placeholders", () => {
    setLocale("es");
    expect(t("auth.forYourPrivacyThisMessageDoesnt")).toContain("no confirma");
    expect(t("ageGate.circlesHasATeenSpaceFor")).toContain("Nunca se mezclan");
    expect(t("moderation.removedHoldDaysLeft", { count: 0 })).toContain(
      "0 días",
    );
    expect(t("moderation.removedHoldDaysLeft", { count: 1 })).toContain(
      "1 día más",
    );
    expect(t("moderation.removedHoldDaysLeft", { count: 2 })).toContain(
      "2 días",
    );
    expect(
      t("account.graduationUpcoming", { birthday: "fecha" }),
    ).not.toContain("{birthday}");
    setLocale("en");
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  PSEUDO_LOCALE,
  SOURCE_LOCALE,
  formatNumber,
  getFormattingLocale,
  getLocale,
  hasMessage,
  setLocale,
  subscribeLocale,
  t,
} from "../lib/i18n";
import {
  circleCategoryLabel,
  liveStatusLabel,
  localizeKnownMessage,
  tabLabel,
} from "../lib/i18n/labels";
import { matchLocale } from "../lib/i18n/locales";
import { countLabel, countNoun } from "../lib/count-copy";

// The pseudo-locale is offered in development builds or with EXPO_PUBLIC_I18N_PSEUDO=1.
beforeEach(() => vi.stubEnv("EXPO_PUBLIC_I18N_PSEUDO", "1"));
afterEach(() => {
  setLocale(SOURCE_LOCALE);
  vi.unstubAllEnvs();
});

describe("t()", () => {
  it("returns English copy and interpolates variables", () => {
    expect(getLocale()).toBe(SOURCE_LOCALE);
    expect(t("feed.photoSharedBy", { name: "Ada" })).toBe(
      "Photo shared by Ada",
    );
  });

  it("selects plural forms with the locale's plural rules", () => {
    expect(t("counts.member", { count: 0 })).toBe("0 members");
    expect(t("counts.member", { count: 1 })).toBe("1 member");
    expect(t("counts.member", { count: 2 })).toBe("2 members");
  });

  it("falls back to the key for an unknown message rather than throwing", () => {
    expect(t("missing.key" as "feed.mediaLoading", { label: "x" })).toBe(
      "missing.key",
    );
    expect(hasMessage("counts.member")).toBe(true);
    expect(hasMessage("counts.nothing")).toBe(false);
  });
});

describe("locale selection", () => {
  it("does not offer the pseudo-locale in production builds", () => {
    vi.stubEnv("EXPO_PUBLIC_I18N_PSEUDO", "");
    setLocale(PSEUDO_LOCALE);
    expect(getLocale()).toBe(SOURCE_LOCALE);
  });

  it("never auto-selects a beta locale from the device language", () => {
    expect(matchLocale(["en-GB"])).toBe("en");
    expect(matchLocale(["es-MX", "en-US"])).toBe("en");
    expect(matchLocale(["es"])).toBe("en");
    expect(matchLocale(["fr-FR", "de"])).toBe("en");
    expect(matchLocale([])).toBe("en");
  });

  it("switches to Spanish (es) and falls back to English for untranslated keys", () => {
    setLocale("es");
    expect(getLocale()).toBe("es");
    expect(t("feed.photoSharedBy", { name: "Ada" })).toBe(
      "Foto compartida por Ada",
    );
    expect(t("counts.member", { count: 1 })).toBe("1 miembro");
    expect(t("counts.member", { count: 3 })).toBe("3 miembros");
  });

  it("switches to the pseudo-locale in development and notifies subscribers", () => {
    let notified = 0;
    const unsubscribe = subscribeLocale(() => {
      notified += 1;
    });
    setLocale(PSEUDO_LOCALE);
    unsubscribe();
    expect(getLocale()).toBe(PSEUDO_LOCALE);
    expect(notified).toBe(1);
    expect(getFormattingLocale()).toBe(SOURCE_LOCALE);
    const pseudo = t("feed.photoSharedBy", { name: "Ada" });
    expect(pseudo).not.toContain("Photo shared by");
    expect(pseudo).toContain("Ada");
  });
});

describe("formatting and display labels", () => {
  it("formats numbers for the active locale", () => {
    expect(formatNumber(12000)).toBe("12,000");
  });

  it("keeps English count copy unchanged", () => {
    expect(countLabel(1, "member")).toBe("1 member");
    expect(countLabel(3, "circle")).toBe("3 circles");
    expect(countNoun(2, "follower")).toBe("followers");
    expect(countNoun(2, "person", "people")).toBe("people");
  });

  it("translates stored values only for display", () => {
    expect(circleCategoryLabel("Outdoors")).toBe("Outdoors");
    expect(circleCategoryLabel("Unlisted category")).toBe("Unlisted category");
    expect(tabLabel("Posts")).toBe("Posts");
    expect(liveStatusLabel("Preparing camera…")).toBe("Preparing camera…");
    expect(localizeKnownMessage("Keep your photo or video under 20 MB.")).toBe(
      "Keep your photo or video under 20 MB.",
    );
    setLocale(PSEUDO_LOCALE);
    expect(liveStatusLabel("Preparing camera…")).not.toBe("Preparing camera…");
    expect(
      localizeKnownMessage("Keep your photo or video under 20 MB."),
    ).not.toBe("Keep your photo or video under 20 MB.");
    expect(localizeKnownMessage("Server said no")).toBe("Server said no");
  });
});

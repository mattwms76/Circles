import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
const fixture = vi.hoisted(() => ({ locale: "en" }));
vi.mock("../lib/i18n", () => ({
  getLocale: () => fixture.locale,
  t: (key: string) => key,
}));
const { featureText, PROFILE_FEATURE_COPY_KEYS } =
  await import("../lib/profile-feature-copy");
const { circleCategoryLabel } = await import("../lib/circle-category-label");
beforeEach(() => {
  fixture.locale = "en";
});
describe("exclusive new feature copy coverage", () => {
  it("keeps English behavior stable and every new key has Spanish copy", () => {
    for (const key of PROFILE_FEATURE_COPY_KEYS)
      expect(featureText(key)).toBe(key);
    fixture.locale = "es";
    for (const key of PROFILE_FEATURE_COPY_KEYS)
      expect(featureText(key)).not.toBe(key);
  });
  it("covers every statically invoked feature key in its owner surfaces", () => {
    const keys = new Set(PROFILE_FEATURE_COPY_KEYS);
    for (const path of [
      "components/profile/profile-edit-modal.tsx",
      "components/circle-screen/circle-owner-settings.tsx",
      "components/circle-screen/circle-invites-manager.tsx",
      "app/invite/[token].tsx",
      "components/google-auth-control.tsx",
      "components/google-security-controls.tsx",
      "components/circles-provider/circles-login-modal.tsx",
      "components/account-data-controls.tsx",
      "app/account/erasure.tsx",
      "components/age-verification-progress.tsx",
    ]) {
      const source = readFileSync(path, "utf8");
      for (const match of source.matchAll(/pf\(\s*"([^"\n]+)"/g))
        expect(keys.has(match[1]), `${path}: ${match[1]}`).toBe(true);
    }
  });
  it("localizes the newly reachable categories without changing canonical values", () => {
    expect(circleCategoryLabel("Travel")).toBe("Travel");
    fixture.locale = "es";
    expect(
      ["Travel", "Books", "Gaming", "Technology", "Art"].map(
        circleCategoryLabel,
      ),
    ).toEqual(["Viajes", "Libros", "Videojuegos", "Tecnología", "Arte"]);
  });
  it("templates keep resource names and receipt identifiers literal", () => {
    fixture.locale = "es";
    expect(
      featureText("Type {name} to confirm circle deletion", {
        name: "Warm circle",
      }),
    ).toContain("Warm circle");
    expect(featureText("Revoke invitation #{id}", { id: 11 })).toContain("11");
  });
});

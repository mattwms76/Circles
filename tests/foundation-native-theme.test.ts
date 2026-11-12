import { describe, expect, it, vi } from "vitest";
import { CIRCLES_PALETTES } from "../lib/circles-palette";
const appearance = vi.hoisted(() => ({ scheme: "dark" as "dark" | "light" }));
vi.mock("react-native", () => ({
  Platform: { OS: "ios" },
  Appearance: { getColorScheme: () => appearance.scheme },
}));
const theme = await import("../lib/circles-theme");
describe("native theme keeps the original light scheme (mocked Appearance, not device rendering)", () => {
  it("uses the light palette even when the system prefers dark", () => {
    expect(theme.NATIVE_COLOR_SCHEME).toBe("light");
    expect(theme.C).toEqual(CIRCLES_PALETTES.light);
    expect(theme.C.bg).toBe("#F9F8F5");
    expect(theme.getAppliedColorScheme()).toBe("light");
    expect(theme.useAppliedColorScheme()).toBe("light");
  });
  it("ignores scheme change requests and system changes", () => {
    appearance.scheme = "light";
    theme.setAppliedColorScheme("dark");
    expect(theme.getAppliedColorScheme()).toBe("light");
    expect(theme.C).toEqual(CIRCLES_PALETTES.light);
    expect(theme.useResolvedColor("ink")).toBe("#242825");
  });
});

import { describe, expect, it, vi } from "vitest";
import { CIRCLES_PALETTES } from "../lib/circles-palette";
import {
  buttonVisualTokens,
  contrastRatio,
  inkOnBackground,
} from "../lib/ui-accessibility";
import { TYPE, SPACE, textMetrics } from "../lib/ui-scales";
import { readLocalizedSource } from "./helpers/localized-source";
vi.mock("react-native", () => ({
  Platform: { OS: "web" },
  Appearance: { getColorScheme: () => "dark" },
}));
const { C, getAppliedColorScheme, resolveColor, resolveColorValue } =
  await import("../lib/circles-theme");
const ORIGINAL_PALETTE = {
  bg: "#F9F8F5",
  paper: "#FFFFFF",
  surface: "#FFFFFF",
  ink: "#242825",
  secondary: "#4D5948",
  muted: "#4D5948",
  border: "#E8E9E2",
  controlBorder: "#E8E9E2",
  coral: "#ED604A",
  action: "#A53728",
  actionPressed: "#7D2B21",
  actionDisabled: "#7D2B21",
  actionText: "#FFFFFF",
  soft: "#FFF0EB",
  sage: "#E9EEE5",
  green: "#718569",
  onInk: "#FFFFFF",
  warning: "#B89952",
};
const surfaces = ["bg", "paper", "soft", "sage"] as const;
describe("original Circles colour scheme", () => {
  const palette = CIRCLES_PALETTES.light;
  it("restores the exact original palette and keeps the app light-only", () => {
    expect(palette).toEqual(ORIGINAL_PALETTE);
    expect(CIRCLES_PALETTES.dark).toEqual(ORIGINAL_PALETTE);
    expect(getAppliedColorScheme()).toBe("light");
  });
  for (const text of ["ink", "secondary", "muted", "action"] as const) {
    for (const surface of surfaces) {
      it(`${text} on ${surface} >= 4.5:1`, () =>
        expect(
          contrastRatio(palette[text], palette[surface]),
        ).toBeGreaterThanOrEqual(4.5));
    }
  }
  for (const fill of ["action", "actionPressed", "actionDisabled"] as const) {
    it(`actionText on ${fill} >= 4.5:1`, () =>
      expect(
        contrastRatio(palette.actionText, palette[fill]),
      ).toBeGreaterThanOrEqual(4.5));
  }
  it("onInk on ink >= 4.5:1", () =>
    expect(contrastRatio(palette.onInk, palette.ink)).toBeGreaterThanOrEqual(
      4.5,
    ));
  it("picks readable ink for cover-less circle fills", () => {
    expect(inkOnBackground(palette.soft, palette)).toBe(palette.ink);
    expect(inkOnBackground(palette.sage, palette)).toBe(palette.ink);
    expect(inkOnBackground("#3E6B4F", palette)).toBe(palette.onInk);
  });
  it("uses the original button fills for resting, pressed, disabled and loading states", () => {
    const primary = (state: {
      disabled?: boolean;
      loading?: boolean;
      pressed?: boolean;
    }) =>
      buttonVisualTokens({
        secondary: false,
        disabled: state.disabled ?? false,
        loading: state.loading ?? false,
        pressed: state.pressed ?? false,
      });
    expect(primary({}).backgroundColor).toBe("#A53728");
    expect(primary({ pressed: true }).backgroundColor).toBe("#7D2B21");
    expect(primary({ disabled: true }).backgroundColor).toBe("#7D2B21");
    expect(primary({ loading: true }).backgroundColor).toBe("#7D2B21");
    expect(primary({}).foregroundColor).toBe("#FFFFFF");
    expect(primary({}).borderWidth).toBe(0);
    for (const inactive of [
      { disabled: true },
      { loading: true },
      { pressed: true },
    ]) {
      expect(
        buttonVisualTokens({
          secondary: true,
          disabled: false,
          loading: false,
          pressed: false,
          ...inactive,
        }),
      ).toEqual({
        backgroundColor: "#E9EEE5",
        foregroundColor: "#4D5948",
        borderColor: "#E8E9E2",
        borderWidth: 1,
      });
    }
    expect(
      buttonVisualTokens({
        secondary: true,
        disabled: false,
        loading: false,
        pressed: false,
      }).backgroundColor,
    ).toBe("#FFFFFF");
  });
});
describe("foundation token, SSR and scale APIs", () => {
  it("uses the original palette as plain hex on web, ignoring a dark system preference", () => {
    expect(C).toEqual(CIRCLES_PALETTES.light);
    for (const token of Object.keys(C) as (keyof typeof C)[]) {
      expect(C[token]).toMatch(/^#[0-9A-F]{6}$/);
      expect(resolveColor(token, "dark")).toBe(CIRCLES_PALETTES.light[token]);
      expect(resolveColorValue(token, "light")).toBe(C[token]);
    }
    expect(resolveColorValue("#123456", "dark")).toBe("#123456");
  });
  it("restores the original light-only global CSS and app appearance", () => {
    const css = readLocalizedSource("global.css", "utf8");
    expect(css).not.toContain("prefers-color-scheme");
    expect(css).not.toContain("--circles-");
    expect(css).not.toContain("data-theme");
    expect(css).not.toContain("@tailwind");
    expect(css).toContain("scrollbar-width: none;");
    expect(readLocalizedSource("app/_layout.tsx", "utf8")).toContain(
      'import "@/global.css"',
    );
    expect(readLocalizedSource("app/_layout.tsx", "utf8")).toContain(
      '<StatusBar style="dark" />',
    );
    expect(readLocalizedSource("app.config.ts", "utf8")).toContain(
      'userInterfaceStyle: "light"',
    );
  });
  it.each([
    [12, 18],
    [13, 20],
    [14, 21],
    [16, 24],
    [18, 25],
    [20, 28],
    [24, 33],
  ])("derives %ipx text leading as %ipx", (fontSize, lineHeight) => {
    expect(textMetrics(fontSize)).toEqual({ fontSize, lineHeight });
  });
  it("keeps the accessible size and explicit leading floors and role scale", () => {
    expect(textMetrics(7, 10)).toEqual({ fontSize: 12, lineHeight: 17 });
    expect(textMetrics(24, 20).lineHeight).toBe(33);
    for (const role of Object.values(TYPE))
      expect(role.lineHeight).toBeGreaterThanOrEqual(
        Math.ceil(role.fontSize * 1.35),
      );
    expect(SPACE[6]).toBe(6);
  });
  it("preserves wrapped centered Button titles and compact Wordmark contract", () => {
    const source = readLocalizedSource("components/circles-ui.tsx", "utf8");
    expect(source).toContain('textAlign: "center"');
    expect(source).toContain("compact ? 28 : 35");
    expect(source).toContain("compact ? 24 : 32");
    expect(source).toContain("compact ? 33 : 40");
    expect(source).toContain("compact ? 26 : 34");
    expect(source).toContain("lineHeight: compact ? 36 : 46");
    expect(source).toContain("borderColor: C.controlBorder");
  });
  it("replaces microtype with a small ring/dot or a legible badge while preserving lifecycle", () => {
    const source = readLocalizedSource(
      "components/live-avatar-ring.tsx",
      "utf8",
    );
    expect(source).toContain("avatarSize < 40");
    expect(source).toContain("avatarSize >= 40");
    expect(source).toContain("...TYPE.badge");
    expect(source).toContain("minHeight: 20");
    expect(TYPE.badge.fontSize).toBeGreaterThanOrEqual(12);
    expect(source).toContain('pointerEvents="none"');
    expect(source).toContain("animation.stop()");
    expect(readLocalizedSource("components/user-avatar.tsx", "utf8")).toContain(
      ", Live now",
    );
  });
});

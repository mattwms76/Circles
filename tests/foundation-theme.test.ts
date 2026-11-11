import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { CIRCLES_PALETTES, THEME_TOKEN_MAP } from "../lib/circles-palette";
import { buttonVisualTokens, contrastRatio } from "../lib/ui-accessibility";
import { TYPE, SPACE, textMetrics } from "../lib/ui-scales";
vi.mock("react-native", () => ({
  Platform: { OS: "web" },
  Appearance: { getColorScheme: () => "dark" },
}));
const { C, circlesCssVariable, resolveColor, resolveColorValue } =
  await import("../lib/circles-theme");
const surfaces = ["bg", "paper", "soft", "sage"] as const;
for (const scheme of ["light", "dark"] as const) {
  const palette = CIRCLES_PALETTES[scheme];
  describe(`${scheme} measured semantic contrast`, () => {
    for (const text of [
      "ink",
      "secondary",
      "muted",
      "action",
      "warning",
    ] as const) {
      for (const surface of surfaces) {
        it(`${text} on ${surface} >= 4.5:1`, () =>
          expect(
            contrastRatio(palette[text], palette[surface]),
          ).toBeGreaterThanOrEqual(4.5));
      }
    }
    for (const surface of surfaces) {
      it(`controlBorder against ${surface} >= 3:1`, () =>
        expect(
          contrastRatio(palette.controlBorder, palette[surface]),
        ).toBeGreaterThanOrEqual(3));
    }
    for (const fill of ["action", "actionPressed"] as const) {
      it(`actionText on ${fill} >= 4.5:1`, () =>
        expect(
          contrastRatio(palette.actionText, palette[fill]),
        ).toBeGreaterThanOrEqual(4.5));
    }
    it("onInk on ink >= 4.5:1", () =>
      expect(contrastRatio(palette.onInk, palette.ink)).toBeGreaterThanOrEqual(
        4.5,
      ));
    for (const secondary of [true, false]) {
      it(`neutral disabled, strong loading and busy wins disabled (secondary=${secondary})`, () => {
        const disabled = buttonVisualTokens(
          { secondary, disabled: true, loading: false, pressed: true },
          palette,
        );
        expect(disabled).toEqual({
          backgroundColor: palette.actionDisabled,
          foregroundColor: palette.secondary,
          borderColor: palette.controlBorder,
          borderWidth: 1,
        });
        expect(
          contrastRatio(disabled.foregroundColor, disabled.backgroundColor),
        ).toBeGreaterThanOrEqual(4.5);
        const loading = buttonVisualTokens(
          { secondary, disabled: true, loading: true, pressed: true },
          palette,
        );
        expect(loading.backgroundColor).toBe(
          secondary ? palette.paper : palette.action,
        );
        expect(
          contrastRatio(loading.foregroundColor, loading.backgroundColor),
        ).toBeGreaterThanOrEqual(4.5);
      });
    }
  });
}
describe("foundation token, SSR and scale APIs", () => {
  it("exposes every web colour as a stable CSS variable, not preference-dependent hex", () => {
    for (const token of Object.keys(C) as (keyof typeof C)[]) {
      expect(C[token]).toBe(`var(${circlesCssVariable(token)})`);
      for (const scheme of ["light", "dark"] as const) {
        expect(resolveColor(token, scheme)).toBe(
          CIRCLES_PALETTES[scheme][token],
        );
        expect(resolveColorValue(C[token], scheme)).toBe(
          CIRCLES_PALETTES[scheme][token],
        );
      }
    }
    expect(resolveColorValue("#123456", "dark")).toBe("#123456");
  });
  it("keeps the global CSS SSR snapshot in parity with the sole palette definition", () => {
    const css = readFileSync("global.css", "utf8");
    const blocks = [
      ...css.matchAll(
        /(:root(?:\[data-theme="(?:dark|light)"\])?)\s*\{([^}]+)\}/g,
      ),
    ];
    expect(blocks).toHaveLength(4);
    for (const [index, block] of blocks.entries()) {
      const scheme = index === 1 || index === 2 ? "dark" : "light";
      for (const [token, value] of Object.entries(CIRCLES_PALETTES[scheme])) {
        expect(block[2].toLowerCase()).toContain(
          `${circlesCssVariable(token as keyof typeof C)}: ${value};`.toLowerCase(),
        );
      }
      for (const [name, token] of Object.entries(THEME_TOKEN_MAP))
        expect(block[2]).toContain(
          `--color-${name}: var(${circlesCssVariable(token)});`,
        );
    }
    expect(css).toContain("@media (prefers-color-scheme: dark)");
    expect(css).toContain("background-color: var(--circles-bg)");
    expect(readFileSync("app/_layout.tsx", "utf8")).toContain(
      'import "@/global.css"',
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
    const source = readFileSync("components/circles-ui.tsx", "utf8");
    expect(source).toContain('textAlign: "center"');
    expect(source).toContain("compact ? 28 : 35");
    expect(source).toContain("compact ? 24 : 32");
    expect(source).toContain("compact ? 33 : 40");
    expect(source).toContain("compact ? 26 : 34");
    expect(source).toContain("lineHeight: compact ? 36 : 46");
    expect(source).toContain("borderColor: C.controlBorder");
  });
  it("replaces microtype with a small ring/dot or a legible badge while preserving lifecycle", () => {
    const source = readFileSync("components/live-avatar-ring.tsx", "utf8");
    expect(source).toContain("avatarSize < 40");
    expect(source).toContain("avatarSize >= 40");
    expect(source).toContain("...TYPE.badge");
    expect(source).toContain("minHeight: 20");
    expect(TYPE.badge.fontSize).toBeGreaterThanOrEqual(12);
    expect(source).toContain('pointerEvents="none"');
    expect(source).toContain("animation.stop()");
    expect(readFileSync("components/user-avatar.tsx", "utf8")).toContain(
      ", Live now",
    );
  });
});

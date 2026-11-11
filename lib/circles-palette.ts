/** Typed adapter for the JS source; the legacy theme.config.d.ts remains untouched. */
export type CirclesScheme = "light" | "dark";
export type CirclesColorToken =
  | "bg"
  | "paper"
  | "surface"
  | "ink"
  | "secondary"
  | "muted"
  | "border"
  | "controlBorder"
  | "coral"
  | "action"
  | "actionPressed"
  | "actionDisabled"
  | "actionText"
  | "soft"
  | "sage"
  | "green"
  | "onInk"
  | "warning";
export type CirclesPalette = Record<CirclesColorToken, string>;
export type LegacyThemeToken =
  | "primary"
  | "background"
  | "surface"
  | "foreground"
  | "muted"
  | "border"
  | "controlBorder"
  | "success"
  | "warning"
  | "error";
const config = require("../theme.config") as {
  CIRCLES_PALETTES: Record<CirclesScheme, CirclesPalette>;
  THEME_TOKEN_MAP: Record<LegacyThemeToken, CirclesColorToken>;
  themeColors: Record<LegacyThemeToken, Record<CirclesScheme, string>>;
};
export const CIRCLES_PALETTES = config.CIRCLES_PALETTES;
export const THEME_TOKEN_MAP = config.THEME_TOKEN_MAP;
export const themeColors = config.themeColors;

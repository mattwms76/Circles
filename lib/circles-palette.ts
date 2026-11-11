/** Typed adapter for the CommonJS theme source shared with Tailwind and Metro. */
import {
  CIRCLES_PALETTES as SOURCE_PALETTES,
  THEME_TOKEN_MAP as SOURCE_TOKEN_MAP,
  themeColors as SOURCE_THEME_COLORS,
} from "../theme.config";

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
export const CIRCLES_PALETTES = SOURCE_PALETTES as Record<
  CirclesScheme,
  CirclesPalette
>;
export const THEME_TOKEN_MAP = SOURCE_TOKEN_MAP as Record<
  LegacyThemeToken,
  CirclesColorToken
>;
export const themeColors = SOURCE_THEME_COLORS as unknown as Record<
  LegacyThemeToken,
  Record<CirclesScheme, string>
>;

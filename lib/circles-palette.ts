/** Typed adapter for the CommonJS theme source shared with Tailwind and Metro. */
import { CIRCLES_PALETTES as SOURCE_PALETTES } from "../theme.config";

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

/** The original light palette; `dark` mirrors it because Circles is light-only. */
export const CIRCLES_PALETTES = SOURCE_PALETTES as Record<
  CirclesScheme,
  CirclesPalette
>;

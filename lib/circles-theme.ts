import {
  CIRCLES_PALETTES,
  type CirclesScheme,
  type CirclesColorToken,
  type CirclesPalette,
} from "./circles-palette";

export { CIRCLES_PALETTES };
export type { CirclesScheme, CirclesColorToken, CirclesPalette };

/** Circles uses its original light colour scheme on every platform. */
export const NATIVE_COLOR_SCHEME: CirclesScheme = "light";

/** The original palette as plain hex values, identical on web and native. */
export const C: CirclesPalette = CIRCLES_PALETTES.light;

/** Modal/login overlay. Kept outside the 6-digit palette tokens. */
export const SCRIM = "#19201B88";

/** Non-hook access for event handlers; the app is always light. */
export function getAppliedColorScheme(): CirclesScheme {
  return "light";
}

/** Kept for existing callers; the applied scheme never changes. */
export function useAppliedColorScheme(): CirclesScheme {
  return "light";
}

/** No-op: system dark mode does not change the original light scheme. */
export function setAppliedColorScheme(_scheme: CirclesScheme | "system") {}

/** Real hex for SVG, image tint, colour parsers and Animated colour interpolation. */
export function resolveColor(
  token: CirclesColorToken,
  scheme: CirclesScheme = "light",
): string {
  return CIRCLES_PALETTES[scheme][token];
}

export function useResolvedColor(token: CirclesColorToken): string {
  return resolveColor(token);
}

/** Resolve a palette token; any other colour value passes through unchanged. */
export function resolveColorValue(
  value: string,
  scheme: CirclesScheme = "light",
): string {
  if (value in CIRCLES_PALETTES.light)
    return resolveColor(value as CirclesColorToken, scheme);
  return value;
}

export function useResolvedColorValue(value: string): string {
  return resolveColorValue(value);
}

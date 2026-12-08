import { CIRCLES_PALETTES, type CirclesPalette } from "./circles-palette";
/** Original raw values for deterministic checks. App styles use C. */
export const UI_ACCESSIBLE_COLORS = CIRCLES_PALETTES.light;
export type ButtonVisualTokens = {
  backgroundColor: string;
  foregroundColor: string;
  borderColor?: string;
  borderWidth: number;
};
/**
 * Shared Button colors deliberately avoid group opacity: alpha compositing a loading
 * action against paper would weaken its white spinner/text contrast.
 */
export function buttonVisualTokens(
  input: {
    secondary: boolean;
    disabled: boolean;
    loading: boolean;
    pressed: boolean;
  },
  palette: CirclesPalette = CIRCLES_PALETTES.light,
): ButtonVisualTokens {
  const inactive = input.disabled || input.loading;
  if (input.secondary) {
    return {
      backgroundColor: inactive
        ? palette.sage
        : input.pressed
          ? palette.sage
          : palette.paper,
      foregroundColor: palette.secondary,
      borderColor: palette.border,
      borderWidth: 1,
    };
  }
  return {
    backgroundColor: inactive
      ? palette.actionDisabled
      : input.pressed
        ? palette.actionPressed
        : palette.action,
    foregroundColor: palette.actionText,
    borderWidth: 0,
  };
}
function channelToLinear(channel: number): number {
  const value = channel / 255;
  return value <= 0.04045
    ? value / 12.92
    : Math.pow((value + 0.055) / 1.055, 2.4);
}

function normalizeHex(hex: string): string | null {
  const trimmed = hex.trim();
  const short = /^#([0-9a-f]{3})$/i.exec(trimmed);
  if (short) {
    const [r, g, b] = short[1].split("");
    return `#${r}${r}${g}${g}${b}${b}`.toUpperCase();
  }
  const full = /^#([0-9a-f]{6})$/i.exec(trimmed);
  return full ? `#${full[1]}`.toUpperCase() : null;
}

function relativeLuminance(hex: string): number {
  const normalized = normalizeHex(hex);
  if (!normalized)
    throw new Error(
      `Expected a three- or six-digit hex color, received ${hex}`,
    );
  const value = normalized.slice(1);
  const red = Number.parseInt(value.slice(0, 2), 16);
  const green = Number.parseInt(value.slice(2, 4), 16);
  const blue = Number.parseInt(value.slice(4, 6), 16);
  return (
    0.2126 * channelToLinear(red) +
    0.7152 * channelToLinear(green) +
    0.0722 * channelToLinear(blue)
  );
}

/** WCAG relative-luminance ratio for deterministic source-level color checks. */
export function contrastRatio(first: string, second: string): number {
  const firstLuminance = relativeLuminance(first);
  const secondLuminance = relativeLuminance(second);
  const lighter = Math.max(firstLuminance, secondLuminance);
  const darker = Math.min(firstLuminance, secondLuminance);
  return (lighter + 0.05) / (darker + 0.05);
}

/**
 * Readable ink for cover-less circle fills: light backgrounds get dark ink,
 * dark branded fills keep onInk. Falls back to ink when the fill is not hex.
 */
export function inkOnBackground(
  background: string,
  palette: CirclesPalette = CIRCLES_PALETTES.light,
): string {
  const normalized = normalizeHex(background);
  if (!normalized) return palette.ink;
  return contrastRatio(palette.ink, normalized) >=
    contrastRatio(palette.onInk, normalized)
    ? palette.ink
    : palette.onInk;
}

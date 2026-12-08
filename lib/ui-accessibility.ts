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

function relativeLuminance(hex: string): number {
  const match = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!match)
    throw new Error(`Expected a six-digit hex color, received ${hex}`);
  const value = match[1];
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
 * Ink for a large mark on a circle-colour fill. White is used only when it
 * clears the 3:1 large-text floor; light fills (including the soft fallback)
 * get ink instead.
 */
export function foregroundOnFill(
  fill: string,
  palette: CirclesPalette = CIRCLES_PALETTES.light,
): string {
  try {
    return contrastRatio(palette.onInk, fill) >= 3
      ? palette.onInk
      : palette.ink;
  } catch {
    return palette.ink;
  }
}

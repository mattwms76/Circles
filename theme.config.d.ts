export const themeColors: {
  primary: { light: string; dark: string };
  background: { light: string; dark: string };
  surface: { light: string; dark: string };
  foreground: { light: string; dark: string };
  muted: { light: string; dark: string };
  border: { light: string; dark: string };
  success: { light: string; dark: string };
  warning: { light: string; dark: string };
  error: { light: string; dark: string };
};

/** Original light palette (dark mirrors light); typed precisely in lib/circles-palette.ts. */
export const CIRCLES_PALETTES: Record<"light" | "dark", Record<string, string>>;

declare const themeConfig: {
  themeColors: typeof themeColors;
};

export default themeConfig;

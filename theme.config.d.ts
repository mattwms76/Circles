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

/** Scheme palettes and legacy-token mapping; typed precisely in lib/circles-palette.ts. */
export const CIRCLES_PALETTES: Record<"light" | "dark", Record<string, string>>;
export const THEME_TOKEN_MAP: Record<string, string>;

declare const themeConfig: {
  themeColors: typeof themeColors;
};

export default themeConfig;

import {
  Colors,
  WebColors,
  type ColorScheme,
  type ThemeColorPalette,
} from "@/constants/theme";
import { Platform } from "react-native";
import { useColorScheme } from "./use-color-scheme";

/**
 * Returns the applied style palette (CSS variables on web, session hex on native).
 * An explicit override intentionally returns raw colours for isolated previews only.
 * Usage: const colors = useColors(); then colors.text, colors.background, etc.
 */
export function useColors(
  colorSchemeOverride?: ColorScheme,
): ThemeColorPalette {
  const colorSchema = useColorScheme();
  if (!colorSchemeOverride && Platform.OS === "web") return WebColors;
  const scheme = (colorSchemeOverride ?? colorSchema ?? "light") as ColorScheme;
  return Colors[scheme];
}

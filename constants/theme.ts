/**
 * Thin re-exports so consumers don't need to know about internal theme plumbing.
 * Full implementation lives in lib/_core/theme.ts.
 */
export {
  Colors,
  WebColors,
  Fonts,
  SchemeColors,
  ThemeColors,
  type ColorScheme,
  type ThemeColorPalette,
} from "@/lib/_core/theme";
export {
  CIRCLES_PALETTES,
  resolveColor,
  useResolvedColor,
} from "@/lib/circles-theme";
export { TYPE, SPACE } from "@/lib/ui-scales";

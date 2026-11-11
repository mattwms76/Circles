import { createContext, useContext, useEffect, useMemo } from "react";
import { Appearance, Platform, View } from "react-native";
import { colorScheme as nativewindColorScheme, vars } from "nativewind";
import { SchemeColors, type ColorScheme } from "@/constants/theme";
import {
  getAppliedColorScheme,
  NATIVE_COLOR_SCHEME,
  setAppliedColorScheme,
  useAppliedColorScheme,
} from "./circles-theme";

type ThemeContextValue = {
  colorScheme: ColorScheme;
  /** Native requests are ignored until next launch; web supports a live system reset. */
  setColorScheme: (scheme: ColorScheme | "system") => void;
};
const ThemeContext = createContext<ThemeContextValue | null>(null);
export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const colorScheme = useAppliedColorScheme();
  useEffect(() => {
    const applied = getAppliedColorScheme();
    nativewindColorScheme.set(applied);
    if (Platform.OS !== "web") {
      Appearance.setColorScheme(NATIVE_COLOR_SCHEME);
      return;
    }
    const root = document.documentElement;
    if (!root.dataset.themeSource) root.dataset.themeSource = "system";
    root.dataset.theme = applied;
    root.classList.toggle("dark", applied === "dark");
  }, [colorScheme]);
  const themeVariables = useMemo(
    () =>
      Platform.OS === "web"
        ? undefined
        : vars(
            Object.fromEntries(
              Object.entries(SchemeColors[colorScheme]).map(
                ([token, value]) => [`color-${token}`, value],
              ),
            ),
          ),
    [colorScheme],
  );
  const value = useMemo(
    () => ({ colorScheme, setColorScheme: setAppliedColorScheme }),
    [colorScheme],
  );
  return (
    <ThemeContext.Provider value={value}>
      <View style={[{ flex: 1 }, themeVariables]}>{children}</View>
    </ThemeContext.Provider>
  );
}
export function useThemeContext(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx)
    throw new Error("useThemeContext must be used within ThemeProvider");
  return ctx;
}

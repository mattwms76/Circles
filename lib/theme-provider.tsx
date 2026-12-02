import { useEffect, useMemo } from "react";
import { Appearance, Platform, View } from "react-native";
import { colorScheme as nativewindColorScheme, vars } from "nativewind";
import { SchemeColors, type ColorScheme } from "@/constants/theme";

const APPLIED_SCHEME: ColorScheme = "light";

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  useEffect(() => {
    nativewindColorScheme.set(APPLIED_SCHEME);
    if (Platform.OS !== "web") {
      Appearance.setColorScheme?.(APPLIED_SCHEME);
      return;
    }
    if (typeof document === "undefined") return;
    const root = document.documentElement;
    root.dataset.theme = APPLIED_SCHEME;
    root.classList.remove("dark");
    Object.entries(SchemeColors[APPLIED_SCHEME]).forEach(([token, value]) => {
      root.style.setProperty(`--color-${token}`, value);
    });
  }, []);

  const themeVariables = useMemo(
    () =>
      vars(
        Object.fromEntries(
          Object.entries(SchemeColors[APPLIED_SCHEME]).map(([token, value]) => [
            `color-${token}`,
            value,
          ]),
        ),
      ),
    [],
  );

  return <View style={[{ flex: 1 }, themeVariables]}>{children}</View>;
}

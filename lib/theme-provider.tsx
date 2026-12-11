import { useEffect } from "react";
import { Appearance, Platform, View } from "react-native";
import { SchemeColors, type ColorScheme } from "@/constants/theme";

const APPLIED_SCHEME: ColorScheme = "light";

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  useEffect(() => {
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

  return <View style={{ flex: 1 }}>{children}</View>;
}

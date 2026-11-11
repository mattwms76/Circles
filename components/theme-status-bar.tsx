import { StatusBar } from "expo-status-bar";
import { useAppliedColorScheme } from "@/lib/circles-theme";
export function ThemeStatusBar() {
  const scheme = useAppliedColorScheme();
  return <StatusBar style={scheme === "dark" ? "light" : "dark"} />;
}

import { Platform } from "react-native";
import { rewriteLegacyStarterMediaUrl } from "../shared/legacy-starter-media";

/**
 * Turns a stored starter path or historical absolute URL into an image URI.
 * Native builds need an absolute URL. Expo inlines EXPO_PUBLIC_API_BASE_URL.
 */
export function displayUri(value: string): string {
  const next = rewriteLegacyStarterMediaUrl(value);
  if (next.startsWith("/starter/") && Platform.OS !== "web") {
    const base = (process.env.EXPO_PUBLIC_API_BASE_URL ?? "").replace(
      /\/$/,
      "",
    );
    return base ? `${base}${next}` : next;
  }
  return next;
}

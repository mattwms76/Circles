import { useSyncExternalStore } from "react";
import { Appearance, Platform } from "react-native";
import {
  CIRCLES_PALETTES,
  type CirclesScheme,
  type CirclesColorToken,
  type CirclesPalette,
} from "./circles-palette";

export { CIRCLES_PALETTES };
export type { CirclesScheme, CirclesColorToken, CirclesPalette };
/** Native module-level StyleSheets use this palette for the entire session. */
export const NATIVE_COLOR_SCHEME: CirclesScheme =
  Platform.OS !== "web" && Appearance.getColorScheme() === "dark"
    ? "dark"
    : "light";
export function circlesCssVariable(token: CirclesColorToken): string {
  return `--circles-${token.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)}`;
}
/** Web values never depend on the current preference, including during SSR. */
export const C: CirclesPalette =
  Platform.OS === "web"
    ? (Object.fromEntries(
        Object.keys(CIRCLES_PALETTES.light).map((token) => [
          token,
          `var(${circlesCssVariable(token as CirclesColorToken)})`,
        ]),
      ) as CirclesPalette)
    : CIRCLES_PALETTES[NATIVE_COLOR_SCHEME];
const listeners = new Set<() => void>();
let explicitWebScheme: CirclesScheme | undefined;
function notify() {
  listeners.forEach((listener) => listener());
}
/** Non-hook access for event handlers; use the hook in components needing live hex. */
export function getAppliedColorScheme(): CirclesScheme {
  if (Platform.OS !== "web") return NATIVE_COLOR_SCHEME;
  if (typeof document === "undefined") return "light";
  const explicit = document.documentElement.dataset.theme;
  if (
    document.documentElement.dataset.themeSource !== "system" &&
    (explicit === "dark" || explicit === "light")
  )
    return explicit;
  return window.matchMedia("(prefers-color-scheme: dark)").matches
    ? "dark"
    : "light";
}
function subscribe(listener: () => void) {
  if (Platform.OS !== "web" || typeof window === "undefined") return () => {};
  listeners.add(listener);
  const media = window.matchMedia("(prefers-color-scheme: dark)");
  media.addEventListener("change", listener);
  const observer = new MutationObserver(listener);
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["data-theme"],
  });
  return () => {
    listeners.delete(listener);
    media.removeEventListener("change", listener);
    observer.disconnect();
  };
}
/** SSR snapshot is always light; CSS applies dark before hydration without markup drift. */
export function useAppliedColorScheme(): CirclesScheme {
  return useSyncExternalStore(subscribe, getAppliedColorScheme, () =>
    Platform.OS === "web" ? "light" : NATIVE_COLOR_SCHEME,
  );
}
/** Web overrides are live. Native is pinned: changing the system applies next launch. */
export function setAppliedColorScheme(scheme: CirclesScheme | "system") {
  if (Platform.OS !== "web" || typeof document === "undefined") return;
  explicitWebScheme = scheme === "system" ? undefined : scheme;
  document.documentElement.dataset.themeSource = explicitWebScheme
    ? "explicit"
    : "system";
  if (explicitWebScheme)
    document.documentElement.dataset.theme = explicitWebScheme;
  else delete document.documentElement.dataset.theme;
  notify();
}
/** Real hex for SVG, image tint, colour parsers and Animated colour interpolation. */
export function resolveColor(
  token: CirclesColorToken,
  scheme: CirclesScheme,
): string {
  return CIRCLES_PALETTES[scheme][token];
}
export function useResolvedColor(token: CirclesColorToken): string {
  return resolveColor(token, useAppliedColorScheme());
}
/** Resolve a C value or token; intentionally fixed user/library colours pass through. */
export function resolveColorValue(
  value: string,
  scheme: CirclesScheme,
): string {
  if (value in CIRCLES_PALETTES.light)
    return resolveColor(value as CirclesColorToken, scheme);
  const token = (Object.keys(C) as CirclesColorToken[]).find(
    (key) => C[key] === value,
  );
  return token ? resolveColor(token, scheme) : value;
}
export function useResolvedColorValue(value: string): string {
  return resolveColorValue(value, useAppliedColorScheme());
}

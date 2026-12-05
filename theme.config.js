/**
 * The original Circles colour scheme. The app is light-only, as it was before
 * the design remediation: `dark` mirrors `light`, so scheme-aware helpers
 * always resolve the same original values.
 */
const LIGHT = {
  bg: "#F9F8F5",
  paper: "#FFFFFF",
  surface: "#FFFFFF",
  ink: "#242825",
  secondary: "#4D5948",
  muted: "#4D5948",
  border: "#E8E9E2",
  controlBorder: "#7D8878",
  coral: "#ED604A",
  action: "#A53728",
  actionPressed: "#7D2B21",
  actionDisabled: "#7D2B21",
  actionText: "#FFFFFF",
  soft: "#FFF0EB",
  sage: "#E9EEE5",
  green: "#718569",
  onInk: "#FFFFFF",
  warning: "#B89952",
};
const CIRCLES_PALETTES = { light: LIGHT, dark: LIGHT };
/** @type {const} */
const themeColors = {
  primary: { light: "#ED604A", dark: "#ED604A" },
  background: { light: "#F9F8F5", dark: "#F9F8F5" },
  surface: { light: "#FFFFFF", dark: "#FFFFFF" },
  foreground: { light: "#242825", dark: "#242825" },
  muted: { light: "#888B84", dark: "#888B84" },
  border: { light: "#E8E9E2", dark: "#E8E9E2" },
  success: { light: "#718569", dark: "#718569" },
  warning: { light: "#B89952", dark: "#B89952" },
  error: { light: "#ED604A", dark: "#ED604A" },
};
module.exports = { CIRCLES_PALETTES, themeColors };

/** Mobile-safe controls only; no administrative credentials or report threshold. */
export type MobileFeatureSettings = {
  registrationsOpen: boolean;
  circleCreationEnabled: boolean;
  liveStreamingEnabled: boolean;
  maintenanceMode: boolean;
  maxUploadMb: number;
};

export const MOBILE_FEATURE_SETTING_KEYS = [
  "registrationsOpen",
  "circleCreationEnabled",
  "liveStreamingEnabled",
  "maintenanceMode",
  "maxUploadMb",
] as const;

export const PLATFORM_FEATURES = [
  "registrationsOpen",
  "circleCreationEnabled",
  "liveStreamingEnabled",
] as const;
export type PlatformFeature = (typeof PLATFORM_FEATURES)[number];

/** Observational, never a client-side write capability or an authority receipt. */
export type PlatformStatus = {
  integration: "inactive" | "active";
  feature_readiness: boolean;
  settings: MobileFeatureSettings | null;
  /** Armed-off, unavailable reader and maintenance deny social write admission. */
  writeAvailability?: "available" | "unavailable";
  /** Production Live also requires the existing explicit release/transport acceptance. */
  liveAvailability?: "available" | "unavailable";
};

/** Historical names use MB; the contract and arithmetic are binary MiB. */
export const PLATFORM_UPLOAD_HARD_CAP_MB = 20;
export const PLATFORM_UPLOAD_HARD_CAP_BYTES =
  PLATFORM_UPLOAD_HARD_CAP_MB * 1024 * 1024;

/** Exact five-key DTO. Control-plane rows must be projected by the sealed reader first. */
export function parseMobileFeatureSettings(
  value: unknown,
): MobileFeatureSettings | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record);
  if (
    keys.length !== MOBILE_FEATURE_SETTING_KEYS.length ||
    keys.some(
      (key) => !MOBILE_FEATURE_SETTING_KEYS.some((known) => key === known),
    )
  ) {
    return null;
  }
  const {
    registrationsOpen,
    circleCreationEnabled,
    liveStreamingEnabled,
    maintenanceMode,
    maxUploadMb,
  } = record;
  if (
    typeof registrationsOpen !== "boolean" ||
    typeof circleCreationEnabled !== "boolean" ||
    typeof liveStreamingEnabled !== "boolean" ||
    typeof maintenanceMode !== "boolean" ||
    typeof maxUploadMb !== "number" ||
    !Number.isInteger(maxUploadMb) ||
    maxUploadMb < 1 ||
    maxUploadMb > PLATFORM_UPLOAD_HARD_CAP_MB
  ) {
    return null;
  }
  return {
    registrationsOpen,
    circleCreationEnabled,
    liveStreamingEnabled,
    maintenanceMode,
    maxUploadMb,
  };
}

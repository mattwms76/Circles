import {
  parseMobileFeatureSettings,
  PLATFORM_UPLOAD_HARD_CAP_MB,
  type PlatformStatus,
} from "../shared/platform-settings";
import type { CreateMode } from "@/lib/feed-ui-helpers";
import { t } from "./i18n";

/** Advisory UX only. The API independently checks every admission/recheck. */
export function platformCreationIssue(
  status: PlatformStatus | undefined,
  mode: CreateMode,
  _hasMedia = false,
): string | null {
  if (!status) return t("shell.checkingCreationAvailabilityPleaseTryAgain");
  if (status.settings?.maintenanceMode) {
    return t("shell.circlesIsUndergoingMaintenance");
  }
  if (status.writeAvailability === "unavailable") {
    return t("shell.creationSettingsAreTemporarilyUnavailablePlease");
  }
  if (mode === "live" && status.liveAvailability === "unavailable") {
    return t("shell.liveIsUnavailableUntilSignedIos");
  }
  // Legacy explicitly inactive status remains compatible. New servers always
  // report writeAvailability, including off-mode on armed runtimes.
  if (status.integration === "inactive") return null;
  const settings = parseMobileFeatureSettings(status.settings);
  if (!status.feature_readiness || !settings) {
    return t("shell.creationSettingsAreTemporarilyUnavailablePlease");
  }
  if (mode === "circle" && !settings.circleCreationEnabled) {
    return t("shell.creatingNewCirclesIsTemporarilyPaused");
  }
  if (mode === "live" && !settings.liveStreamingEnabled) {
    return t("shell.startingNewLiveConversationsIsTemporarily");
  }
  return null;
}

/** Metadata cap only, never permission to upload when creation has an issue. */
export function platformUploadLimitMb(
  status: PlatformStatus | undefined,
): number {
  const settings = parseMobileFeatureSettings(status?.settings);
  return status?.integration === "active" &&
    status.feature_readiness &&
    settings
    ? settings.maxUploadMb
    : PLATFORM_UPLOAD_HARD_CAP_MB;
}

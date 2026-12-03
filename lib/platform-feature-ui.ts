import type { PlatformStatus } from "@/shared/platform-settings";
import type { CreateMode } from "@/lib/feed-ui-helpers";
import { t } from "./i18n";

/** Advisory UX only. Every restricted write is independently checked by the API. */
export function platformCreationIssue(
  status: PlatformStatus | undefined,
  mode: CreateMode,
  hasMedia = false,
): string | null {
  if (!status) {
    return (mode !== "post" && mode !== "story") || hasMedia
      ? t("shell.checkingCreationAvailabilityPleaseTryAgain")
      : null;
  }
  if (mode === "live" && status.liveAvailability === "unavailable") {
    return t("shell.liveIsUnavailableUntilSignedIos");
  }
  if (status.integration === "inactive") return null;
  if (!status.feature_readiness || !status.settings) {
    return (mode !== "post" && mode !== "story") || hasMedia
      ? t("shell.creationSettingsAreTemporarilyUnavailablePlease")
      : null;
  }
  if (mode === "circle" && !status.settings.circleCreationEnabled) {
    return t("shell.creatingNewCirclesIsTemporarilyPaused");
  }
  if (mode === "live" && !status.settings.liveStreamingEnabled) {
    return t("shell.startingNewLiveConversationsIsTemporarily");
  }
  return null;
}

export function platformUploadLimitMb(
  status: PlatformStatus | undefined,
): number {
  return status?.integration === "active" &&
    status.feature_readiness &&
    status.settings
    ? status.settings.maxUploadMb
    : 20;
}

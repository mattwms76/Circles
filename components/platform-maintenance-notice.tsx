import type { ReactNode } from "react";
import { useWindowDimensions, View } from "react-native";
import {
  SafeAreaInsetsContext,
  useSafeAreaInsets,
} from "react-native-safe-area-context";

import { C, T } from "@/components/circles-ui";
import { appShellLayout, APP_SHELL_MAX_WIDTH } from "../lib/app-shell-layout";
import { SPACE } from "../lib/ui-scales";
import { usePlatformMaintenanceNoticeData } from "../hooks/server/use-platform-maintenance-notice-data";
import { t } from "../lib/i18n";

/** Banner only. The server rejects new social and live writes while maintenance is on. */
export function PlatformMaintenanceNotice({
  children,
}: { children?: ReactNode } = {}) {
  const { status } = usePlatformMaintenanceNoticeData();
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const layout = appShellLayout(width, insets);
  const maintenance =
    !status.isError &&
    status.data?.integration === "active" &&
    !!status.data.feature_readiness &&
    !!status.data.settings?.maintenanceMode;
  const unavailable =
    maintenance ||
    (!status.isError && status.data?.writeAvailability === "unavailable");

  // Keep the route at the same React position as the flag changes: no lost draft,
  // navigation or live-session remount. Inactive routes keep their usual inset owner.
  return children === undefined && !unavailable ? null : (
    <View
      testID="platform-maintenance-frame"
      style={[
        { backgroundColor: C.bg },
        children !== undefined && { flex: 1, minHeight: 0 },
        // One global top owner; banner and routes each own their lateral edges.
        // Keeping lateral insets in route context preserves available-width breakpoints.
        unavailable && { paddingTop: layout.framePadding.paddingTop },
      ]}
    >
      {unavailable && (
        <View
          testID="platform-maintenance-banner"
          accessibilityRole="alert"
          accessibilityLiveRegion="polite"
          style={{
            paddingVertical: SPACE[10],
            paddingLeft: layout.framePadding.paddingLeft,
            paddingRight: layout.framePadding.paddingRight,
            backgroundColor: C.soft,
            borderBottomWidth: 1,
            borderColor: C.border,
          }}
        >
          <View
            testID="platform-maintenance-copy"
            style={{
              width: "100%",
              maxWidth: APP_SHELL_MAX_WIDTH,
              alignSelf: "center",
              paddingHorizontal: layout.headerGutter,
            }}
          >
            <T variant="bodyStrong">
              {maintenance
                ? t("shell.circlesIsUndergoingMaintenance")
                : t("shell.creationSettingsAreTemporarilyUnavailablePlease")}
            </T>
          </View>
        </View>
      )}
      <SafeAreaInsetsContext.Provider
        value={unavailable ? { ...insets, top: 0 } : insets}
      >
        {children}
      </SafeAreaInsetsContext.Provider>
    </View>
  );
}

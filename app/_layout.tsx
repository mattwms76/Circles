import "@/global.css";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { router, Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useCallback, useMemo, useState } from "react";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import "react-native-reanimated";
import { Platform } from "react-native";
import "@/lib/_core/nativewind-pressable";
import { ThemeProvider } from "@/lib/theme-provider";
import {
  SafeAreaFrameContext,
  SafeAreaInsetsContext,
  SafeAreaProvider,
  initialWindowMetrics,
} from "react-native-safe-area-context";
import type { EdgeInsets, Rect } from "react-native-safe-area-context";

import { trpc, createTRPCClient } from "@/lib/trpc";
import { CirclesProvider } from "@/hooks/circles-context";
import { LiveAvatarProvider } from "@/hooks/live-avatar-context";
import { OnboardingNavigation } from "@/components/onboarding-navigation";
import { SourceRevalidation } from "@/components/source-revalidation";
import { PlatformAnnouncements } from "@/components/platform-announcements";
import { PlatformMaintenanceNotice } from "@/components/platform-maintenance-notice";
import { SearchShortcut } from "@/components/search-shortcut";
import { AgeGate } from "@/components/age-gate";
import { useLocale } from "@/lib/i18n/use-locale";
import { ErrorBoundary as ScreenErrorBoundary } from "@/components/error-boundary";

const DEFAULT_WEB_INSETS: EdgeInsets = { top: 0, right: 0, bottom: 0, left: 0 };
const DEFAULT_WEB_FRAME: Rect = { x: 0, y: 0, width: 0, height: 0 };

export const unstable_settings = {
  anchor: "(tabs)",
};

export { RootErrorBoundary as ErrorBoundary } from "@/components/root-error-boundary";

export default function RootLayout() {
  const initialInsets = initialWindowMetrics?.insets ?? DEFAULT_WEB_INSETS;
  const initialFrame = initialWindowMetrics?.frame ?? DEFAULT_WEB_FRAME;

  const insets = initialInsets;
  const frame = initialFrame;

  // Create clients once and reuse them
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            // Disable automatic refetching on window focus for mobile
            refetchOnWindowFocus: false,
            // Retry failed requests once
            retry: 1,
          },
        },
      }),
  );
  const [trpcClient] = useState(() => createTRPCClient());
  // Screens read copy with t() during render. A language change re-renders this
  // layout (and so the shell around the routes) while each route screen and
  // VirtualList subscribes with useLocale() itself: nothing is remounted, so the
  // navigation back stack, drafts and screen state survive the switch.
  useLocale();

  const resetProtectedNavigation = useCallback(() => {
    try {
      if (router.canDismiss()) router.dismissAll();
      router.replace("/");
    } catch {
      // The route tree may still be mounting; cache and credential cleanup has
      // already established the local guest boundary.
    }
  }, []);

  // Ensure minimum 8px padding for top and bottom on mobile
  const providerInitialMetrics = useMemo(() => {
    const metrics = initialWindowMetrics ?? {
      insets: initialInsets,
      frame: initialFrame,
    };
    return {
      ...metrics,
      insets: {
        ...metrics.insets,
        top: Math.max(metrics.insets.top, 16),
        bottom: Math.max(metrics.insets.bottom, 12),
      },
    };
  }, [initialInsets, initialFrame]);

  const content = (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <ScreenErrorBoundary name="app-shell">
        <trpc.Provider client={trpcClient} queryClient={queryClient}>
          <QueryClientProvider client={queryClient}>
            <CirclesProvider
              queryClient={queryClient}
              resetProtectedNavigation={resetProtectedNavigation}
            >
              <LiveAvatarProvider>
                <SourceRevalidation />
                <OnboardingNavigation />
                <SearchShortcut />
                {/* Default to hiding native headers so raw route segments don't appear (e.g. "(tabs)", "products/[id]"). */}
                {/* If a screen needs the native header, explicitly enable it and set a human title via Stack.Screen options. */}
                {/* in order for ios apps tab switching to work, use presentation: "fullScreenModal" for login page, whenever you decide to use presentation: "modal*/}
                <PlatformMaintenanceNotice>
                  <PlatformAnnouncements />
                  <Stack
                    screenOptions={{ headerShown: false }}
                    screenLayout={({ children }) => (
                      <AgeGate>{children}</AgeGate>
                    )}
                  >
                    <Stack.Screen name="(tabs)" />
                    <Stack.Screen name="oauth/callback" />
                    <Stack.Screen name="onboarding" />
                    <Stack.Screen name="post/[id]" />
                    <Stack.Screen name="connections/[id]" />
                    <Stack.Screen name="updates/index" />
                    <Stack.Screen name="updates/preferences" />
                    <Stack.Screen name="updates/[id]" />
                    <Stack.Screen name="moderation/[circleId]" />
                    <Stack.Screen
                      name="stories/[authorId]"
                      options={{
                        presentation: "fullScreenModal",
                        animation: "fade",
                      }}
                    />
                  </Stack>
                </PlatformMaintenanceNotice>
                <StatusBar style="dark" />
              </LiveAvatarProvider>
            </CirclesProvider>
          </QueryClientProvider>
        </trpc.Provider>
      </ScreenErrorBoundary>
    </GestureHandlerRootView>
  );

  const shouldOverrideSafeArea = Platform.OS === "web";

  if (shouldOverrideSafeArea) {
    return (
      <ThemeProvider>
        <SafeAreaProvider initialMetrics={providerInitialMetrics}>
          <SafeAreaFrameContext.Provider value={frame}>
            <SafeAreaInsetsContext.Provider value={insets}>
              {content}
            </SafeAreaInsetsContext.Provider>
          </SafeAreaFrameContext.Provider>
        </SafeAreaProvider>
      </ThemeProvider>
    );
  }

  return (
    <ThemeProvider>
      <SafeAreaProvider initialMetrics={providerInitialMetrics}>
        {content}
      </SafeAreaProvider>
    </ThemeProvider>
  );
}

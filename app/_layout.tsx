import "@/global.css";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { router, Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useCallback, useEffect, useMemo, useState } from "react";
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
import type { EdgeInsets, Metrics, Rect } from "react-native-safe-area-context";

import { trpc, createTRPCClient } from "@/lib/trpc";
import {
  initManusRuntime,
  subscribeSafeAreaInsets,
} from "@/lib/_core/manus-runtime";
import { CirclesProvider } from "@/hooks/circles-context";
import { LiveAvatarProvider } from "@/hooks/live-avatar-context";
import { OnboardingNavigation } from "@/components/onboarding-navigation";
import { SourceRevalidation } from "@/components/source-revalidation";
import { PlatformMaintenanceNotice } from "@/components/platform-maintenance-notice";
import { SearchShortcut } from "@/components/search-shortcut";
import { AgeGate } from "@/components/age-gate";
import { ErrorBoundary } from "@/components/error-boundary";

const DEFAULT_WEB_INSETS: EdgeInsets = { top: 0, right: 0, bottom: 0, left: 0 };
const DEFAULT_WEB_FRAME: Rect = { x: 0, y: 0, width: 0, height: 0 };

export const unstable_settings = {
  anchor: "(tabs)",
};

/**
 * Expo Router renders this for a crash anywhere in the root segment. Without it a single thrown
 * render unmounts the tree and leaves a blank screen with no way back.
 */
export { ErrorBoundary } from "@/components/error-boundary";

export default function RootLayout() {
  const initialInsets = initialWindowMetrics?.insets ?? DEFAULT_WEB_INSETS;
  const initialFrame = initialWindowMetrics?.frame ?? DEFAULT_WEB_FRAME;

  const [insets, setInsets] = useState<EdgeInsets>(initialInsets);
  const [frame, setFrame] = useState<Rect>(initialFrame);

  // Initialize Manus runtime for cookie injection from parent container
  useEffect(() => {
    initManusRuntime();
  }, []);

  const handleSafeAreaUpdate = useCallback((metrics: Metrics) => {
    setInsets(metrics.insets);
    setFrame(metrics.frame);
  }, []);

  useEffect(() => {
    if (Platform.OS !== "web") return;
    const unsubscribe = subscribeSafeAreaInsets(handleSafeAreaUpdate);
    return () => unsubscribe();
  }, [handleSafeAreaUpdate]);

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
      <ErrorBoundary name="app-shell">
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
                  <AgeGate>
                    <Stack screenOptions={{ headerShown: false }}>
                      <Stack.Screen name="(tabs)" />
                      <Stack.Screen name="oauth/callback" />
                      <Stack.Screen name="onboarding" />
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
                  </AgeGate>
                </PlatformMaintenanceNotice>
                <StatusBar style="dark" />
              </LiveAvatarProvider>
            </CirclesProvider>
          </QueryClientProvider>
        </trpc.Provider>
      </ErrorBoundary>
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

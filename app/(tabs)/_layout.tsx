import { controlFocusStyle } from "../../lib/ui-accessibility";
import {
  destinationAccessibilityProps,
  destinationPressHandler,
} from "../../lib/app-navigation-state";
import { controlAccessibilityProps } from "../../lib/control-accessibility";
import React from "react";
import { Tabs, useRouter } from "expo-router";
import type { BottomTabBarProps } from "expo-router/tabs";
import { Platform, Pressable, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { C, Icon, T, type IconName } from "@/components/circles-ui";
import { useCircles } from "@/hooks/circles-context";
import { appShellLayout } from "@/lib/app-shell-layout";
import { d28024TabCaptionMode } from "@/lib/tab-presentation";
import { t } from "../../lib/i18n";
import { useLocale } from "../../lib/i18n/use-locale";

type TabBarProps = Pick<BottomTabBarProps, "state" | "navigateToTab">;
export function TabBar({ state, navigateToTab }: TabBarProps) {
  const { width, fontScale } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { requireAuth } = useCircles();
  const layout = appShellLayout(width, insets);
  const activeRoute = state.routes[state.index];
  // Messages is reached from the shell rather than represented as a bottom tab.
  // Do not leave the visible four-tab bar without a selected destination.
  if (layout.wide || activeRoute?.name === "messages") return null;
  const captionMode = d28024TabCaptionMode(layout.availableWidth, fontScale);
  const icons: Record<string, [IconName, IconName, string, string]> = {
    index: ["home-outline", "home", t("shell.home"), t("shell.home")],
    discover: [
      "compass-outline",
      "compass",
      t("shell.discover"),
      t("shell.discover"),
    ],
    circles: [
      "ellipse-outline",
      "ellipse",
      t("shell.circles2"),
      t("shell.circles2"),
    ],
    profile: ["person-outline", "person", t("shell.you"), t("common.profile")],
  };
  return (
    <View
      testID="app-shell-tab-bar"
      role="navigation"
      aria-label={t("shell.main")}
      style={{
        backgroundColor: C.bg,
        borderTopWidth: 1,
        borderColor: C.border,
        flexDirection: "row",
        alignItems: "center",
        paddingBottom: Math.max(10, insets.bottom),
        paddingTop: 10,
        paddingLeft: 10 + layout.framePadding.paddingLeft,
        paddingRight: 10 + layout.framePadding.paddingRight,
      }}
    >
      {state.routes.map((route, index) => {
        const selected = index === state.index;
        const item = icons[route.name];
        if (!item) return null;
        const showCaption = captionMode === "all" || selected;
        return (
          <React.Fragment key={route.key}>
            {index === 2 && (
              <Pressable
                accessibilityLabel={t("shell.shareAMomentOrCreateA")}
                accessibilityRole="button"
                onPress={() => requireAuth(() => router.push("/create"))}
                style={({
                  pressed,
                  focused,
                }: {
                  pressed: boolean;
                  focused?: boolean;
                }) => [
                  {
                    width: 44,
                    height: 44,
                    backgroundColor: pressed ? C.actionPressed : C.action,
                    alignItems: "center",
                    justifyContent: "center",
                    borderRadius: 15,
                    marginHorizontal: 5,
                    marginTop: -5,
                  },
                  controlFocusStyle(focused === true, Platform.OS),
                ]}
              >
                <Icon name="add" color={C.actionText} size={27} />
              </Pressable>
            )}
            <Pressable
              accessibilityRole={Platform.OS === "web" ? "link" : "tab"}
              accessibilityLabel={item[3]}
              {...(Platform.OS === "web"
                ? {
                    ...destinationAccessibilityProps(
                      "web",
                      route.name === "index" ? "/" : `/${route.name}`,
                    ),
                    "aria-current": selected ? ("page" as const) : undefined,
                  }
                : controlAccessibilityProps({ selected }, "tab"))}
              onPress={destinationPressHandler(Platform.OS, () =>
                navigateToTab(route.key),
              )}
              style={({ focused }: { pressed: boolean; focused?: boolean }) => [
                {
                  // Three shares (others keep their 44-point minimum) give the one visible
                  // caption about 110 points at 320 wide: enough for "Discover" at 2× text.
                  flex: captionMode === "selected" && selected ? 3 : 1,
                  minWidth: 44,
                  minHeight: 44,
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 4,
                  paddingHorizontal: 2,
                },
                controlFocusStyle(focused === true, Platform.OS),
              ]}
            >
              <Icon
                name={selected ? item[1] : item[0]}
                size={23}
                color={selected ? C.action : C.secondary}
              />
              {showCaption && (
                <T
                  numberOfLines={captionMode === "selected" ? 2 : undefined}
                  style={{
                    maxWidth: "100%",
                    textAlign: "center",
                    fontSize: 12,
                    lineHeight: 17,
                    color: selected ? C.action : C.secondary,
                    fontWeight: selected ? "700" : "500",
                  }}
                >
                  {item[2]}
                </T>
              )}
            </Pressable>
          </React.Fragment>
        );
      })}
    </View>
  );
}
export default function TabLayout() {
  // Re-render this screen in place when the language changes.
  useLocale();
  return (
    <Tabs
      tabBar={(props) => <TabBar {...props} />}
      screenOptions={{
        headerShown: false,
        sceneStyle: { backgroundColor: C.bg },
      }}
    >
      <Tabs.Screen name="index" options={{ title: t("shell.home") }} />
      <Tabs.Screen name="discover" options={{ title: t("shell.discover") }} />
      <Tabs.Screen name="circles" options={{ title: t("shell.circles2") }} />
      <Tabs.Screen
        name="messages"
        options={{ title: t("common.messages"), href: null }}
      />
      <Tabs.Screen name="profile" options={{ title: t("common.profile") }} />
    </Tabs>
  );
}

import { controlFocusStyle } from "../lib/ui-accessibility";
import { controlAccessibilityProps } from "../lib/control-accessibility";
import React, {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  Platform,
  Pressable,
  ScrollView,
  useWindowDimensions,
  View,
} from "react-native";
import { usePathname, useRouter, type Href } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useCircles } from "@/hooks/circles-context";
import { ShellBackControlContext } from "../hooks/use-shell-back-control";
import {
  getA26CurrentAvatar,
  getA26OwnProfileQueryInput,
} from "../lib/directory-ui";
import {
  appShellLayout,
  APP_SHELL_MAX_WIDTH,
  APP_SHELL_RAIL_WIDTH,
} from "@/lib/app-shell-layout";
import { SPACE } from "../lib/ui-scales";
import { startConnectivityProbe } from "../lib/connectivity";
import { useConnectivity } from "../hooks/use-connectivity";
import type { StatusTone } from "@/lib/status-announcement";
import {
  destinationAccessibilityProps,
  destinationPressHandler,
  needsShellBackControl,
  resolveAppNavigationSection,
  shellBackFallback,
  shellHeaderActions,
  type AppNavigationSection,
} from "@/lib/app-navigation-state";
import {
  batch1OperationIdentityMatches,
  batch1OperationKey,
  createBatch1OperationGuard,
  createBatch1OperationInstance,
  type Batch1OperationScope,
} from "../lib/batch1-mutation-feedback";
import { invalidateCircleDirectories } from "../lib/source-query-invalidation";
import {
  Button,
  C,
  Icon,
  IconButton,
  Logo,
  photo,
  s,
  T,
  Wordmark,
  type IconName,
} from "./circles-ui";
import { Image } from "@/components/media-image";
import { displayUri } from "../lib/display-uri";
import { ActivityBadge } from "./activity-badge";
import { StatusMessage } from "./status-message";
import { UserAvatar } from "./user-avatar";
import { ScreenMetadata } from "./screen-metadata";
import { routeTitle } from "../lib/route-title";
import { searchShortcutLabel } from "../lib/search-shortcut";
import { countNoun } from "../lib/count-copy";
import { useCommunitySidebarData } from "../hooks/server/use-community-sidebar-data";
import { useSidebarCircleRowData } from "../hooks/server/use-sidebar-circle-row-data";
import { useAppShellData } from "../hooks/server/use-app-shell-data";
import { t } from "../lib/i18n";
import { circleCategoryLabel } from "../lib/i18n/labels";

const navigation: {
  label: string;
  path: string;
  icon: IconName;
  active: IconName;
  section: AppNavigationSection;
}[] = [
  {
    get label() {
      return t("shell.home");
    },
    path: "/",
    icon: "home-outline",
    active: "home",
    section: "home",
  },
  {
    get label() {
      return t("shell.discover");
    },
    path: "/discover",
    icon: "compass-outline",
    active: "compass",
    section: "discover",
  },
  {
    get label() {
      return t("shell.circles2");
    },
    path: "/circles",
    icon: "ellipse-outline",
    active: "ellipse",
    section: "circles",
  },
  {
    get label() {
      return t("shell.updates");
    },
    path: "/updates",
    icon: "notifications-outline",
    active: "notifications",
    section: "updates",
  },
  {
    get label() {
      return t("common.messages");
    },
    path: "/messages",
    icon: "chatbubble-ellipses-outline",
    active: "chatbubble-ellipses",
    section: "messages",
  },
  {
    get label() {
      return t("common.profile");
    },
    path: "/profile",
    icon: "person-outline",
    active: "person",
    section: "profile",
  },
];
/** DOM id of the main landmark; the skip link moves focus here. */
const APP_SHELL_MAIN_ID = "main-content";

/**
 * Web-only "Skip to content" link. It is the first tab stop in the shell, stays visually hidden
 * until it receives keyboard focus, and moves focus into the main landmark so keyboard users skip
 * the header and navigation rail.
 */
function SkipToContent({
  mainRef,
}: {
  mainRef: React.RefObject<React.ComponentRef<typeof View> | null>;
}) {
  const [focused, setFocused] = useState(false);
  if (Platform.OS !== "web") return null;
  return (
    <Pressable
      testID="app-shell-skip-link"
      role="link"
      // A real anchor, so Enter activates it like any other link.
      {...{ href: `#${APP_SHELL_MAIN_ID}` }}
      accessibilityLabel={t("shell.skipToContent")}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      onPress={(event) => {
        // Move focus ourselves: the hash would hand the URL to the router, and stacked screens
        // can leave a hidden copy of the shell (and its id) earlier in the document.
        event.preventDefault();
        const main = mainRef.current as unknown as HTMLElement | null;
        main?.focus?.();
      }}
      style={{
        position: "absolute",
        zIndex: 1000,
        top: SPACE[8],
        left: focused ? SPACE[8] : -10000,
        minHeight: 44,
        justifyContent: "center",
        paddingHorizontal: SPACE[16],
        borderRadius: 12,
        backgroundColor: C.ink,
      }}
    >
      <T variant="bodyStrong" style={{ color: C.bg }}>
        {t("shell.skipToContent")}
      </T>
    </Pressable>
  );
}

export function AppShell({
  children,
  scroll = true,
  sidebar = true,
  title,
}: {
  children: React.ReactNode;
  scroll?: boolean;
  sidebar?: boolean;
  title?: string;
}) {
  const { width } = useWindowDimensions();
  const router = useRouter();
  const path = usePathname();
  const { user, requireAuth, showLogin } = useCircles();
  const insets = useSafeAreaInsets();
  const layout = appShellLayout(width, insets);
  const { wide, gutter } = layout;
  const compactBrand = layout.availableWidth <= 360;
  // Narrow layouts hide the tab bar on non-tab routes, so the header owns the way back.
  const showShellBack = !wide && needsShellBackControl(path);
  const selectedSection = resolveAppNavigationSection(path, user?.id);
  const screenTitle = title ?? routeTitle(path);
  // Narrow headers are one row: back + title on pushed screens, wordmark on tab roots.
  const headerActions = shellHeaderActions({
    pushed: showShellBack,
    signedIn: !!user,
    section: selectedSection,
  });
  // One shared reachability probe for the whole shell; every screen reads the same hint.
  useEffect(() => {
    // Lazy: constants/oauth pulls in Expo native modules that must not load in node test graphs.
    // The probe is only a hint, so a failed load must never surface as an unhandled rejection.
    void import("@/constants/oauth")
      .then(({ getApiBaseUrl }) => {
        const origin = getApiBaseUrl();
        if (origin) startConnectivityProbe(origin);
      })
      .catch(() => {});
  }, []);
  const connectivity = useConnectivity();
  const shortcutLabel = useSyncExternalStore(
    subscribeToPlatform,
    getShortcutLabel,
    () => "Ctrl K",
  );
  const ownProfileInput = getA26OwnProfileQueryInput(user?.id);
  const { myProfile } = useAppShellData({ ownProfileInput });
  const ownAvatar = getA26CurrentAvatar(user?.id, myProfile.data);
  const mainRef = useRef<React.ComponentRef<typeof View>>(null);
  return (
    <View
      testID="app-shell-frame"
      style={{
        flex: 1,
        backgroundColor: C.bg,
        ...layout.framePadding,
      }}
    >
      <SkipToContent mainRef={mainRef} />
      <ScreenMetadata title={screenTitle} />
      {/*
        An honest offline notice rather than letting each screen report a generic failure.
        Only shown once the probe has actually failed, never on the initial unknown state.
      */}
      {connectivity === "offline" && (
        <View
          accessibilityRole="alert"
          accessibilityLabel={t("shell.youAreOffline")}
          style={{
            backgroundColor: C.soft,
            borderBottomWidth: 1,
            borderBottomColor: C.border,
            paddingVertical: SPACE[8],
            paddingHorizontal: gutter,
          }}
        >
          <T style={{ fontSize: 12, color: C.ink, textAlign: "center" }}>
            {t("shell.youreOfflineShowingWhatsAlreadyLoaded")}
          </T>
        </View>
      )}
      <View
        role="banner"
        style={{
          borderBottomWidth: 1,
          borderBottomColor: C.border,
          backgroundColor: C.bg,
        }}
      >
        <View
          testID="app-shell-header"
          style={{
            width: "100%",
            maxWidth: APP_SHELL_MAX_WIDTH,
            alignSelf: "center",
            minHeight: wide ? 86 : 64,
            paddingHorizontal: layout.headerGutter,
            paddingVertical: wide ? SPACE[12] : SPACE[10],
            flexDirection: "row",
            // Narrow headers are a single nav-bar row; the title truncates instead of wrapping.
            flexWrap: wide ? "wrap" : "nowrap",
            columnGap: wide ? SPACE[16] : compactBrand ? SPACE[4] : SPACE[8],
            rowGap: SPACE[8],
            alignItems: "center",
            justifyContent: "space-between",
          }}
        >
          {showShellBack && (
            <IconButton
              icon="chevron-back"
              onPress={() =>
                router.canGoBack()
                  ? router.back()
                  : router.replace(shellBackFallback(path) as Href)
              }
              label={t("shell.goBack")}
              style={{ marginLeft: -SPACE[10] }}
            />
          )}
          {showShellBack ? (
            <T
              testID="app-shell-header-title"
              variant="cardTitle"
              numberOfLines={1}
              ellipsizeMode="tail"
              style={{ flex: 1, minWidth: 0 }}
            >
              {screenTitle}
            </T>
          ) : (
            <Pressable
              {...destinationAccessibilityProps(Platform.OS, "/")}
              accessibilityLabel={t("shell.circlesHome")}
              onPress={destinationPressHandler(Platform.OS, () =>
                router.push("/"),
              )}
              style={{
                minHeight: 44,
                flexShrink: 1,
                minWidth: 0,
                justifyContent: "center",
              }}
            >
              <Wordmark compact={compactBrand} />
            </Pressable>
          )}
          {wide && (
            <Pressable
              {...destinationAccessibilityProps(
                Platform.OS,
                "/discover?focus=search",
              )}
              accessibilityLabel={t("shell.searchCircles")}
              onPress={destinationPressHandler(Platform.OS, () =>
                router.push("/discover?focus=search"),
              )}
              style={{
                width: 370,
                maxWidth: "100%",
                borderWidth: 1,
                borderColor: C.controlBorder,
                backgroundColor: "#F1F2EB",
                borderRadius: 30,
                paddingHorizontal: 17,
                paddingVertical: 11,
                flexDirection: "row",
                gap: 12,
                alignItems: "center",
                minHeight: 44,
              }}
            >
              <Icon name="search-outline" size={18} color={C.muted} />
              <T style={{ flex: 1, minWidth: 0, fontSize: 12, color: C.muted }}>
                {t("shell.findYourPeopleCirclesAndInspiration")}
              </T>
              <View
                style={{
                  marginLeft: "auto",
                  borderWidth: 1,
                  borderColor: "#DCDDDA",
                  borderRadius: 5,
                  paddingHorizontal: 5,
                }}
              >
                <T style={{ fontSize: 12, color: C.muted }}>{shortcutLabel}</T>
              </View>
            </Pressable>
          )}
          <View
            testID="app-shell-header-actions"
            style={[
              s.row,
              {
                gap: wide ? SPACE[12] : compactBrand ? SPACE[4] : SPACE[6],
                flexWrap: "nowrap",
                flexShrink: 0,
                marginLeft: "auto",
                marginRight: wide ? 0 : -SPACE[8],
              },
            ]}
          >
            {!wide && headerActions.includes("search") && (
              <IconButton
                icon="search-outline"
                href="/discover?focus=search"
                onPress={() => router.push("/discover?focus=search")}
                label={t("shell.searchCircles")}
              />
            )}
            {(wide || headerActions.includes("messages")) && (
              <IconButton
                icon="chatbubble-ellipses-outline"
                href="/messages"
                onPress={() => router.push("/messages")}
                label={t("shell.openMessages")}
              />
            )}
            {user && (wide || headerActions.includes("updates")) && (
              <ActivityBadge
                viewerId={user.id}
                onPress={() => router.push("/updates")}
              />
            )}
            {wide && (
              <>
                <View
                  style={{
                    width: 1,
                    height: 25,
                    backgroundColor: C.border,
                    marginHorizontal: 6,
                  }}
                />
                <Pressable
                  onPress={destinationPressHandler(
                    user ? Platform.OS : "native",
                    () => (user ? router.push("/profile") : showLogin()),
                  )}
                  accessibilityRole="button"
                  {...(user
                    ? destinationAccessibilityProps(Platform.OS, "/profile")
                    : {})}
                  accessibilityLabel={t("shell.openYourProfile")}
                  style={{
                    minWidth: 44,
                    minHeight: 44,
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <UserAvatar
                    uri={ownAvatar}
                    name={user?.name || t("shell.you")}
                    size={35}
                    userId={user?.id}
                  />
                </Pressable>
              </>
            )}
          </View>
        </View>
      </View>
      <View
        style={{
          flex: 1,
          minHeight: 0,
          width: "100%",
          maxWidth: APP_SHELL_MAX_WIDTH,
          alignSelf: "center",
          flexDirection: "row",
        }}
      >
        {wide && (
          <ScrollView
            testID="app-shell-wide-rail"
            showsHorizontalScrollIndicator={false}
            showsVerticalScrollIndicator
            style={{
              width: APP_SHELL_RAIL_WIDTH,
              maxWidth: APP_SHELL_RAIL_WIDTH,
              flexShrink: 0,
              minHeight: 0,
              borderRightWidth: 1,
              borderColor: C.border,
            }}
            contentContainerStyle={{
              flexGrow: 1,
              paddingHorizontal: SPACE[24],
              paddingTop: SPACE[32],
              paddingBottom: Math.max(SPACE[24], insets.bottom + SPACE[16]),
            }}
          >
            <T style={[s.eyebrow, { marginBottom: 22, paddingLeft: 14 }]}>
              {t("shell.yourSpace")}
            </T>
            <View
              testID="app-shell-primary-navigation"
              role="navigation"
              aria-label={t("shell.main")}
              style={{ gap: 7 }}
            >
              {navigation.map((item) => {
                const selected = selectedSection === item.section;
                return (
                  <Pressable
                    key={item.path}
                    onPress={destinationPressHandler(Platform.OS, () =>
                      router.push(item.path as Href),
                    )}
                    {...destinationAccessibilityProps(Platform.OS, item.path)}
                    accessibilityLabel={t("shell.open", { label: item.label })}
                    {...(Platform.OS === "web"
                      ? {}
                      : controlAccessibilityProps({ selected }))}
                    {...{ "aria-current": selected ? "page" : undefined }}
                    style={({
                      focused,
                    }: {
                      pressed: boolean;
                      focused?: boolean;
                    }) => [
                      {
                        flexDirection: "row",
                        alignItems: "center",
                        gap: 15,
                        paddingVertical: 14,
                        paddingHorizontal: 15,
                        minHeight: 44,
                        borderRadius: 12,
                        backgroundColor: selected ? C.soft : "transparent",
                      },
                      controlFocusStyle(focused === true, Platform.OS),
                    ]}
                  >
                    <Icon
                      name={selected ? item.active : item.icon}
                      color={selected ? C.action : C.muted}
                      size={22}
                    />
                    <T
                      style={{
                        fontWeight: selected ? "700" : "500",
                        color: selected ? C.action : C.ink,
                        fontSize: 13,
                      }}
                    >
                      {item.label}
                    </T>
                    {selected && (
                      <View
                        style={{
                          marginLeft: "auto",
                          width: 5,
                          height: 5,
                          borderRadius: 3,
                          backgroundColor: C.action,
                        }}
                      />
                    )}
                  </Pressable>
                );
              })}
              <Pressable
                onPress={destinationPressHandler(Platform.OS, () =>
                  router.push("/live"),
                )}
                {...destinationAccessibilityProps(Platform.OS, "/live")}
                accessibilityLabel={t("shell.openLiveNow")}
                {...(Platform.OS === "web"
                  ? {}
                  : controlAccessibilityProps({
                      selected: selectedSection === "live",
                    }))}
                {...{
                  "aria-current":
                    selectedSection === "live" ? "page" : undefined,
                }}
                style={({
                  focused,
                }: {
                  pressed: boolean;
                  focused?: boolean;
                }) => [
                  {
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 15,
                    paddingVertical: 14,
                    paddingHorizontal: 15,
                    minHeight: 44,
                    borderRadius: 12,
                    backgroundColor:
                      selectedSection === "live" ? C.soft : "transparent",
                  },
                  controlFocusStyle(focused === true, Platform.OS),
                ]}
              >
                <Icon
                  name="radio-outline"
                  color={selectedSection === "live" ? C.action : C.muted}
                />
                <T
                  style={{
                    fontSize: 13,
                    fontWeight: selectedSection === "live" ? "700" : "500",
                    color: selectedSection === "live" ? C.action : C.ink,
                  }}
                >
                  {t("shell.liveNow")}
                </T>
                <View
                  style={{
                    width: 6,
                    height: 6,
                    backgroundColor:
                      selectedSection === "live" ? C.action : C.coral,
                    borderRadius: 3,
                    marginLeft: "auto",
                  }}
                />
              </Pressable>
            </View>
            <Button
              title={t("common.shareAMoment")}
              icon="add"
              onPress={() => requireAuth(() => router.push("/create"))}
              style={{ marginTop: SPACE[32] }}
            />
            <View
              style={{
                marginTop: "auto",
                paddingTop: SPACE[32],
                gap: SPACE[16],
              }}
            >
              <View style={s.divider} />
              <T variant="meta" style={{ color: C.secondary }}>
                {t("shell.lessScrollingMoreBelonging")}
              </T>
              <View style={[s.row, { gap: 7 }]}>
                <Logo size={17} color="#A8ADA1" />
                <T variant="meta" style={{ color: C.secondary }}>
                  {t("shell.n2026Circles")}
                </T>
              </View>
            </View>
          </ScrollView>
        )}
        <View
          testID="app-shell-main"
          ref={mainRef}
          role="main"
          nativeID={APP_SHELL_MAIN_ID}
          tabIndex={-1}
          aria-label={screenTitle}
          style={{
            flex: 1,
            minWidth: 0,
            minHeight: 0,
            // Focus lands here from the skip link; it is not a control, so no focus ring.
            outlineWidth: 0,
          }}
        >
          {scroll ? (
            <ScrollView
              showsHorizontalScrollIndicator={false}
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="on-drag"
              automaticallyAdjustKeyboardInsets
              contentContainerStyle={{
                padding: gutter,
                paddingBottom: Math.max(32, insets.bottom + 16),
                width: "100%",
                maxWidth: 760,
                alignSelf: "center",
              }}
            >
              <ShellBackControlContext.Provider value={showShellBack}>
                {children}
              </ShellBackControlContext.Provider>
            </ScrollView>
          ) : (
            <View
              style={{
                flex: 1,
                width: "100%",
                maxWidth: 760,
                alignSelf: "center",
              }}
            >
              <ShellBackControlContext.Provider value={showShellBack}>
                {children}
              </ShellBackControlContext.Provider>
            </View>
          )}
        </View>
        {layout.showSidebar && sidebar && (
          <ScrollView
            testID="app-shell-community-sidebar"
            role="complementary"
            aria-label={t("shell.findYourCircles")}
            showsHorizontalScrollIndicator={false}
            style={{
              width: 296,
              maxWidth: 296,
              borderLeftWidth: 1,
              borderLeftColor: C.border,
            }}
            showsVerticalScrollIndicator={false}
            contentContainerStyle={{
              paddingHorizontal: 24,
              paddingTop: 30,
              paddingBottom: Math.max(30, insets.bottom + 16),
            }}
          >
            <CommunitySidebar />
          </ScrollView>
        )}
      </View>
    </View>
  );
}
type SidebarJoinError = {
  scope: Batch1OperationScope;
  message: string;
};

type SidebarCircle = {
  id: number;
  name: string;
  image: string;
  memberCount: number;
  category: string;
  privacy: "public" | "private";
  joined?: boolean;
  role?: string | null;
};

function SidebarCircleRow({
  accountId,
  circle,
  onOpen,
  requireAuth,
  notify,
}: {
  accountId: number | null;
  circle: SidebarCircle;
  onOpen: () => void;
  requireAuth: (action: () => void) => void;
  notify: (message: string, tone?: StatusTone) => void;
}) {
  const { utils, join } = useSidebarCircleRowData();
  const mountedRef = useRef(false);
  const scopeRef = useRef<Batch1OperationScope | null>(null);
  const [operationInstance] = useState(() => createBatch1OperationInstance());
  const [joinGuard] = useState(() => createBatch1OperationGuard());
  const [pendingJoinScope, setPendingJoinScope] =
    useState<Batch1OperationScope | null>(null);
  const [joinError, setJoinError] = useState<SidebarJoinError | null>(null);
  const identity = React.useMemo(
    () => operationInstance.createIdentity(accountId, `circle:${circle.id}`),
    [accountId, circle.id, operationInstance],
  );

  useEffect(() => {
    mountedRef.current = true;
    const scope = operationInstance.activate(identity);
    scopeRef.current = scope;
    return () => {
      mountedRef.current = false;
      operationInstance.deactivate(scope);
      if (scopeRef.current?.instanceId === scope?.instanceId) {
        scopeRef.current = null;
      }
    };
  }, [identity, operationInstance]);

  function scopeIsCurrent(scope: Batch1OperationScope): boolean {
    return mountedRef.current && operationInstance.isCurrent(scope);
  }

  function requestJoin() {
    const startJoin = () => {
      const scope = scopeRef.current;
      if (!scope) return;

      void joinGuard.run(scope, async () => {
        setPendingJoinScope(scope);
        setJoinError((current) =>
          current &&
          batch1OperationKey(current.scope) === batch1OperationKey(scope)
            ? null
            : current,
        );
        try {
          const result = await join.mutateAsync({ circleId: circle.id });
          if (!scopeIsCurrent(scope)) return;
          void invalidateCircleDirectories(utils);
          notify(
            result.role === "pending"
              ? t("shell.yourRequestIsWithTheCircle")
              : t("shell.youreALittleCloserCircleJoined"),
            "success",
          );
        } catch {
          if (!scopeIsCurrent(scope)) return;
          const message =
            circle.privacy === "private"
              ? t("shell.couldntRequestToJoinCheckYour", { name: circle.name })
              : t("shell.couldntJoinCheckYourConnectionAnd", {
                  name: circle.name,
                });
          setJoinError({ scope, message });
          notify(message, "error");
        } finally {
          if (!scopeIsCurrent(scope)) return;
          setPendingJoinScope((current) =>
            current && batch1OperationKey(current) === batch1OperationKey(scope)
              ? null
              : current,
          );
        }
      });
    };

    requireAuth(startJoin);
  }

  const isJoining =
    pendingJoinScope !== null &&
    batch1OperationIdentityMatches(pendingJoinScope, identity);
  const visibleJoinError =
    joinError && batch1OperationIdentityMatches(joinError.scope, identity)
      ? joinError.message
      : null;
  const requested = circle.role === "pending";
  const actionLabel = circle.joined
    ? t("common.open", { name: circle.name })
    : requested
      ? t("shell.membershipRequestedFor", { name: circle.name })
      : circle.privacy === "private"
        ? t("shell.requestToJoin", { name: circle.name })
        : t("shell.join2", { name: circle.name });

  return (
    <View testID="sidebar-circle-row" style={{ gap: SPACE[8] }}>
      <View style={{ gap: SPACE[8] }}>
        <Pressable
          onPress={destinationPressHandler(Platform.OS, onOpen)}
          {...destinationAccessibilityProps(
            Platform.OS,
            `/circle/${circle.id}`,
          )}
          accessibilityLabel={t("common.open", { name: circle.name })}
          style={[
            s.row,
            {
              width: "100%",
              minWidth: 0,
              minHeight: 46,
              gap: SPACE[10],
              alignItems: "flex-start",
            },
          ]}
        >
          <Image
            source={{ uri: circle.image }}
            accessible={false}
            style={{ width: 46, height: 46, borderRadius: 13 }}
            contentFit="cover"
          />
          <View style={{ flex: 1, minWidth: 0, gap: SPACE[2] }}>
            <T variant="bodyStrong" style={{ maxWidth: "100%" }}>
              {circle.name}
            </T>
            <T variant="meta" style={{ color: C.secondary }}>
              {circle.memberCount} {countNoun(circle.memberCount, "member")} ·{" "}
              {circleCategoryLabel(circle.category)}
            </T>
          </View>
        </Pressable>
        <Button
          title={
            circle.joined
              ? t("shell.open2")
              : requested
                ? t("common.requested")
                : t("shell.join")
          }
          accessibilityLabel={actionLabel}
          secondary={circle.joined || requested}
          loading={isJoining}
          disabled={requested}
          onPress={circle.joined ? onOpen : requestJoin}
          href={circle.joined ? `/circle/${circle.id}` : undefined}
          style={{
            minWidth: 48,
            alignSelf: "flex-end",
            borderRadius: 7,
            paddingHorizontal: SPACE[12],
            paddingVertical: SPACE[10],
          }}
        />
      </View>
      {visibleJoinError && (
        <T
          accessibilityLiveRegion="polite"
          style={{ color: C.secondary, fontSize: 12, lineHeight: 18 }}
        >
          {visibleJoinError}
        </T>
      )}
    </View>
  );
}

export function CommunitySidebar() {
  const router = useRouter();
  const { circles } = useCommunitySidebarData();
  const { user, requireAuth, notify } = useCircles();
  const accountId = user?.id ?? null;
  const recommendedCircles = circles.data ?? [];

  return (
    <View style={{ gap: 27 }}>
      <View style={{ gap: 16 }}>
        <View style={s.between}>
          <T style={{ fontSize: 16, fontWeight: "700", letterSpacing: -0.3 }}>
            {t("shell.findYourCircles")}
          </T>
          <Icon name="sparkles-outline" size={18} color={C.coral} />
        </View>
        <T style={{ color: C.muted, fontSize: 12, lineHeight: 19 }}>
          {t("shell.smallCommunitiesBigConnections")}
        </T>
        {circles.isLoading ? (
          <T
            testID="sidebar-circles-loading"
            style={{ color: C.secondary, fontSize: 12, lineHeight: 18 }}
          >
            {t("shell.loadingCircleRecommendations")}
          </T>
        ) : circles.isError ? (
          <View testID="sidebar-circles-error" style={{ gap: 10 }}>
            <StatusMessage
              message={t("shell.weCouldntLoadCircleRecommendationsCheck")}
              tone="error"
            />
            <Button
              title={t("common.tryAgain")}
              secondary
              onPress={() => {
                void circles.refetch();
              }}
              style={{ alignSelf: "flex-start" }}
            />
          </View>
        ) : recommendedCircles.length === 0 ? (
          <T
            testID="sidebar-circles-empty"
            style={{ color: C.secondary, fontSize: 12, lineHeight: 18 }}
          >
            {t("shell.noCircleRecommendationsRightNow")}
          </T>
        ) : (
          recommendedCircles
            .slice(0, 3)
            .map((circle) => (
              <SidebarCircleRow
                key={`${accountId ?? "anonymous"}:${circle.id}`}
                accountId={accountId}
                circle={circle}
                onOpen={() => router.push(`/circle/${circle.id}`)}
                requireAuth={requireAuth}
                notify={notify}
              />
            ))
        )}
        <Pressable
          {...destinationAccessibilityProps(Platform.OS, "/circles")}
          accessibilityLabel={t("shell.exploreAllCircles")}
          onPress={destinationPressHandler(Platform.OS, () =>
            router.push("/circles"),
          )}
          style={{ minHeight: 44, justifyContent: "center" }}
        >
          <T style={{ color: C.action, fontWeight: "600", fontSize: 12 }}>
            {t("shell.exploreAllCircles")}
          </T>
        </Pressable>
      </View>
      <View style={s.divider} />
      <View
        style={{
          borderRadius: 17,
          backgroundColor: C.sage,
          padding: 19,
          overflow: "hidden",
          gap: 12,
        }}
      >
        <View
          style={{
            alignSelf: "flex-start",
            backgroundColor: "#FAFCF7",
            borderRadius: 8,
            padding: 8,
          }}
        >
          <Icon name="leaf-outline" color={C.green} size={21} />
        </View>
        <T
          style={{
            fontSize: 20,
            fontWeight: "700",
            lineHeight: 26,
            letterSpacing: -0.6,
          }}
        >
          {t("shell.goodThingsStartWithACircle")}
        </T>
        <T style={{ color: C.secondary, fontSize: 12, lineHeight: 19 }}>
          {t("shell.aSpaceForYourPeopleYour")}
        </T>
        <Button
          title={t("shell.makeItYours")}
          secondary
          icon="add"
          onPress={() => requireAuth(() => router.push("/create?mode=circle"))}
          style={{
            backgroundColor: "transparent",
            borderColor: "#BAC6B3",
            borderRadius: 10,
            paddingVertical: 10,
          }}
        />
      </View>
      <View style={{ gap: 13 }}>
        <T style={s.eyebrow}>{t("shell.theCirclesWay")}</T>
        <T style={{ color: C.muted, fontSize: 12, lineHeight: 20 }}>
          {t("shell.beYourselfBeKindMakeRoom")}
        </T>
        <Image
          accessible={false}
          source={{ uri: displayUri(photo.coffee) }}
          style={{ height: 118, width: "100%", borderRadius: 13 }}
          contentFit="cover"
        />
        <T style={{ color: C.secondary, fontSize: 12, lineHeight: 18 }}>
          {t("shell.communityPreviewExampleCreatorProfilesAnd")}
        </T>
      </View>
    </View>
  );
}

function subscribeToPlatform() {
  return () => {};
}
function getShortcutLabel() {
  return searchShortcutLabel(
    typeof navigator === "undefined" ? "" : navigator.platform,
  );
}

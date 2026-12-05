/** RN Web renders href-bearing Pressables as anchors. Preserve browser modifier/new-tab defaults. */
export function destinationAccessibilityProps(platform: string, href: string) {
  return platform === "web"
    ? { accessibilityRole: "link" as const, href }
    : { accessibilityRole: "button" as const };
}
export function destinationPressHandler(
  platform: string,
  navigate: () => void,
) {
  return (event?: {
    preventDefault?: () => void;
    defaultPrevented?: boolean;
    nativeEvent?: unknown;
    button?: number;
    ctrlKey?: boolean;
    metaKey?: boolean;
    altKey?: boolean;
    shiftKey?: boolean;
  }) => {
    if (platform === "web" && event) {
      const e =
        event.nativeEvent && typeof event.nativeEvent === "object"
          ? event.nativeEvent
          : event;
      const button = "button" in e ? e.button : undefined;
      const modified = ["ctrlKey", "metaKey", "altKey", "shiftKey"].some(
        (key) => Reflect.get(e, key) === true,
      );
      if (
        event.defaultPrevented ||
        (typeof button === "number" && button !== 0) ||
        modified
      )
        return;
      event.preventDefault?.();
    }
    navigate();
  };
}

export type AppNavigationSection =
  "home" | "discover" | "circles" | "updates" | "messages" | "profile" | "live";

export function normalizedPathname(
  pathname: string | null | undefined,
): string {
  const withoutQueryOrHash = pathname?.trim().split(/[?#]/, 1)[0] || "/";
  const withLeadingSlash = withoutQueryOrHash.startsWith("/")
    ? withoutQueryOrHash
    : `/${withoutQueryOrHash}`;

  return withLeadingSlash.length > 1
    ? withLeadingSlash.replace(/\/+$/, "")
    : withLeadingSlash;
}

function matchesRoute(pathname: string, route: string): boolean {
  return pathname === route || pathname.startsWith(`${route}/`);
}

/**
 * Resolves paths that belong to a visible AppShell navigation section. Routes
 * without a matching wide-rail destination intentionally return null.
 *
 * `/person/:id` is somebody's public profile. It only belongs to your own
 * Profile section when the id is the signed-in viewer; another person's profile
 * must not highlight "You"/"Profile".
 */
export function resolveAppNavigationSection(
  pathname: string | null | undefined,
  viewerId?: number | null,
): AppNavigationSection | null {
  const path = normalizedPathname(pathname);

  if (matchesRoute(path, "/person")) {
    const personId = path.slice("/person/".length).split("/", 1)[0];
    return viewerId != null && personId === String(viewerId) ? "profile" : null;
  }

  if (path === "/") return "home";
  if (matchesRoute(path, "/discover")) return "discover";
  if (matchesRoute(path, "/circles") || matchesRoute(path, "/circle")) {
    return "circles";
  }
  if (matchesRoute(path, "/updates")) return "updates";
  if (matchesRoute(path, "/messages") || matchesRoute(path, "/chat")) {
    return "messages";
  }
  if (matchesRoute(path, "/profile") || matchesRoute(path, "/account")) {
    return "profile";
  }
  if (matchesRoute(path, "/live")) return "live";

  return null;
}

/**
 * Routes that are reached from the shell but are not one of the four bottom tabs.
 *
 * On a narrow layout these render without the tab bar (there is no tab to select), so without a
 * back control there is no way out: Messages is opened from the header shortcut and Live from the
 * home filter rail, and both used to strand the person. The shell header shows a back control for
 * exactly these routes when the layout is narrow.
 */
const SHELL_ESCAPE_ROUTES = [
  "/messages",
  "/chat",
  "/live",
  "/updates",
  "/circle",
  "/person",
  "/create",
  "/moderation",
  "/account",
] as const;

/** True when a narrow-layout screen needs an explicit way back to the tabbed shell. */
export function needsShellBackControl(
  pathname: string | null | undefined,
): boolean {
  const path = normalizedPathname(pathname);
  return SHELL_ESCAPE_ROUTES.some((route) => matchesRoute(path, route));
}

/**
 * Where the shell back control goes when there is no history to pop (a deep link or a reload).
 * Each pushed route falls back to the screen that would normally have opened it.
 */
export function shellBackFallback(pathname: string | null | undefined): string {
  const path = normalizedPathname(pathname);
  if (matchesRoute(path, "/account")) return "/profile";
  if (matchesRoute(path, "/chat")) return "/messages";
  if (matchesRoute(path, "/updates") && path !== "/updates") return "/updates";
  if (matchesRoute(path, "/live") && path !== "/live") return "/live";
  if (matchesRoute(path, "/circle")) return "/circles";
  if (matchesRoute(path, "/person")) return "/discover";
  if (matchesRoute(path, "/moderation")) {
    const circleId = path.slice("/moderation/".length).split("/", 1)[0];
    return /^[1-9]\d*$/.test(circleId) ? `/circle/${circleId}` : "/circles";
  }
  return "/";
}

export type ShellHeaderAction = "search" | "messages" | "updates";

const HEADER_ACTION_ORDER: readonly ShellHeaderAction[] = [
  "search",
  "messages",
  "updates",
];

/**
 * Which shortcut buttons the narrow shell header shows, in display order.
 *
 * Tab roots have room for the wordmark plus every shortcut. Pushed screens spend that room on a
 * back control and the screen title instead, so they keep at most two shortcuts and never wrap
 * onto a second row. A shortcut to the section you are already in is the first to go (no
 * Messages button inside a chat), then Search, which stays one tap away on the Discover tab.
 */
export function shellHeaderActions({
  pushed,
  signedIn,
  section,
}: {
  pushed: boolean;
  signedIn: boolean;
  section: AppNavigationSection | null;
}): ShellHeaderAction[] {
  const available = HEADER_ACTION_ORDER.filter(
    (action) => action !== "updates" || signedIn,
  );
  if (!pushed) return available;
  const kept = (["messages", "updates", "search"] as const)
    .filter((action) => available.includes(action) && action !== section)
    .slice(0, 2);
  return HEADER_ACTION_ORDER.filter((action) => kept.includes(action));
}

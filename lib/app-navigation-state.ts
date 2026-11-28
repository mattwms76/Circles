export type AppNavigationSection =
  "home" | "discover" | "circles" | "updates" | "messages" | "profile" | "live";

function normalizedPathname(pathname: string | null | undefined): string {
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
 */
export function resolveAppNavigationSection(
  pathname: string | null | undefined,
): AppNavigationSection | null {
  const path = normalizedPathname(pathname);

  if (path === "/") return "home";
  if (matchesRoute(path, "/discover")) return "discover";
  if (matchesRoute(path, "/circles") || matchesRoute(path, "/circle")) {
    return "circles";
  }
  if (matchesRoute(path, "/updates")) return "updates";
  if (matchesRoute(path, "/messages") || matchesRoute(path, "/chat")) {
    return "messages";
  }
  if (
    matchesRoute(path, "/profile") ||
    matchesRoute(path, "/person") ||
    matchesRoute(path, "/account/email") ||
    matchesRoute(path, "/account/security")
  ) {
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
] as const;

/** True when a narrow-layout screen needs an explicit way back to the tabbed shell. */
export function needsShellBackControl(
  pathname: string | null | undefined,
): boolean {
  const path = normalizedPathname(pathname);
  return SHELL_ESCAPE_ROUTES.some((route) => matchesRoute(path, route));
}

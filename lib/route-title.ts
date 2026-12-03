import { t, type PlainMessageKey } from "./i18n";
const routeTitleKeys: Record<string, PlainMessageKey> = {
  "/": "shell.home",
  "/discover": "shell.discover",
  "/circles": "shell.circles2",
  "/messages": "common.messages",
  "/profile": "common.yourProfile",
  "/account/email": "shell.connectEmailSignIn",
  "/account/confirmed": "shell.emailConfirmation",
  "/create": "common.shareAMoment",
  "/live": "shell.liveConversations",
  "/oauth/callback": "shell.secureSignIn",
  "/onboarding": "shell.yourInterests",
  "/updates": "shell.updates",
  "/updates/preferences": "shell.updatePreferences",
  "/dev/theme-lab": "shell.themeLab",
};

export function routeTitle(pathname: string): string {
  const path = pathname.replace(/\/$/, "") || "/";
  const key = routeTitleKeys[path];
  if (key) return t(key);
  if (path.startsWith("/circle/")) return t("common.circle");
  if (path.startsWith("/person/")) return t("common.profile");
  if (path.startsWith("/chat/")) return t("shell.conversation");
  if (path.startsWith("/live/")) return t("shell.liveConversation");
  if (path.startsWith("/moderation/")) return t("shell.circleReports");
  if (path.startsWith("/updates/")) return t("shell.updateDetails");
  return t("shell.pageNotFound");
}

export function documentTitle(title: string): string {
  const bounded = title.trim().slice(0, 120);
  return bounded ? `${bounded} · Circles` : "Circles";
}

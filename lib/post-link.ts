import { t } from "./i18n";

const DEFAULT_APP_LINK_HOST = "vibie.social";

/** The link a shared moment points at: its web permalink, or the app scheme when links are disabled. */
export function postShareUrl(
  postId: number,
  hostSetting: string | undefined = process.env.EXPO_PUBLIC_APP_LINK_HOST,
): string {
  const host = (hostSetting ?? DEFAULT_APP_LINK_HOST).trim().toLowerCase();
  return host ? `https://${host}/post/${postId}` : `circles://post/${postId}`;
}

/** The text handed to the system share sheet. Never an internal media path. */
export function postShareMessage(
  authorName: string,
  text: string,
  postId: number,
  hostSetting?: string,
): string {
  const excerpt = text.trim().slice(0, 140);
  const lead = excerpt
    ? t("feed.shareLead", { name: authorName, excerpt })
    : authorName;
  return `${lead}\n${postShareUrl(postId, hostSetting)}`;
}

/** Where a shared circle points: its web page, or the app scheme when links are disabled. */
export function circleShareUrl(
  circleId: number,
  hostSetting: string | undefined = process.env.EXPO_PUBLIC_APP_LINK_HOST,
): string {
  const host = (hostSetting ?? DEFAULT_APP_LINK_HOST).trim().toLowerCase();
  return host
    ? `https://${host}/circle/${circleId}`
    : `circles://circle/${circleId}`;
}

export function circleShareMessage(
  circleName: string,
  circleId: number,
  hostSetting?: string,
): string {
  return `${t("circle.shareInvite", { name: circleName })}\n${circleShareUrl(circleId, hostSetting)}`;
}

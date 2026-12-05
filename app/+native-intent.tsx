import {
  circleInvitePath,
  isCircleInviteToken,
} from "../shared/circle-invites";

/** Expo Router owns every other URL, including the exact Google callback URI. */
export function redirectSystemPath({
  path,
}: {
  path: string;
  initial: boolean;
}): string {
  try {
    const url = new URL(path);
    if (url.protocol !== "circles:" || url.hostname !== "invite") return path;
    const token = url.pathname.slice(1);
    if (
      url.username ||
      url.password ||
      url.port ||
      url.search ||
      url.hash ||
      !isCircleInviteToken(token)
    )
      return "/invite/unavailable";
    return circleInvitePath(token);
  } catch {
    return path;
  }
}

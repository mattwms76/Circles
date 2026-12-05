import type { Circle, Post } from "../shared/social";
import { t } from "./i18n";

export const D4_PEOPLE_PREVIEW_COUNT = 4;
export const D4_CAPTION_PREVIEW_LINES = 4;
export const D4_RESPONSE_PREVIEW_COUNT = 3;
export const D4_RESPONSE_PREVIEW_LINES = 3;

/** Compare actual unclamped/clamped geometry, never a character-count guess. */
export function d4CaptionOverflows(
  fullHeight: number,
  previewHeight: number,
): boolean {
  return previewHeight > 0 && fullHeight > previewHeight + 1;
}

export function d4CircleAction(
  circle: Pick<Circle, "privacy" | "role" | "joined">,
): string {
  if (circle.role === "pending") return t("common.requested");
  if (circle.joined) return t("circle.yourCircle");
  return circle.privacy === "private"
    ? t("circle.requestToJoin")
    : t("common.joinCircle");
}

/** Attribution/media only comes from ordinary authorized, same-circle Post DTOs. */
export function d4PromptMoments(
  circleId: number,
  responses: readonly { id: number }[],
  moments: readonly Post[],
): Post[] {
  const byId = new Map(
    moments
      .filter((post) => post.circleId === circleId)
      .map((post) => [post.id, post]),
  );
  return responses.flatMap((response) => {
    const post = byId.get(response.id);
    return post ? [post] : [];
  });
}

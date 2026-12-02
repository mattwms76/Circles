/**
 * Split from server/social-service.ts (13 Nov 2026 refactor).
 * social-service.ts remains the public entry point and re-exports this
 * module's public API; behaviour is unchanged.
 */
import { and, eq } from "drizzle-orm";

import { TRPCError } from "@trpc/server";
import { circles, posts } from "../drizzle/schema";
import {
  type CircleHome,
  type CircleHomePinInput,
  type CircleHomeTextInput,
} from "../shared/circle-home";
import type { Post } from "../shared/social";
import { apiError } from "./api-error";
import type { LockedManagedUpload, SocialTransaction } from "./social-core";
import {
  assertMediaOwnership,
  canModerateCircle,
  canReadCircleContent,
  lockCircleAccessForProtectedMutation,
  lockCircleAccessForProtectedRead,
  postOutputWithDb,
  requireDb,
  toIso,
} from "./social-core";

import {
  normalizeCircleHomeId,
  normalizeCircleHomePinInput,
  normalizeCircleHomeTextInput,
} from "./social-circles-core";

async function circleHomeOutputWithDb(
  db: SocialTransaction,
  viewerId: number | null,
  circleId: number,
): Promise<CircleHome> {
  const { circle, role } = await lockCircleAccessForProtectedRead(
    db,
    viewerId,
    circleId,
  );
  if (!canReadCircleContent(circle.privacy, role)) {
    apiError(
      "FORBIDDEN",
      "You must be an approved member to access this private circle",
    );
  }

  let pinnedPost: Post | null = null;
  if (circle.pinnedPostId) {
    // Bind the target lookup to this circle before mapping. This safely hides legacy/corrupt
    // foreign metadata even before the FK has been validated against historic rows.
    const pinnedRows = await db
      .select({ id: posts.id, circleId: posts.circleId })
      .from(posts)
      .where(
        and(eq(posts.id, circle.pinnedPostId), eq(posts.circleId, circle.id)),
      )
      .limit(1);
    if (pinnedRows[0]?.circleId === circle.id) {
      try {
        pinnedPost = await postOutputWithDb(db, pinnedRows[0].id, viewerId);
      } catch (error) {
        // A post deletion may commit between the verified lookup and DTO mapper on a read path.
        // The FK clears metadata; meanwhile, omit the no-longer-current pinned item safely.
        if (!(error instanceof TRPCError) || error.code !== "NOT_FOUND")
          throw error;
      }
    }
  }

  return {
    circleId: circle.id,
    viewerId,
    welcomeMessage: circle.welcomeMessage,
    rules: [...circle.rules],
    pinnedPost,
    canManage: canModerateCircle(role),
    updatedAt: toIso(circle.updatedAt),
  };
}

export async function getCircleHome(
  viewerId: number | null,
  circleId: number,
): Promise<CircleHome> {
  const normalizedCircleId = normalizeCircleHomeId(circleId);
  const db = await requireDb();
  // Keep the visibility decision, pinned-target verification, and display mapping on the runtime
  // role connection without materializing a social profile or mutating home metadata.
  return db.transaction((tx) =>
    circleHomeOutputWithDb(tx, viewerId, normalizedCircleId),
  );
}

export async function updateCircleHome(
  userId: number,
  input: CircleHomeTextInput,
): Promise<{ success: true }> {
  const normalized = normalizeCircleHomeTextInput(input);
  const db = await requireDb();
  await db.transaction(async (tx) => {
    const { circle, role } = await lockCircleAccessForProtectedMutation(
      tx,
      userId,
      normalized.circleId,
    );
    if (!canModerateCircle(role)) {
      apiError(
        "FORBIDDEN",
        "Only a circle owner or moderator may manage circle home content",
      );
    }
    const sameRules =
      circle.rules.length === normalized.rules.length &&
      circle.rules.every((rule, index) => rule === normalized.rules[index]);
    if (circle.welcomeMessage === normalized.welcomeMessage && sameRules)
      return;
    await tx
      .update(circles)
      .set({
        welcomeMessage: normalized.welcomeMessage,
        rules: normalized.rules,
        updatedAt: new Date(),
      })
      .where(eq(circles.id, normalized.circleId));
  });
  return { success: true };
}

export async function setCirclePinnedPost(
  userId: number,
  input: CircleHomePinInput,
): Promise<{ success: true }> {
  const normalized = normalizeCircleHomePinInput(input);
  const db = await requireDb();
  await db.transaction(async (tx) => {
    const { circle, role } = await lockCircleAccessForProtectedMutation(
      tx,
      userId,
      normalized.circleId,
    );
    if (!canModerateCircle(role)) {
      apiError(
        "FORBIDDEN",
        "Only a circle owner or moderator may manage circle home content",
      );
    }

    if (normalized.postId !== null) {
      // The existing parent-row lock serializes this target read with deletePost's circle lock.
      const postRows = await tx
        .select({ id: posts.id, circleId: posts.circleId })
        .from(posts)
        .where(
          and(eq(posts.id, normalized.postId), eq(posts.circleId, circle.id)),
        )
        .limit(1);
      const post = postRows[0];
      // The predicate suppresses foreign posts; retain this defensive check for non-SQL mocks.
      if (!post || post.circleId !== circle.id) {
        apiError("NOT_FOUND", "Post is unavailable for this circle");
      }
    }

    if (circle.pinnedPostId === normalized.postId) return;
    await tx
      .update(circles)
      .set({ pinnedPostId: normalized.postId, updatedAt: new Date() })
      .where(eq(circles.id, normalized.circleId));
  });
  return { success: true };
}

const CIRCLE_COVER_IMAGE_MIME_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
]);

export function isCircleCoverImageMime(mimeType: string): boolean {
  return CIRCLE_COVER_IMAGE_MIME_TYPES.has(mimeType);
}

export async function assertCircleCoverImageOwnership(
  db: SocialTransaction,
  userId: number,
  media?: string,
): Promise<LockedManagedUpload | undefined> {
  const upload = await assertMediaOwnership(db, userId, media);
  // Starter assets are an explicit trusted allowlist and have no socialUploads metadata row.
  if (!upload) return;
  if (!isCircleCoverImageMime(upload.mimeType)) {
    apiError(
      "BAD_REQUEST",
      "A circle cover must be a JPEG, PNG, or WEBP image",
    );
  }
  return upload;
}

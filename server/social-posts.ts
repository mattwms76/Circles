/**
 * Split from server/social-service.ts (13 Nov 2026 refactor).
 * social-service.ts remains the public entry point and re-exports this
 * module's public API; behaviour is unchanged.
 */
import { and, eq, gte, isNull, sql } from "drizzle-orm";
import {
  enqueueMediaDeletion,
  type MediaDeletionReason,
} from "./media-deletion";
import { createHash } from "node:crypto";
import { TRPCError } from "@trpc/server";
import {
  managedSocialMediaKeyFromUrl,
  managedSocialMediaUrlForKey,
} from "../shared/media";
import {
  bookmarks,
  posts,
  reactions,
  reports,
  socialUploads,
} from "../drizzle/schema";
import { postShares, safetyReports } from "../drizzle/safety-schema";
import { POST_MEDIA_ALT_MAX_LENGTH, savePostMediaAlt } from "./post-media-alts";
import { moderationCases } from "../drizzle/moderation-schema";
import {
  postPublishReceiptInsertProjection,
  postPublishReceipts,
} from "../drizzle/post-publish-receipt-schema";
import type { Post } from "../shared/social";
import { getPostPublicationStatus as getDatabasePostPublicationStatus } from "./_core/database-contracts";
import { hasMediaUploadAttachment } from "./media-upload-attachments";
import {
  recordSocialUploadMetadata,
  type SocialUploadReservation,
} from "./media-upload-budget";
import { recordModerationReport } from "./moderation-events";
import { attachCirclePromptResponse } from "./circle-prompt";
import { attachPostExtraMedia, loadPostExtraMedia } from "./post-extra-media";
import { circleRowOrThrow } from "./social-circles";
import { lockPostRemovalCases, loadTakedownHold } from "./removed-content-hold";
import {
  canReadCircleContent,
  membershipRoleWithDb,
  postRowOrThrow,
  requireDb,
  lockCircleAccessForProtectedRead,
  postOutputWithDb,
  assertMediaOwnership,
  isApprovedCircleRole,
  lockCircleAccessForProtectedMutation,
  ensureProfileWithDb,
  assertPostAccessForProtectedMutation,
  canModerateCircle,
  SOCIAL_MEDIA_FRAME_OVERHEAD,
} from "./social-core";
import type {
  Database,
  SocialTransaction,
  CircleRole,
  LockedManagedUpload,
} from "./social-core";
import {
  assertCircleInViewerSpace,
  assertContentInViewerSpace,
  assertUserVisibleToViewer,
  viewerAgeBand,
} from "./age-space";
import { upsertSafetyReport } from "./safety-reports";
import { softDeleteContent } from "./content-removal";
import { MAX_VIDEO_POSTER_BYTES } from "../shared/limits";
import {
  attachPostVideoPoster,
  loadPostVideoPoster,
} from "./post-video-posters";
import { apiError } from "./api-error";
import { pgErrorCode } from "./db-errors";
import { assertCircleActivityAllowed } from "./circle-pause";

const POST_PUBLISH_OPERATION_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{15,95}$/;

type PostPublishInput = {
  text: string;
  media?: string;
  mediaType: "text" | "photo" | "video";
  circleId?: number;
  /** Optional during rollout; supplied IDs make a publication attempt durable and exact. */
  clientPublishId?: string;
  /** A managed image upload shown before a video post plays (prepared migration 0058). */
  mediaPoster?: string;
  /** Extra photos after the primary media (migration 0077). Videos cannot carry extras. */
  mediaExtras?: string[];
  /** The post answers the circle's active prompt; only then is it listed as a response. */
  promptResponse?: boolean;
};

export function postPublicationPayloadHash(
  input: Pick<
    PostPublishInput,
    "text" | "media" | "mediaType" | "circleId" | "mediaPoster" | "mediaExtras"
  >,
): string {
  const mediaPoster = input.mediaPoster?.trim() || null;
  const mediaExtras = (input.mediaExtras ?? [])
    .map((url) => url.trim())
    .filter(Boolean);
  return createHash("sha256")
    .update(
      JSON.stringify({
        text: input.text.trim(),
        media: input.media?.trim() || null,
        mediaType: input.mediaType,
        circleId: input.circleId ?? null,
        // Only present when a poster was sent, so receipts written before posters keep their hash.
        ...(mediaPoster ? { mediaPoster } : {}),
        ...(mediaExtras.length ? { mediaExtras } : {}),
      }),
    )
    .digest("hex");
}

function assertPostPublishOperationId(value: string | undefined): void {
  if (value === undefined) return;
  if (!POST_PUBLISH_OPERATION_ID.test(value)) {
    apiError("BAD_REQUEST", "Invalid publication operation identifier");
  }
}

function isMissingPostPublishReceiptSchema(error: unknown): boolean {
  const code = pgErrorCode(error);
  return code === "42P01" || code === "3F000";
}

export type PostPublicationStatus = { ready: boolean };

export async function getPostPublicationStatus(): Promise<PostPublicationStatus> {
  return getDatabasePostPublicationStatus();
}

async function assertCircleContentAccess(
  db: Database | SocialTransaction,
  userId: number | null,
  circleId: number,
) {
  const circle = await circleRowOrThrow(db, circleId);
  await assertCircleInViewerSpace(db, userId, circle);
  const role = await membershipRoleWithDb(db, userId, circleId);
  if (!canReadCircleContent(circle.privacy, role)) {
    apiError(
      "FORBIDDEN",
      "You must be an approved member to access this private circle",
    );
  }
  return { circle, role };
}

export async function assertPostAccess(
  db: Database | SocialTransaction,
  userId: number | null,
  postId: number,
) {
  const post = await postRowOrThrow(db, postId);
  await assertUserVisibleToViewer(db, userId, post.authorId, "Post not found");
  await assertContentInViewerSpace(db, userId, post, "Post not found");
  if (!post.circleId)
    return { post, circle: null, role: null as CircleRole | null };
  const { circle, role } = await assertCircleContentAccess(
    db,
    userId,
    post.circleId,
  );
  return { post, circle, role };
}

/** One post for the permalink screen. Same visibility rules as every other post read. */
export async function getPostForViewer(
  viewerId: number,
  postId: number,
): Promise<Post> {
  const db = await requireDb();
  return db.transaction(async (tx) => {
    await assertPostAccess(tx, viewerId, postId);
    return postOutputWithDb(tx, postId, viewerId);
  });
}

export async function getActivityPostTarget(
  viewerId: number,
  postId: number,
  expectedCircleId: number | null,
): Promise<Post | null> {
  const db = await requireDb();
  return db.transaction(async (tx) => {
    try {
      if (expectedCircleId === null) {
        const rows = await tx
          .select({ id: posts.id, circleId: posts.circleId })
          .from(posts)
          .where(and(eq(posts.id, postId), isNull(posts.circleId)))
          .limit(1);
        if (!rows[0] || rows[0].circleId !== null) return null;
        return await postOutputWithDb(tx, postId, viewerId);
      }

      // Lock the expected parent before the protected target lookup. This keeps a former
      // circle item from being projected after the removal transaction commits.
      const { circle, role } = await lockCircleAccessForProtectedRead(
        tx,
        viewerId,
        expectedCircleId,
      );
      if (!canReadCircleContent(circle.privacy, role)) return null;
      const rows = await tx
        .select({ id: posts.id, circleId: posts.circleId })
        .from(posts)
        .where(and(eq(posts.id, postId), eq(posts.circleId, expectedCircleId)))
        .limit(1);
      if (!rows[0] || rows[0].circleId !== expectedCircleId) return null;
      return await postOutputWithDb(tx, postId, viewerId);
    } catch (error) {
      // A deletion/revocation may win after the verified lookup. Do not sanitize operational errors.
      if (
        error instanceof TRPCError &&
        (error.code === "NOT_FOUND" || error.code === "FORBIDDEN")
      ) {
        return null;
      }
      throw error;
    }
  });
}

export async function getModerationPostTarget(
  tx: SocialTransaction,
  viewerId: number,
  postId: number,
  expectedCircleId: number,
): Promise<Post | null> {
  const rows = await tx
    .select({ id: posts.id, circleId: posts.circleId })
    .from(posts)
    .where(and(eq(posts.id, postId), eq(posts.circleId, expectedCircleId)))
    .limit(1);
  if (!rows[0] || rows[0].circleId !== expectedCircleId) return null;
  try {
    await assertPostAccess(tx, viewerId, postId);
    return await postOutputWithDb(tx, postId, viewerId);
  } catch (error) {
    if (
      error instanceof TRPCError &&
      (error.code === "NOT_FOUND" || error.code === "FORBIDDEN")
    ) {
      return null;
    }
    throw error;
  }
}

export async function claimMediaOwnership(
  db: SocialTransaction,
  upload: LockedManagedUpload | undefined,
): Promise<void> {
  if (!upload) return;
  const claimed = await db
    .update(socialUploads)
    .set({ claimedAt: new Date() })
    .where(
      and(
        eq(socialUploads.id, upload.id),
        eq(socialUploads.storageKey, upload.storageKey),
        eq(socialUploads.url, upload.url),
      ),
    )
    .returning({ id: socialUploads.id });
  if (!claimed[0]) {
    apiError("INTERNAL_SERVER_ERROR", "Unable to claim uploaded media");
  }
}

const POST_PHOTO_MIME_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
]);

async function assertPostMediaTypeOwnership(
  db: SocialTransaction,
  userId: number,
  media: string | undefined,
  mediaType: PostPublishInput["mediaType"],
): Promise<LockedManagedUpload | undefined> {
  if (!media) {
    if (mediaType !== "text") {
      apiError("BAD_REQUEST", "Photo and video posts need media");
    }
    return;
  }
  if (mediaType === "text") {
    apiError("BAD_REQUEST", "Text posts cannot include media");
  }
  const upload = await assertMediaOwnership(db, userId, media);
  if (!upload) {
    if (mediaType !== "photo") {
      apiError("BAD_REQUEST", "Starter media can only be attached as a photo");
    }
    return;
  }
  const expectedMime =
    mediaType === "video"
      ? upload.mimeType === "video/mp4"
      : POST_PHOTO_MIME_TYPES.has(upload.mimeType);
  if (!expectedMime) {
    apiError(
      "BAD_REQUEST",
      mediaType === "video"
        ? "Video posts require an MP4 upload"
        : "Photo posts require a JPEG, PNG, or WEBP upload",
    );
  }
  return upload;
}

/**
 * Validates the poster for a video post: the caller's own managed still image, small enough to
 * be a poster, distinct from the video. Locks its upload row like any other attachment.
 */
async function assertVideoPosterOwnership(
  db: SocialTransaction,
  userId: number,
  mediaPoster: string | undefined,
  mediaType: PostPublishInput["mediaType"],
  videoUpload: LockedManagedUpload | undefined,
): Promise<LockedManagedUpload | undefined> {
  if (!mediaPoster) return;
  if (mediaType !== "video" || !videoUpload) {
    apiError("BAD_REQUEST", "Only video posts can have a poster image");
  }
  if (!managedSocialMediaKeyFromUrl(mediaPoster)) {
    apiError("BAD_REQUEST", "A video poster must be a managed image upload");
  }
  if (mediaPoster === videoUpload.url) {
    apiError("BAD_REQUEST", "A video poster must be a separate image upload");
  }
  const poster = await assertMediaOwnership(db, userId, mediaPoster);
  if (!poster) {
    apiError("BAD_REQUEST", "A video poster must be a managed image upload");
  }
  if (!POST_PHOTO_MIME_TYPES.has(poster.mimeType)) {
    apiError(
      "BAD_REQUEST",
      "A video poster must be a JPEG, PNG, or WEBP image",
    );
  }
  const sized = await db
    .select({ bytes: socialUploads.bytes })
    .from(socialUploads)
    .where(eq(socialUploads.id, poster.id))
    .limit(1);
  const bytes = sized[0]?.bytes ?? 0;
  if (bytes < 1 || bytes > MAX_VIDEO_POSTER_BYTES) {
    apiError("BAD_REQUEST", "A video poster must be 1 MB or smaller");
  }
  return poster;
}

async function claimPostMediaOwnership(
  db: SocialTransaction,
  upload: LockedManagedUpload | undefined,
): Promise<void> {
  await claimMediaOwnership(db, upload);
}

export async function discardUnusedUpload(
  userId: number,
  media: string,
): Promise<{ success: true }> {
  const key = managedSocialMediaKeyFromUrl(media);
  if (!key)
    apiError("BAD_REQUEST", "Upload must be a canonical managed media URL");
  const db = await requireDb();
  await db.transaction(async (tx) => {
    const rows = await tx
      .select({
        id: socialUploads.id,
        url: socialUploads.url,
        claimedAt: socialUploads.claimedAt,
      })
      .from(socialUploads)
      .where(
        and(
          eq(socialUploads.userId, userId),
          eq(socialUploads.storageKey, key),
        ),
      )
      .limit(1)
      .for("update");
    const upload = rows[0];
    // Desired-state no-op for both missing and foreign uploads: retries succeed and callers
    // cannot distinguish another account's upload from an already discarded/nonexistent one.
    if (!upload || upload.url !== media) return;
    if (upload.claimedAt)
      apiError("CONFLICT", "A referenced upload cannot be discarded");

    if (await hasMediaUploadAttachment(tx, media)) {
      apiError("CONFLICT", "A referenced upload cannot be discarded");
    }
    await tx.delete(socialUploads).where(eq(socialUploads.id, upload.id));
    await enqueueMediaDeletion(tx, {
      storageKey: key,
      reason: "upload_discarded",
    });
  });
  return { success: true };
}

export async function createPost(
  userId: number,
  input: PostPublishInput,
): Promise<Post> {
  const db = await requireDb();
  assertPostPublishOperationId(input.clientPublishId);
  const mediaExtras = (input.mediaExtras ?? [])
    .map((url) => url.trim())
    .filter(Boolean);
  if (mediaExtras.length && input.mediaType !== "photo") {
    apiError("BAD_REQUEST", "Only photo posts can include extra images");
  }
  if (mediaExtras.length && !input.media?.trim()) {
    apiError("BAD_REQUEST", "Extra photos need a primary photo");
  }
  const normalized = {
    text: input.text.trim(),
    media: input.media?.trim() || undefined,
    mediaType: input.mediaType,
    circleId: input.circleId,
    clientPublishId: input.clientPublishId,
    mediaPoster: input.mediaPoster?.trim() || undefined,
    mediaExtras,
    promptResponse: input.promptResponse === true,
  };
  const payloadHash = normalized.clientPublishId
    ? postPublicationPayloadHash(normalized)
    : null;
  await ensureProfileWithDb(db, userId);
  let postId: number;
  try {
    postId = await db.transaction(async (tx) => {
      // Preserve the established circle-parent lock before all membership and publication writes.
      if (normalized.circleId) {
        const { circle, role } = await lockCircleAccessForProtectedMutation(
          tx,
          userId,
          normalized.circleId,
        );
        if (!isApprovedCircleRole(role)) {
          apiError(
            "FORBIDDEN",
            "Only approved members may post to this circle",
          );
        }
        assertCircleActivityAllowed(circle.paused);
      }
      const upload = await assertPostMediaTypeOwnership(
        tx,
        userId,
        normalized.media,
        normalized.mediaType,
      );
      const posterUpload = await assertVideoPosterOwnership(
        tx,
        userId,
        normalized.mediaPoster,
        normalized.mediaType,
        upload,
      );

      if (normalized.clientPublishId && payloadHash) {
        // The unique insert is the transaction-scoped operation claim. A competing request waits
        // for this transaction, then resolves the one durable receipt instead of creating a post.
        const receiptInsert = postPublishReceiptInsertProjection();
        const claimedReceipt = await tx
          .insert(receiptInsert)
          .values({
            actorId: userId,
            operationId: normalized.clientPublishId,
            payloadHash,
          })
          .onConflictDoNothing({
            target: [
              postPublishReceipts.actorId,
              postPublishReceipts.operationId,
            ],
          })
          .returning({ postId: receiptInsert.postId });

        if (!claimedReceipt[0]) {
          const existingReceipts = await tx
            .select({
              payloadHash: postPublishReceipts.payloadHash,
              postId: postPublishReceipts.postId,
            })
            .from(postPublishReceipts)
            .where(
              and(
                eq(postPublishReceipts.actorId, userId),
                eq(postPublishReceipts.operationId, normalized.clientPublishId),
              ),
            )
            .limit(1)
            .for("update");
          const existing = existingReceipts[0];
          if (!existing) {
            apiError(
              "INTERNAL_SERVER_ERROR",
              "Publication receipt could not be resolved",
            );
          }
          if (existing.payloadHash !== payloadHash) {
            apiError(
              "CONFLICT",
              "Publication operation identifier was already used with different content",
            );
          }
          if (existing.postId === null) {
            apiError(
              "CONFLICT",
              "The original publication was deleted and cannot be recreated",
            );
          }
          return existing.postId;
        }
      }

      const created = await tx
        .insert(posts)
        .values({
          authorId: userId,
          circleId: normalized.circleId ?? null,
          text: normalized.text,
          media: normalized.media ?? null,
          mediaType: normalized.mediaType,
          space: await viewerAgeBand(tx, userId),
        })
        .returning({ id: posts.id });
      const id = created[0]?.id;
      if (!id) apiError("INTERNAL_SERVER_ERROR", "Unable to create post");
      await claimPostMediaOwnership(tx, upload);
      // Before 0058 is applied the poster is skipped and its upload stays unclaimed, so the
      // normal reclamation path can expire it. The video post itself is unaffected.
      if (
        posterUpload &&
        (await attachPostVideoPoster(tx, id, posterUpload.url))
      ) {
        await claimPostMediaOwnership(tx, posterUpload);
      }
      if (normalized.mediaExtras.length) {
        await attachPostExtraMedia(tx, userId, id, normalized.mediaExtras);
      }
      if (normalized.circleId && normalized.promptResponse) {
        // Record the response against the circle's current prompt inside the same
        // transaction. Only posts written through "Answer" count as responses.
        await attachCirclePromptResponse(tx, normalized.circleId, id);
      }
      if (normalized.clientPublishId) {
        await tx
          .update(postPublishReceipts)
          .set({ postId: id })
          .where(
            and(
              eq(postPublishReceipts.actorId, userId),
              eq(postPublishReceipts.operationId, normalized.clientPublishId),
            ),
          );
      }
      return id;
    });
  } catch (error) {
    if (
      normalized.clientPublishId &&
      isMissingPostPublishReceiptSchema(error)
    ) {
      apiError(
        "PRECONDITION_FAILED",
        "Retry-safe publishing is temporarily unavailable",
      );
    }
    throw error;
  }
  if (!postId) apiError("INTERNAL_SERVER_ERROR", "Unable to create post");
  return postOutputWithDb(db, postId, userId);
}

type ReactionKind = "like" | "love" | "celebrate" | "support";

export async function toggleLike(
  userId: number,
  postId: number,
  desiredLiked?: boolean,
  kind: ReactionKind = "like",
): Promise<{ liked: boolean; kind: ReactionKind }> {
  const db = await requireDb();
  return db.transaction(async (tx) => {
    await assertPostAccessForProtectedMutation(tx, userId, postId);
    const existing = await tx
      .select({ id: reactions.id })
      .from(reactions)
      .where(and(eq(reactions.postId, postId), eq(reactions.userId, userId)))
      .limit(1);
    const liked = desiredLiked ?? !existing.length;
    if (!liked) {
      await tx
        .delete(reactions)
        .where(and(eq(reactions.postId, postId), eq(reactions.userId, userId)));
      return { liked: false, kind };
    }
    // Reacting again with a different kind replaces the kind rather than stacking a second row:
    // one reaction per person per post, which the unique constraint already enforces.
    await tx
      .insert(reactions)
      .values({ postId, userId, type: kind })
      .onConflictDoUpdate({
        target: [reactions.postId, reactions.userId],
        set: { type: kind },
      });
    return { liked: true, kind };
  });
}

export async function toggleSave(
  userId: number,
  postId: number,
  desiredSaved?: boolean,
): Promise<{ saved: boolean }> {
  const db = await requireDb();
  return db.transaction(async (tx) => {
    await assertPostAccessForProtectedMutation(tx, userId, postId);
    const existing = await tx
      .select({ id: bookmarks.id })
      .from(bookmarks)
      .where(and(eq(bookmarks.postId, postId), eq(bookmarks.userId, userId)))
      .limit(1);
    const saved = desiredSaved ?? !existing.length;
    if (!saved) {
      await tx
        .delete(bookmarks)
        .where(and(eq(bookmarks.postId, postId), eq(bookmarks.userId, userId)));
      return { saved: false };
    }
    await tx
      .insert(bookmarks)
      .values({ postId, userId })
      .onConflictDoNothing({ target: [bookmarks.postId, bookmarks.userId] });
    return { saved: true };
  });
}

export async function deletePost(
  userId: number,
  postId: number,
): Promise<{ success: true }> {
  const db = await requireDb();
  await db.transaction(async (tx) => {
    const { post, role } = await assertPostAccessForProtectedMutation(
      tx,
      userId,
      postId,
    );
    await lockPostRemovalCases(tx, postId);
    await loadTakedownHold(tx, "post", postId, { lock: true });
    const [current] = await tx
      .select({ id: posts.id, authorId: posts.authorId, media: posts.media })
      .from(posts)
      .where(eq(posts.id, postId))
      .limit(1);
    if (!current || current.authorId !== post.authorId)
      apiError("NOT_FOUND", "Post not found");
    await deletePostWithAuthority(tx, userId, current, role);
  });
  return { success: true };
}

/**
 * Author-only caption edit. A post that is the subject of an open report or moderation case
 * cannot be edited, so the evidence a moderator is reviewing never changes underneath them.
 */
export async function editPost(
  userId: number,
  postId: number,
  text: string,
  mediaAlt?: string,
): Promise<Post> {
  const db = await requireDb();
  const next = text.trim();
  const nextAlt = mediaAlt?.trim();
  if (nextAlt !== undefined && nextAlt.length > POST_MEDIA_ALT_MAX_LENGTH) {
    apiError("BAD_REQUEST", "That description is too long");
  }
  if (Array.from(next).length > 10_000) {
    apiError("BAD_REQUEST", "That caption is too long");
  }
  await db.transaction(async (tx) => {
    const { post, circle } = await assertPostAccessForProtectedMutation(
      tx,
      userId,
      postId,
    );
    if (post.authorId !== userId) {
      apiError("FORBIDDEN", "Only the author can edit this moment");
    }
    if (circle) assertCircleActivityAllowed(circle.paused);
    if (!next && !post.media) {
      apiError("BAD_REQUEST", "A post needs text or media");
    }
    await lockPostRemovalCases(tx, postId);
    if (await hasOpenPostModerationHold(tx, postId)) {
      apiError(
        "CONFLICT",
        "This moment is under review and cannot be edited right now",
        "post_under_review",
      );
    }
    if (nextAlt !== undefined) {
      if (!post.media) {
        apiError("BAD_REQUEST", "Only a post with a photo or video has one");
      }
      await savePostMediaAlt(tx, postId, nextAlt);
    }
    if (next === post.text) return;
    await tx
      .update(posts)
      .set({ text: next, updatedAt: new Date() })
      .where(eq(posts.id, postId));
  });
  return postOutputWithDb(db, postId, userId);
}

/**
 * True when the post is the subject of an open platform safety report or an open circle
 * moderation case. Author deletions on reported posts soft-delete (`author_deleted`) instead of
 * hard-deleting the row and media, preserving evidence while hiding the post everywhere.
 */
async function hasOpenPostModerationHold(
  tx: SocialTransaction,
  postId: number,
): Promise<boolean> {
  try {
    return await tx.transaction(async (savepoint) => {
      const [openCase] = await savepoint
        .select({ id: moderationCases.id })
        .from(moderationCases)
        .where(
          and(
            eq(moderationCases.postId, postId),
            eq(moderationCases.status, "open"),
          ),
        )
        .limit(1);
      if (openCase) return true;
      const [openReport] = await savepoint
        .select({ id: safetyReports.id })
        .from(safetyReports)
        .where(
          and(
            eq(safetyReports.targetType, "post"),
            eq(safetyReports.targetId, postId),
            eq(safetyReports.status, "open"),
          ),
        )
        .limit(1);
      return Boolean(openReport);
    });
  } catch (error) {
    if (isMissingPostPublishReceiptSchema(error)) return false;
    throw error;
  }
}

async function deletePostWithAuthority(
  tx: SocialTransaction,
  userId: number,
  post: { id: number; authorId: number; media?: string | null },
  role: CircleRole | null,
  reason: MediaDeletionReason = "post_deleted",
): Promise<void> {
  if (post.authorId !== userId) {
    if (!canModerateCircle(role)) {
      apiError(
        "FORBIDDEN",
        "Only the author or a circle moderator can delete this post",
      );
    }
    // A moderator removing someone else's post is a moderation removal, not an author delete:
    // the row and media stay as evidence (reports, appeals, lawful requests), every read path
    // hides it, and an overturned appeal can restore it (docs/phase1-safety.md). Only an
    // author may hard-delete their own post.
    await softDeleteContent(tx, {
      targetType: "post",
      targetId: post.id,
      removedBy: userId,
      reason: "circle_moderation",
    });
    return;
  }
  if (await hasOpenPostModerationHold(tx, post.id)) {
    await softDeleteContent(tx, {
      targetType: "post",
      targetId: post.id,
      removedBy: userId,
      reason: "author_deleted",
    });
    return;
  }
  // Soft deletion above arbitrates a missing hold before any post lock. Hard
  // deletion never creates a hold; lock/re-read only now, after cases/appeals.
  const [locked] = await tx
    .select({ id: posts.id, authorId: posts.authorId, media: posts.media })
    .from(posts)
    .where(eq(posts.id, post.id))
    .limit(1)
    .for("update");
  if (!locked || locked.authorId !== userId)
    apiError("NOT_FOUND", "Post not found");
  // Read the poster and extra gallery photos before the post row (and cascade links) are deleted.
  const [poster, extraMedia] = await Promise.all([
    loadPostVideoPoster(tx, post.id),
    loadPostExtraMedia(tx, post.id),
  ]);
  await tx.delete(posts).where(eq(posts.id, post.id));
  // The row and its route are gone; physical object deletion is queued in this same
  // transaction and confirmed later through the operator capability (server/media-deletion).
  await releaseDeletedPostMedia(tx, locked.media ?? null, reason);
  await releaseDeletedPostMedia(tx, poster, reason);
  for (const extra of extraMedia) {
    await releaseDeletedPostMedia(tx, extra, reason);
  }
}

export async function releaseDeletedPostMedia(
  tx: SocialTransaction,
  media: string | null,
  reason: MediaDeletionReason,
): Promise<void> {
  const storageKey = media ? managedSocialMediaKeyFromUrl(media) : null;
  if (storageKey && media) {
    // A managed upload can back several surfaces (other posts, messages, avatars,
    // circle covers, live thumbnails, stories). Enqueue physical deletion only when
    // the deleted post held the last reference, so deleting one post cannot break
    // media still rendered elsewhere. The upload row lock orders this against a
    // concurrent claim (createPost/message/live thumbnail) on the same storage key.
    const upload = await tx
      .select({ id: socialUploads.id })
      .from(socialUploads)
      .where(eq(socialUploads.storageKey, storageKey))
      .limit(1)
      .for("update");
    if (await hasMediaUploadAttachment(tx, media)) return;
    // Remove the claimable upload row in the same transaction as the job. This
    // prevents a new attachment from racing an already queued physical delete.
    if (upload[0]) {
      await tx
        .delete(socialUploads)
        .where(eq(socialUploads.storageKey, storageKey));
    }
    await enqueueMediaDeletion(tx, { storageKey, reason });
  }
}

export async function deleteCirclePostForModeration(
  tx: SocialTransaction,
  userId: number,
  circleId: number,
  postId: number,
): Promise<boolean> {
  const { role } = await lockCircleAccessForProtectedMutation(
    tx,
    userId,
    circleId,
  );
  if (!canModerateCircle(role)) {
    apiError(
      "FORBIDDEN",
      "Only a current circle owner or moderator may remove reported posts",
    );
  }
  const rows = await tx
    .select({
      id: posts.id,
      authorId: posts.authorId,
      circleId: posts.circleId,
      media: posts.media,
    })
    .from(posts)
    .where(and(eq(posts.id, postId), eq(posts.circleId, circleId)))
    .limit(1);
  const post = rows[0];
  if (!post || post.circleId !== circleId) return false;
  // Soft delete: the post and its media stay as evidence (reports, appeals, lawful requests) and
  // every read path hides it. An overturned appeal restores it.
  await softDeleteContent(tx, {
    targetType: "post",
    targetId: post.id,
    removedBy: userId,
    reason: "circle_moderation",
  });
  return true;
}

export async function reportPost(
  userId: number,
  postId: number,
  reason: string,
): Promise<{ success: true }> {
  const db = await requireDb();
  await db.transaction(async (tx) => {
    const { post } = await assertPostAccessForProtectedMutation(
      tx,
      userId,
      postId,
    );
    if (post.circleId === null) {
      // Global posts have no circle moderators; they go to the platform safety queue.
      await upsertSafetyReport(tx, {
        reporterId: userId,
        targetType: "post",
        targetId: post.id,
        subjectUserId: post.authorId,
        reason,
      });
      return;
    }
    await tx
      .insert(reports)
      .values({ postId, reporterId: userId, reason: reason.trim() })
      .onConflictDoUpdate({
        target: [reports.postId, reports.reporterId],
        set: { reason: reason.trim(), updatedAt: new Date() },
      });
    await recordModerationReport(tx, {
      circleId: post.circleId,
      postId: post.id,
      subjectUserId: post.authorId,
    });
  });
  return { success: true };
}

export async function recordUpload(
  userId: number,
  upload: {
    key: string;
    url: string;
    mimeType: string;
    bytes: number;
    reservation: SocialUploadReservation;
  },
  database?: Database,
): Promise<{ url: string }> {
  const db = database ?? (await requireDb());
  const url = managedSocialMediaUrlForKey(upload.key);
  if (
    !url ||
    upload.url !== url ||
    upload.reservation.userId !== userId ||
    upload.reservation.storageKey !== upload.key ||
    upload.reservation.url !== url ||
    upload.reservation.objectBytes !==
      upload.bytes + SOCIAL_MEDIA_FRAME_OVERHEAD
  ) {
    apiError(
      "INTERNAL_SERVER_ERROR",
      "Upload did not produce a canonical managed media URL",
    );
  }
  await db.transaction(async (transaction) => {
    await transaction.insert(socialUploads).values({
      userId,
      storageKey: upload.key,
      url,
      mimeType: upload.mimeType,
      bytes: upload.bytes,
      space: await viewerAgeBand(transaction, userId),
    });
    await recordSocialUploadMetadata(transaction, upload.reservation);
  });
  return { url };
}

/**
 * Records a share. The share sheet alone left no trace, so a post could never report how often it
 * was shared. Bounded per person per day so the count cannot be inflated by repeated taps.
 */
export async function recordPostShare(
  userId: number,
  postId: number,
): Promise<{ shared: true; shares: number }> {
  const db = await requireDb();
  return db.transaction(async (tx) => {
    await assertPostAccessForProtectedMutation(tx, userId, postId);
    // Optional schema (0047): before it is provisioned a share is simply not counted. The
    // user-facing share sheet must never fail because a table is missing.
    const ready = await tx.execute(
      sql`select pg_catalog.to_regclass('circles_app."postShares"') is not null as present`,
    );
    if (
      (ready.rows[0] as { present?: boolean } | undefined)?.present !== true
    ) {
      return { shared: true as const, shares: 0 };
    }
    const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const recent = await tx
      .select({ one: sql`1` })
      .from(postShares)
      .where(
        and(
          eq(postShares.postId, postId),
          eq(postShares.userId, userId),
          gte(postShares.createdAt, since),
        ),
      )
      .limit(1);
    if (!recent[0]) {
      await tx.insert(postShares).values({ postId, userId });
    }
    const total = await tx
      .select({ count: sql<number>`count(*)` })
      .from(postShares)
      .where(eq(postShares.postId, postId));
    return { shared: true as const, shares: Number(total[0]?.count ?? 0) };
  });
}

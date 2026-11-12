import { and, eq, sql } from "drizzle-orm";
import {
  socialUploadBudgets,
  socialUploadReservations,
} from "../drizzle/media-upload-budget-schema";
import { socialUploads } from "../drizzle/schema";
import { managedSocialMediaUrlForKey } from "../shared/media";
import { withOperationDeadline } from "./_core/bounded-network";
import type { CirclesDatabase } from "./db";
import { hasMediaUploadAttachment } from "./media-upload-attachments";
import {
  listMediaUploadReconciliationCandidates,
  MEDIA_UPLOAD_RECONCILIATION_AFTER_MS,
  MediaUploadBudgetUnavailableError,
  type MediaUploadReconciliationCandidate,
  type MediaUploadReconciliationPage,
} from "./media-upload-budget";
import { isMediaUploadReclamationReady } from "./media-upload-budget-contract";
import { storageOperatorDeletion, type StorageOperatorDelete } from "./storage";

export const MAX_MEDIA_UPLOAD_RECLAMATION_DURATION_MS = 30_000;
export const MEDIA_UPLOAD_DELETE_TIMEOUT_MS = 5_000;

type ReclamationAction =
  | "deletion_unavailable"
  | "deletion_failed"
  | "deleted"
  | "attached"
  | "no_longer_eligible";
export type MediaUploadReclamationResult =
  MediaUploadReconciliationCandidate & {
    action: ReclamationAction;
  };

/**
 * Server-private operator entry point; intentionally not routed or scheduled. A page examines at
 * most 200 reservations older than 24h. Each object uses its own transaction and the same metadata
 * lock as publication/discard, then locks its ledger row. Expiry removes attachment authorization
 * but NEVER releases quota. Only confirmed provider deletion plus a second attachment check can
 * atomically decrement the charge and retain a `deleted` tombstone. Retries cannot double-refund.
 */
export async function reconcileExpiredMediaUploads(
  db: CirclesDatabase,
  options: {
    now?: Date;
    limit?: number;
    cursor?: NonNullable<MediaUploadReconciliationPage["nextCursor"]>;
    maxDurationMs?: number;
    providerDelete?: StorageOperatorDelete;
  } = {},
): Promise<{
  deletion: "available" | "deletion_unavailable";
  results: MediaUploadReclamationResult[];
  nextCursor: MediaUploadReconciliationPage["nextCursor"];
}> {
  const duration =
    options.maxDurationMs ?? MAX_MEDIA_UPLOAD_RECLAMATION_DURATION_MS;
  if (
    !Number.isSafeInteger(duration) ||
    duration < 1 ||
    duration > MAX_MEDIA_UPLOAD_RECLAMATION_DURATION_MS
  ) {
    throw new MediaUploadBudgetUnavailableError();
  }
  const deadline = Date.now() + duration;
  const now = options.now ?? new Date();
  if (!(await isMediaUploadReclamationReady(db))) {
    throw new MediaUploadBudgetUnavailableError();
  }
  const page = await listMediaUploadReconciliationCandidates(db, options);
  const deleter = storageOperatorDeletion(options.providerDelete);
  const results: MediaUploadReclamationResult[] = [];
  for (const candidate of page.candidates) {
    if (Date.now() >= deadline) break;
    const action = await db.transaction(
      async (tx): Promise<ReclamationAction> => {
        // A metadata row is the publication lock. Once absent, app attachment validation fails.
        // Always take this lock BEFORE the reservation lock, including the retry path.
        const [upload] = await tx
          .select({
            id: socialUploads.id,
            userId: socialUploads.userId,
            url: socialUploads.url,
            claimedAt: socialUploads.claimedAt,
          })
          .from(socialUploads)
          .where(eq(socialUploads.storageKey, candidate.storageKey))
          .limit(1)
          .for("update");
        const [reservation] = await tx
          .select({
            state: socialUploadReservations.state,
            userId: socialUploadReservations.userId,
            storageKey: socialUploadReservations.storageKey,
            url: socialUploadReservations.url,
            objectBytes: socialUploadReservations.objectBytes,
            putStartedAt: socialUploadReservations.putStartedAt,
          })
          .from(socialUploadReservations)
          .where(
            eq(socialUploadReservations.reservationId, candidate.reservationId),
          )
          .limit(1)
          .for("update");
        if (
          !reservation ||
          !["put_started", "uploaded", "recorded", "expired"].includes(
            reservation.state,
          ) ||
          reservation.putStartedAt.getTime() >=
            now.getTime() - MEDIA_UPLOAD_RECONCILIATION_AFTER_MS ||
          reservation.userId !== candidate.userId ||
          reservation.storageKey !== candidate.storageKey ||
          reservation.url !== candidate.url ||
          reservation.objectBytes !== candidate.objectBytes ||
          managedSocialMediaUrlForKey(reservation.storageKey) !==
            reservation.url
        ) {
          return "no_longer_eligible";
        }
        if (
          upload &&
          (upload.userId !== reservation.userId ||
            upload.url !== reservation.url)
        ) {
          return "no_longer_eligible";
        }
        if (
          upload?.claimedAt ||
          (await hasMediaUploadAttachment(tx, reservation.url))
        )
          return "attached";

        await tx
          .update(socialUploadReservations)
          .set({ state: "expired" })
          .where(
            eq(socialUploadReservations.reservationId, candidate.reservationId),
          );
        if (upload)
          await tx.delete(socialUploads).where(eq(socialUploads.id, upload.id));
        if (!deleter.available) return "deletion_unavailable";
        const remaining = Math.min(
          MEDIA_UPLOAD_DELETE_TIMEOUT_MS,
          deadline - Date.now(),
        );
        if (remaining < 1) return "deletion_failed";
        const controller = new AbortController();
        let confirmed = false;
        try {
          confirmed = await withOperationDeadline(
            deleter.deleteObject(reservation.storageKey, controller.signal),
            remaining,
          );
        } catch {
          // Ambiguous deletes remain charged/expired and are actionable on a later bounded retry.
          return "deletion_failed";
        } finally {
          controller.abort();
        }
        if (!confirmed) return "deletion_failed";
        // Same transaction, still holding both locks: never release a charge for attached content.
        if (await hasMediaUploadAttachment(tx, reservation.url))
          return "attached";
        const [newMetadata] = await tx
          .select({ id: socialUploads.id })
          .from(socialUploads)
          .where(eq(socialUploads.storageKey, reservation.storageKey))
          .limit(1)
          .for("update");
        if (newMetadata) return "attached";
        const released = await tx
          .update(socialUploadBudgets)
          .set({
            reservedObjects: sql`${socialUploadBudgets.reservedObjects} - 1`,
            reservedBytes: sql`${socialUploadBudgets.reservedBytes} - ${reservation.objectBytes}`,
            updatedAt: new Date(),
          })
          .where(
            and(
              eq(socialUploadBudgets.userId, reservation.userId),
              sql`${socialUploadBudgets.reservedObjects} >= 1`,
              sql`${socialUploadBudgets.reservedBytes} >= ${reservation.objectBytes}`,
            ),
          )
          .returning({ userId: socialUploadBudgets.userId });
        if (!released[0]) throw new MediaUploadBudgetUnavailableError();
        await tx
          .update(socialUploadReservations)
          .set({ state: "deleted" })
          .where(
            eq(socialUploadReservations.reservationId, candidate.reservationId),
          );
        return "deleted";
      },
    );
    results.push({ ...candidate, action });
  }
  const last = results.at(-1);
  return {
    deletion: deleter.available ? "available" : "deletion_unavailable",
    results,
    // If the time budget ended early, resume immediately after the last processed candidate.
    nextCursor:
      results.length < page.candidates.length
        ? last
          ? {
              putStartedAt: last.putStartedAt,
              putStartedAtExact: last.putStartedAtExact,
              reservationId: last.reservationId,
            }
          : (options.cursor ?? { putStartedAt: new Date(0), reservationId: "" })
        : page.nextCursor,
  };
}

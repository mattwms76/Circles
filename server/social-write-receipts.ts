import { createHash } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { postPublishReceipts } from "../drizzle/post-publish-receipt-schema";
import {
  commentWriteReceipts,
  messageWriteReceipts,
} from "../drizzle/write-receipt-schema";
import { messages } from "../drizzle/schema";
import {
  ACCOUNT_SUSPENDED_MESSAGE,
  AGE_STEP_REQUIRED_MESSAGE,
  UNDER_MINIMUM_AGE_MESSAGE,
} from "../shared/age";
import {
  WRITE_OPERATION_ID,
  type ReconcileWriteInput,
  type WriteKind,
  type WriteReceipt,
} from "../shared/write-operations";
import { readViewerAccess, isTakenDown } from "./age-space";
import { apiError } from "./api-error";
import { assertSocialWritesOpen } from "./platform-settings";
import { pgErrorCode } from "./db-errors";
import {
  requireDb,
  type Database,
  type SocialTransaction,
} from "./social-core";

export function postPublicationPayloadHash(input: {
  text: string;
  media?: string;
  mediaType: string;
  circleId?: number;
  mediaPoster?: string;
}): string {
  const mediaPoster = input.mediaPoster?.trim() || null;
  // Preserve original 0015 hash byte-for-byte for already committed post receipts.
  return createHash("sha256")
    .update(
      JSON.stringify({
        text: input.text.trim(),
        media: input.media?.trim() || null,
        mediaType: input.mediaType,
        circleId: input.circleId ?? null,
        ...(mediaPoster ? { mediaPoster } : {}),
      }),
    )
    .digest("hex");
}
export function writePayloadHash(
  kind: "comment" | "message",
  actorId: number,
  parentId: number,
  text: string,
  media?: string,
): string {
  return createHash("sha256")
    .update(
      JSON.stringify({
        kind,
        actorId,
        parentId,
        text: text.trim(),
        media: media?.trim() || null,
      }),
    )
    .digest("hex");
}
export function assertWriteOperationId(operationId: string): void {
  if (!WRITE_OPERATION_ID.test(operationId))
    apiError("BAD_REQUEST", "Invalid write operation identifier");
}
/** Global actor/kind/operation serialization precedes parent locks; receipt reads acquire no row locks. */
export async function lockWriteOperation(
  tx: SocialTransaction,
  actorId: number,
  kind: WriteKind,
  operationId: string,
): Promise<void> {
  assertWriteOperationId(operationId);
  await tx.execute(
    sql`select pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(${`${actorId}:${kind}:${operationId}`}, 0)) as locked limit 1`,
  );
}
/** Only NEW writes use fresh age/suspension/platform authority. Receipts remain actor-authenticated. */
export async function assertNewSocialWriteAccess(
  db: Database | SocialTransaction,
  actorId: number,
): Promise<void> {
  await assertSocialWritesOpen(db);
  const state = await readViewerAccess(db, actorId);
  if (state.suspended) apiError("FORBIDDEN", ACCOUNT_SUSPENDED_MESSAGE);
  if (state.status === "refused")
    apiError("FORBIDDEN", UNDER_MINIMUM_AGE_MESSAGE);
  if (state.status !== "accepted" || !state.band)
    apiError("PRECONDITION_FAILED", AGE_STEP_REQUIRED_MESSAGE);
}
export async function bestEffort<T>(
  enhancement: () => Promise<T> | T,
): Promise<T | undefined> {
  try {
    return await enhancement();
  } catch {
    return undefined;
  }
}
export function receiptFor(
  kind: WriteKind,
  operationId: string,
  entityId: number | null,
  removed = false,
): WriteReceipt {
  return {
    kind,
    operationId,
    status: removed || entityId === null ? "removed" : "committed",
    entityId: removed ? null : entityId,
  };
}

export async function lookupWriteReceipt(
  db: Database | SocialTransaction,
  actorId: number,
  kind: "comment" | "message",
  operationId: string,
  payloadHash: string,
): Promise<WriteReceipt | null> {
  const table =
    kind === "comment" ? commentWriteReceipts : messageWriteReceipts;
  const [row] = await db
    .select({ payloadHash: table.payloadHash, contentId: table.contentId })
    .from(table)
    .where(and(eq(table.actorId, actorId), eq(table.operationId, operationId)))
    .limit(1);
  if (!row) return null;
  if (row.payloadHash !== payloadHash)
    apiError(
      "CONFLICT",
      "Write operation identifier was already used with different content",
    );
  return receiptFor(
    kind,
    operationId,
    row.contentId,
    row.contentId !== null && (await isTakenDown(db, kind, row.contentId)),
  );
}
export async function insertWriteReceipt(
  tx: SocialTransaction,
  actorId: number,
  kind: "comment" | "message",
  operationId: string,
  payloadHash: string,
  parentId: number,
  contentId: number,
): Promise<void> {
  const table =
    kind === "comment" ? commentWriteReceipts : messageWriteReceipts;
  await tx
    .insert(table)
    .values({ actorId, operationId, payloadHash, parentId, contentId });
}
export async function lookupPostReceipt(
  db: Database | SocialTransaction,
  actorId: number,
  operationId: string,
  payloadHash: string,
): Promise<WriteReceipt | null> {
  const [row] = await db
    .select({
      payloadHash: postPublishReceipts.payloadHash,
      postId: postPublishReceipts.postId,
    })
    .from(postPublishReceipts)
    .where(
      and(
        eq(postPublishReceipts.actorId, actorId),
        eq(postPublishReceipts.operationId, operationId),
      ),
    )
    .limit(1);
  if (!row) return null;
  if (row.payloadHash !== payloadHash)
    apiError(
      "CONFLICT",
      "Publication operation identifier was already used with different content",
    );
  return receiptFor(
    "post",
    operationId,
    row.postId,
    row.postId !== null && (await isTakenDown(db, "post", row.postId)),
  );
}
/** No current audience projection, fresh upload/age admission or caller actor IDs on this surface. */
export async function reconcileSocialWrite(
  actorId: number,
  input: ReconcileWriteInput,
): Promise<WriteReceipt> {
  const db = await requireDb();
  const operationId =
    input.kind === "post"
      ? input.clientPublishId
      : input.kind === "comment"
        ? input.clientCommentId
        : input.clientMessageId;
  assertWriteOperationId(operationId);
  try {
    let receipt: WriteReceipt | null;
    if (input.kind === "post")
      receipt = await lookupPostReceipt(
        db,
        actorId,
        operationId,
        postPublicationPayloadHash(input),
      );
    else {
      const parentId =
        input.kind === "comment" ? input.postId : input.conversationId;
      receipt = await lookupWriteReceipt(
        db,
        actorId,
        input.kind,
        operationId,
        writePayloadHash(
          input.kind,
          actorId,
          parentId,
          input.text,
          input.kind === "message" ? input.media : undefined,
        ),
      );
      // Legacy message nonce is still an actor/parent/content-bound receipt while its row survives.
      if (!receipt && input.kind === "message") {
        const legacyRows = await db
          .select({
            id: messages.id,
            conversationId: messages.conversationId,
            text: messages.text,
            media: messages.media,
          })
          .from(messages)
          .where(
            and(
              eq(messages.authorId, actorId),
              eq(messages.clientMessageId, operationId),
            ),
          )
          .limit(2);
        const row = legacyRows[0];
        if (row) {
          if (
            legacyRows.length !== 1 ||
            row.conversationId !== input.conversationId ||
            row.text !== input.text.trim() ||
            row.media !== (input.media?.trim() || null)
          )
            apiError(
              "CONFLICT",
              "Write operation identifier was already used with different content",
            );
          receipt = receiptFor(
            "message",
            operationId,
            row.id,
            await isTakenDown(db, "message", row.id),
          );
        }
      }
    }
    return (
      receipt ?? {
        kind: input.kind,
        operationId,
        status: "absent",
        entityId: null,
      }
    );
  } catch (error) {
    const code = pgErrorCode(error);
    if (code === "42P01" || code === "3F000")
      apiError(
        "PRECONDITION_FAILED",
        "Retry-safe writing is temporarily unavailable",
      );
    throw error;
  }
}

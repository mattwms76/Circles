import { randomUUID } from "node:crypto";
import { z } from "zod";
import { isAllowedMediaAttachmentReference } from "../shared/media";
import { inspectRecordedMp4 } from "../shared/recorded-video";
import { requestCancellation } from "./_core/bounded-network";
import { spaceProcedure } from "./age-gate";
import { apiError } from "./api-error";
import {
  confirmSocialUploadPut,
  MediaUploadBudgetExhaustedError,
  MediaUploadBudgetUnavailableError,
  reserveSocialUploadBudget,
} from "./media-upload-budget";
import {
  assertPlatformUploadSize,
  assertPlatformUploadSizeWithLimit,
} from "./platform-settings";
import { isExpoPushToken, registerDevicePushToken } from "./push-notifications";
import { requireDb } from "./require-db";
import {
  discardUnusedUpload,
  encryptSocialMedia,
  recordUpload,
} from "./social-service";
import { storagePut } from "./storage";

import {
  decodeBase64,
  MAX_BASE64_CHARACTERS,
  mimeType,
  recordingUpload,
  validateMediaUpload,
  validateVideoPosterUpload,
} from "./social-router-inputs";

/** Media uploads, abandoned upload cleanup and push token registration. */
export const socialUploadProcedures = {
  upload: spaceProcedure
    .input(
      z.object({
        base64: z.string().max(MAX_BASE64_CHARACTERS),
        mimeType,
        /** Only explicit recorder submissions receive authoritative MP4 metadata inspection. */
        recording: recordingUpload.optional(),
        /** A video poster is re-encoded to a small bounded JPEG before it is stored. */
        purpose: z.literal("videoPoster").optional(),
      }),
    )
    .mutation(async ({ ctx, input }): Promise<{ url: string }> => {
      const cancellation = requestCancellation(ctx.req, ctx.res);
      const assertNotCanceled = () => {
        if (cancellation.signal.aborted) {
          apiError("CLIENT_CLOSED_REQUEST", "Upload was canceled");
        }
      };
      try {
        assertNotCanceled();
        const bytes = decodeBase64(input.base64);
        const db = await requireDb();
        assertNotCanceled();
        const effectiveMaxBytes = await assertPlatformUploadSizeWithLimit(
          db,
          bytes.length,
        );
        assertNotCanceled();
        if (input.purpose === "videoPoster" && input.recording) {
          apiError("BAD_REQUEST", "A video poster cannot be a recording");
        }
        if (input.recording) {
          if (input.mimeType !== "video/mp4") {
            apiError(
              "BAD_REQUEST",
              "Recorded video uploads must use video/mp4",
            );
          }
          try {
            inspectRecordedMp4(bytes, {
              maxDurationSeconds: input.recording.maxDurationSeconds,
              maxBytes: effectiveMaxBytes,
            });
          } catch (error) {
            apiError(
              "BAD_REQUEST",
              error instanceof Error && error.message
                ? error.message
                : "Recorded video is invalid or unsupported",
            );
          }
        }
        const verified =
          input.purpose === "videoPoster"
            ? await validateVideoPosterUpload(bytes, input.mimeType)
            : await validateMediaUpload(bytes, input.mimeType);
        assertNotCanceled();
        // Validation can take time even when it does not change byte count.
        // Re-admit the verified payload under fresh settings before reserving.
        // Neither this snapshot nor a SQL transaction can cancel a later PUT.
        await assertPlatformUploadSize(db, verified.bytes.length);
        assertNotCanceled();
        const extension =
          verified.mimeType === "image/jpeg"
            ? "jpg"
            : verified.mimeType === "image/png"
              ? "png"
              : verified.mimeType === "image/webp"
                ? "webp"
                : "mp4";
        let encrypted: Buffer;
        try {
          encrypted = encryptSocialMedia(verified.bytes);
        } catch {
          apiError("PRECONDITION_FAILED", "Secure media upload is unavailable");
        }
        const key = `social-encrypted/${ctx.user.id}/${randomUUID()}.${extension}.enc`;
        let reservation;
        try {
          assertNotCanceled();
          reservation = await reserveSocialUploadBudget(db, {
            userId: ctx.user.id,
            storageKey: key,
            objectBytes: encrypted.length,
          });
        } catch (error) {
          if (error instanceof MediaUploadBudgetExhaustedError) {
            apiError("PRECONDITION_FAILED", "Media upload budget is exhausted");
          }
          if (error instanceof MediaUploadBudgetUnavailableError) {
            apiError(
              "PRECONDITION_FAILED",
              "Media upload lifecycle is unavailable",
            );
          }
          throw error;
        }
        // Cancellation during a committed reservation retains its conservative charge.
        // Never refund a possibly started/ambiguous provider PUT.
        assertNotCanceled();
        const uploaded = await storagePut(
          reservation.storageKey,
          encrypted,
          "application/octet-stream",
          {
            stableKey: true,
            signal: cancellation.signal,
          },
        );
        if (
          uploaded.key !== reservation.storageKey ||
          uploaded.url !== reservation.url
        ) {
          apiError(
            "PRECONDITION_FAILED",
            "Storage upload did not produce the reserved object",
          );
        }
        try {
          await confirmSocialUploadPut(db, reservation);
          // A setting can change during an external PUT. Confirmation retains
          // its conservative ledger charge even if this fresh recheck denies.
          // Do not pretend SQL rollback removes provider bytes or refund them.
          await assertPlatformUploadSize(db, verified.bytes.length);
          return await recordUpload(
            ctx.user.id,
            {
              key: uploaded.key,
              url: uploaded.url,
              mimeType: verified.mimeType,
              bytes: verified.bytes.length,
              reservation,
            },
            db,
          );
        } catch (error) {
          if (error instanceof MediaUploadBudgetUnavailableError) {
            apiError(
              "PRECONDITION_FAILED",
              "Media upload lifecycle is unavailable",
            );
          }
          throw error;
        }
      } finally {
        cancellation.dispose();
      }
    }),

  /** Revokes an unused caller-owned upload so retries can reuse or explicitly abandon it safely. */
  discardUpload: spaceProcedure
    .input(
      z.object({
        url: z
          .string()
          .trim()
          .max(2_048)
          .refine(isAllowedMediaAttachmentReference, {
            message: "Upload must be a canonical managed media URL",
          }),
      }),
    )
    .mutation(({ ctx, input }) => discardUnusedUpload(ctx.user.id, input.url)),

  registerPushToken: spaceProcedure
    .input(
      z
        .object({
          token: z.string().trim().min(1).max(200),
          platform: z.enum(["ios", "android"]),
        })
        .strict(),
    )
    // Deprecated alias kept for app builds that still call it: it writes to the same single
    // token table as `push.register`. The current app uses `push.register` only.
    .mutation(async ({ ctx, input }) => {
      if (!isExpoPushToken(input.token)) {
        apiError("BAD_REQUEST", "Push token was not accepted");
      }
      // A database failure surfaces as the typed 503, never as a fake success.
      return registerDevicePushToken(ctx.user.id, input);
    }),
};

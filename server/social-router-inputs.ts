import { TRPCError } from "@trpc/server";
import sharp from "sharp";
import { z } from "zod";
import {
  CIRCLE_CATEGORIES,
  normalizeCircleCategory,
  type CircleCategory,
} from "../shared/circle-categories";
import {
  INBOX_PAGE_DEFAULT_LIMIT,
  INBOX_PAGE_MAX_LIMIT,
  isInboxSnapshot,
} from "../shared/inbox-pagination";
import {
  MAX_UPLOAD_BYTES,
  MAX_VIDEO_POSTER_BYTES,
  MAX_VIDEO_POSTER_EDGE,
} from "../shared/limits";
import {
  isAllowedMediaAttachmentReference,
  isCanonicalManagedSocialMediaUrl,
} from "../shared/media";
import {
  MESSAGE_PAGE_DEFAULT_LIMIT,
  MESSAGE_PAGE_MAX_LIMIT,
} from "../shared/message-pagination";
import { apiError } from "./api-error";
import { Mp4ValidationError, validateMp4Upload } from "./video-validation";

export const id = z.number().int().positive();
export const dateIdCursor = z.object({
  createdAt: z.string().datetime({ offset: true }),
  id,
});
export const feedPageCursor = dateIdCursor
  .extend({
    // JS Date truncates PostgreSQL microseconds; legacy callers may omit this exact companion.
    createdAtExact: z
      .string()
      .datetime({ offset: true })
      .regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/)
      .optional(),
  })
  .refine(
    (cursor) =>
      !cursor.createdAtExact ||
      new Date(cursor.createdAtExact).getTime() ===
        new Date(cursor.createdAt).getTime(),
    {
      message: "Exact timestamp must match the cursor's displayed timestamp",
    },
  );
export const pageLimit = z.number().int().positive().max(50).default(20);
export const shortText = z.string().trim().min(1).max(10_000);
export const optionalMediaUrl = z
  .string()
  .trim()
  .max(2_048)
  .refine(isAllowedMediaAttachmentReference, {
    message:
      "Media must be a canonical managed upload or an approved starter asset",
  })
  .optional();
export const sendMessageInput = z
  .object({
    conversationId: id,
    text: z.string().trim().max(10_000),
    media: optionalMediaUrl,
    /** Quote an earlier message in the same conversation. */
    replyToMessageId: id.optional(),
    // Optional for staged native clients. When supplied it makes retries durable and exact.
    clientMessageId: z
      .string()
      .min(16)
      .max(96)
      .regex(/^[A-Za-z0-9][A-Za-z0-9_-]*$/)
      .optional(),
  })
  .superRefine((value, issue) => {
    if (!value.text && !value.media) {
      issue.addIssue({
        code: "custom",
        message: "A message needs text or media",
        path: ["text"],
      });
    }
  });
export const messagesInput = z.object({
  conversationId: id,
  /** Fetches messages strictly older than this immutable message ID. */
  cursor: id.optional(),
  limit: z
    .number()
    .int()
    .positive()
    .max(MESSAGE_PAGE_MAX_LIMIT)
    .default(MESSAGE_PAGE_DEFAULT_LIMIT),
});
/** Acknowledgements must name an actually delivered message, never infer a wall-clock cursor. */
export const markReadInput = z.object({
  conversationId: id,
  throughMessageId: id,
});
export const conversationsInput = z.object({
  /** Legacy array shape is exact-thread only. Required input also fences typed callers. */
  conversationId: id,
  /** Optional actor affinity check; request context remains the identity authority. */
  viewerScope: id.optional(),
});
export const conversationsPageInput = z.object({
  viewerScope: id.optional(),
  search: z.string().trim().max(120).optional(),
  kind: z.enum(["direct", "circle"]).optional(),
  limit: z
    .number()
    .int()
    .min(1)
    .max(INBOX_PAGE_MAX_LIMIT)
    .default(INBOX_PAGE_DEFAULT_LIMIT),
  cursor: z
    .object({
      snapshot: z.string().refine(isInboxSnapshot),
      messageCeiling: z.number().int().nonnegative(),
      conversationCeiling: z.number().int().nonnegative(),
      activityId: z.number().int().nonnegative(),
      id,
      scope: z.string().regex(/^[a-f0-9]{64}$/),
    })
    .optional(),
});
export const ALLOWED_MIME_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "video/mp4",
] as const;
// Keep the client contract as `mimeType: string`, then reject every value outside this allowlist.
// Expo's asset picker correctly exposes MIME values at runtime but types them as a general string.
export const mimeType = z
  .string()
  .refine(
    (value) =>
      ALLOWED_MIME_TYPES.includes(value as (typeof ALLOWED_MIME_TYPES)[number]),
    {
      message: "Only JPEG, PNG, WEBP, and MP4 uploads are allowed",
    },
  );
export const MAX_BASE64_CHARACTERS = Math.ceil((MAX_UPLOAD_BYTES * 4) / 3) + 4;
export const MAX_RASTER_PIXELS = 16 * 1024 * 1024;
export const MAX_RASTER_OUTPUT_BYTES = MAX_UPLOAD_BYTES;
export const RASTER_PROCESSING_TIMEOUT_SECONDS = 5;
export const RASTER_FORMAT_BY_MIME = {
  "image/jpeg": "jpeg",
  "image/png": "png",
  "image/webp": "webp",
} as const;

export type RasterMimeType = keyof typeof RASTER_FORMAT_BY_MIME;
export type VerifiedMediaMimeType = RasterMimeType | "video/mp4";

export type VerifiedMediaUpload = {
  bytes: Buffer;
  mimeType: VerifiedMediaMimeType;
};

export const clientPublishId = z
  .string()
  .min(16)
  .max(96)
  .regex(/^[A-Za-z0-9][A-Za-z0-9_-]*$/);
export const recordingUpload = z.object({
  maxDurationSeconds: z.union([z.literal(30), z.literal(60)]),
});

export const createPostInput = z
  .object({
    text: z.string().trim().max(10_000),
    media: optionalMediaUrl,
    mediaType: z.enum(["text", "photo", "video"]),
    circleId: id.optional(),
    // Omission preserves legacy callers; the client owns retrying one generated operation ID.
    clientPublishId: clientPublishId.optional(),
    promptResponse: z.boolean().optional(),
    /** Managed poster image for a video post, uploaded with `purpose: "videoPoster"`. */
    mediaPoster: z
      .string()
      .trim()
      .max(2_048)
      .refine(isCanonicalManagedSocialMediaUrl, {
        message: "A video poster must be a managed image upload",
      })
      .optional(),
    /** Extra managed photos after the primary media (multi-photo posts). */
    mediaExtras: z
      .array(
        z
          .string()
          .trim()
          .max(2_048)
          .refine(isCanonicalManagedSocialMediaUrl, {
            message: "Each extra photo must be a managed upload",
          }),
      )
      .max(9)
      .optional(),
  })
  .superRefine((value, issue) => {
    if (value.mediaPoster && value.mediaType !== "video") {
      issue.addIssue({
        code: "custom",
        message: "Only video posts can have a poster image",
        path: ["mediaPoster"],
      });
    }
    if (value.mediaExtras?.length && value.mediaType !== "photo") {
      issue.addIssue({
        code: "custom",
        message: "Only photo posts can include extra images",
        path: ["mediaExtras"],
      });
    }
    if (!value.text && !value.media) {
      issue.addIssue({
        code: "custom",
        message: "A post needs text or media",
        path: ["text"],
      });
    }
    if (value.mediaType !== "text" && !value.media) {
      issue.addIssue({
        code: "custom",
        message: "Photo and video posts need media",
        path: ["media"],
      });
    }
    if (value.mediaType === "text" && value.media) {
      issue.addIssue({
        code: "custom",
        message: "Text posts cannot include media",
        path: ["media"],
      });
    }
  });

export function decodeBase64(base64: string): Buffer {
  const value = base64.trim();
  if (
    !value ||
    value.length > MAX_BASE64_CHARACTERS ||
    value.length % 4 !== 0
  ) {
    apiError("BAD_REQUEST", "Invalid or oversized base64 upload");
  }
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(value)) {
    apiError("BAD_REQUEST", "Invalid base64 upload");
  }
  const decoded = Buffer.from(value, "base64");
  if (!decoded.length || decoded.length > MAX_UPLOAD_BYTES) {
    apiError("BAD_REQUEST", "Upload must be between 1 byte and 20 MB");
  }
  // Buffer accepts some malformed padded values, so require a canonical round trip as well.
  if (decoded.toString("base64") !== value) {
    apiError("BAD_REQUEST", "Invalid base64 upload");
  }
  return decoded;
}

export function mediaValidationError(message: string): TRPCError {
  return new TRPCError({ code: "BAD_REQUEST", message });
}

/**
 * Performs the only accepted image admission path. Sharp fully decodes untrusted raster input,
 * rejects warnings/truncation, caps source pixels/channels and processing time, then emits a fresh
 * JPEG, PNG, or WebP buffer without caller-supplied metadata. The persisted MIME comes from this
 * verified exact-format result, never an untrusted file prefix.
 */
export async function validateMediaUpload(
  bytes: Buffer,
  declaredMimeType: string,
): Promise<VerifiedMediaUpload> {
  if (declaredMimeType === "video/mp4") {
    try {
      await validateMp4Upload(bytes);
      return { bytes, mimeType: "video/mp4" };
    } catch (error) {
      if (error instanceof Mp4ValidationError) {
        throw mediaValidationError(error.message);
      }
      throw mediaValidationError("MP4 upload could not be structurally parsed");
    }
  }

  if (!(declaredMimeType in RASTER_FORMAT_BY_MIME)) {
    throw mediaValidationError(
      "Only JPEG, PNG, WEBP, and MP4 uploads are allowed",
    );
  }
  const mimeType = declaredMimeType as RasterMimeType;
  const expectedFormat = RASTER_FORMAT_BY_MIME[mimeType];

  try {
    const image = sharp(bytes, {
      failOn: "warning",
      limitInputPixels: MAX_RASTER_PIXELS,
      limitInputChannels: 4,
      pages: 1,
      sequentialRead: true,
      unlimited: false,
    })
      .rotate()
      .timeout({ seconds: RASTER_PROCESSING_TIMEOUT_SECONDS });
    const metadata = await image.metadata();
    if (
      metadata.format !== expectedFormat ||
      !metadata.width ||
      !metadata.height ||
      metadata.width * metadata.height > MAX_RASTER_PIXELS
    ) {
      throw mediaValidationError(
        "Upload bytes do not match the declared MIME type",
      );
    }

    const normalized = await image
      .toFormat(
        expectedFormat,
        expectedFormat === "jpeg"
          ? { quality: 85, mozjpeg: true }
          : expectedFormat === "png"
            ? { adaptiveFiltering: true, compressionLevel: 9 }
            : { quality: 85, smartSubsample: true },
      )
      .toBuffer({ resolveWithObject: true });
    if (
      normalized.info.format !== expectedFormat ||
      !normalized.data.length ||
      normalized.data.length > MAX_RASTER_OUTPUT_BYTES
    ) {
      throw mediaValidationError("Normalized media exceeds the 20 MB limit");
    }

    return { bytes: normalized.data, mimeType };
  } catch (error) {
    if (error instanceof TRPCError) throw error;
    throw mediaValidationError("Upload is not a valid supported raster image");
  }
}

export function encodeVideoPoster(bytes: Buffer) {
  return sharp(bytes, {
    failOn: "warning",
    limitInputPixels: MAX_RASTER_PIXELS,
    pages: 1,
    unlimited: false,
  })
    .resize({
      width: MAX_VIDEO_POSTER_EDGE,
      height: MAX_VIDEO_POSTER_EDGE,
      fit: "inside",
      withoutEnlargement: true,
    })
    .flatten({ background: "#ffffff" })
    .jpeg({ quality: 80, mozjpeg: true })
    .timeout({ seconds: RASTER_PROCESSING_TIMEOUT_SECONDS })
    .toBuffer({ resolveWithObject: true });
}

/**
 * Admits a client-generated video poster. It goes through the same full raster validation as any
 * photo, then is resized to fit MAX_VIDEO_POSTER_EDGE and re-encoded as a JPEG no larger than
 * MAX_VIDEO_POSTER_BYTES, so feeds only ever fetch a small still before a video plays.
 */
export async function validateVideoPosterUpload(
  bytes: Buffer,
  declaredMimeType: string,
): Promise<VerifiedMediaUpload> {
  if (!(declaredMimeType in RASTER_FORMAT_BY_MIME)) {
    throw mediaValidationError(
      "A video poster must be a JPEG, PNG, or WEBP image",
    );
  }
  const verified = await validateMediaUpload(bytes, declaredMimeType);
  let poster: Awaited<ReturnType<typeof encodeVideoPoster>>;
  try {
    poster = await encodeVideoPoster(verified.bytes);
  } catch {
    throw mediaValidationError("Video poster could not be processed");
  }
  if (
    poster.info.format !== "jpeg" ||
    !poster.data.length ||
    poster.data.length > MAX_VIDEO_POSTER_BYTES ||
    poster.info.width > MAX_VIDEO_POSTER_EDGE ||
    poster.info.height > MAX_VIDEO_POSTER_EDGE
  ) {
    throw mediaValidationError("Video poster must be 1 MB or smaller");
  }
  return { bytes: poster.data, mimeType: "image/jpeg" };
}

/**
 * A category for a circle being created or edited. Case, surrounding space and older values
 * are accepted and stored as the category from the shared list; anything else is rejected.
 */
export const circleCategoryInput = z
  .string()
  .trim()
  .min(1)
  .max(80)
  .transform((value, ctx): CircleCategory => {
    const category = normalizeCircleCategory(value);
    if (category) return category;
    ctx.addIssue({
      code: "custom",
      message: `Choose one of: ${CIRCLE_CATEGORIES.join(", ")}`,
    });
    return z.NEVER;
  });

/**
 * Circles API. Public procedures expose only public content; every user-owned mutation uses
 * the starter's real session-backed protectedProcedure rather than accepting a caller user id.
 */
export const circlesPageInput = z.object({
  search: z.string().trim().max(120).optional(),
  category: z.string().trim().max(80).optional(),
  // Optional preserves every legacy directory caller while making the complete joined
  // collection, rather than only the loaded client page, an explicit server filter.
  joinedOnly: z.boolean().optional(),
  cursor: dateIdCursor
    .extend({
      createdAtExact: z
        .string()
        .datetime({ offset: true })
        .regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/)
        .optional(),
    })
    .refine(
      (cursor) =>
        !cursor.createdAtExact ||
        new Date(cursor.createdAtExact).getTime() ===
          new Date(cursor.createdAt).getTime(),
      {
        message: "Exact timestamp must match the cursor's displayed timestamp",
      },
    )
    .optional(),
  limit: pageLimit,
});

export const commentsPageInput = z.object({
  postId: id,
  // JS Date truncates PostgreSQL microseconds; preserve the exact companion across continuations.
  cursor: feedPageCursor.optional(),
  limit: pageLimit,
});

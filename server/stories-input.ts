import { z } from "zod";
import {
  STORY_RAIL_MAX_PAGE_SIZE,
  STORY_RAIL_PAGE_SIZE,
  STORY_TEXT_MAX_CODE_POINTS,
  storyTextCodePoints,
} from "../shared/stories";
import { managedSocialMediaKeyFromUrl } from "../shared/media";
import { apiError } from "./api-error";
import { infiniteQueryDirection } from "./infinite-query-input";

export const storyIdentifier = z.number().int().positive().max(2_147_483_647);
export const storyOperationId = z
  .string()
  .regex(
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
  );
export const storyCreateInput = z
  .object({
    viewerScope: storyIdentifier,
    operationId: storyOperationId,
    text: z
      .string()
      .trim()
      .refine(
        (value) =>
          !value.includes("\u0000") &&
          storyTextCodePoints(value) <= STORY_TEXT_MAX_CODE_POINTS,
        "Story text is too long or invalid",
      ),
    media: z
      .string()
      .max(2048)
      .refine(
        (value) => managedSocialMediaKeyFromUrl(value) !== null,
        "Use a canonical managed upload",
      )
      .optional(),
    mediaType: z.enum(["text", "photo", "video"]),
    circleId: storyIdentifier.optional(),
  })
  .strict()
  .superRefine((value, context) => {
    if (
      (value.mediaType === "text" &&
        (value.media !== undefined || !value.text)) ||
      (value.mediaType !== "text" && !value.media)
    ) {
      context.addIssue({
        code: "custom",
        message: "A story needs text or matching media",
        path: ["media"],
      });
    }
  });
export const storyCursorInput = z
  .object({
    latestAt: z
      .string()
      .datetime({ precision: undefined, offset: true })
      .max(40),
    authorId: storyIdentifier,
  })
  .strict();
export const storiesRailInput = z
  .object({
    viewerScope: storyIdentifier.nullable().optional(),
    limit: z
      .number()
      .int()
      .min(1)
      .max(STORY_RAIL_MAX_PAGE_SIZE)
      .default(STORY_RAIL_PAGE_SIZE),
    cursor: storyCursorInput.optional(),
    direction: infiniteQueryDirection,
  })
  .strict();
export const storiesAuthorInput = z
  .object({ viewerScope: storyIdentifier, authorId: storyIdentifier })
  .strict();
export const storyWriteInput = z
  .object({ viewerScope: storyIdentifier, storyId: storyIdentifier })
  .strict();

/** Viewer scope is an account affinity check, never authority to select another actor. */
export function assertStoriesViewerScope(
  viewerScope: number | null | undefined,
  viewerId: number | null,
): void {
  if (viewerScope !== undefined && viewerScope !== viewerId) {
    apiError("FORBIDDEN", "Account changed. Please try again.");
  }
}
export function parseStoriesInput<T>(schema: z.ZodType<T>, input: unknown): T {
  const parsed = schema.safeParse(input);
  if (!parsed.success) apiError("BAD_REQUEST", "Invalid Stories input");
  return parsed.data;
}

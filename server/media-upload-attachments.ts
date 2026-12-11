import { eq, or } from "drizzle-orm";
import { streams } from "../drizzle/live-schema";
import { circles, messages, posts, profiles } from "../drizzle/schema";
import type { CirclesTransaction } from "./db";
import { hasPostExtraMediaReference } from "./post-extra-media";
import { hasPostVideoPosterReference } from "./post-video-posters";
import { hasStoryMediaAttachment } from "./story-media-references";

/** Caller must hold the socialUploads row lock before inspecting references. */
export async function hasMediaUploadAttachment(
  transaction: CirclesTransaction,
  media: string,
): Promise<boolean> {
  const references = await Promise.all([
    transaction
      .select({ id: profiles.id })
      .from(profiles)
      .where(or(eq(profiles.avatar, media), eq(profiles.cover, media)))
      .limit(1),
    transaction
      .select({ id: circles.id })
      .from(circles)
      .where(eq(circles.image, media))
      .limit(1),
    transaction
      .select({ id: posts.id })
      .from(posts)
      .where(eq(posts.media, media))
      .limit(1),
    transaction
      .select({ id: messages.id })
      .from(messages)
      .where(eq(messages.media, media))
      .limit(1),
    transaction
      .select({ id: streams.id })
      .from(streams)
      .where(eq(streams.thumbnail, media))
      .limit(1),
  ]);
  return (
    references.some((rows) => rows.length > 0) ||
    (await hasStoryMediaAttachment(transaction, media)) ||
    (await hasPostVideoPosterReference(transaction, media)) ||
    (await hasPostExtraMediaReference(transaction, media))
  );
}

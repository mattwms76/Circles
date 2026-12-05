import { eq, or } from "drizzle-orm";
import { streams } from "../drizzle/live-schema";
import { circles, messages, posts, profiles } from "../drizzle/schema";
import type { CirclesTransaction } from "./db";
import { hasPostVideoPosterReference } from "./post-video-posters";
import { hasStoryMediaAttachment } from "./story-media-references";

/**
 * Physical references, deliberately independent of serving visibility. Caller holds the
 * socialUploads row lock. Serialize reads on this single PostgreSQL transaction client.
 */
export async function hasMediaUploadAttachment(
  transaction: CirclesTransaction,
  media: string,
): Promise<boolean> {
  const references = [
    await transaction
      .select({ id: profiles.id })
      .from(profiles)
      .where(or(eq(profiles.avatar, media), eq(profiles.cover, media)))
      .limit(1),
    await transaction
      .select({ id: circles.id })
      .from(circles)
      .where(eq(circles.image, media))
      .limit(1),
    await transaction
      .select({ id: posts.id })
      .from(posts)
      .where(eq(posts.media, media))
      .limit(1),
    await transaction
      .select({ id: messages.id })
      .from(messages)
      .where(eq(messages.media, media))
      .limit(1),
    await transaction
      .select({ id: streams.id })
      .from(streams)
      .where(eq(streams.thumbnail, media))
      .limit(1),
  ];
  return (
    references.some((rows) => rows.length > 0) ||
    (await hasStoryMediaAttachment(transaction, media)) ||
    (await hasPostVideoPosterReference(transaction, media))
  );
}

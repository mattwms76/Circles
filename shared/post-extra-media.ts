/** Extra photos beyond the primary posts.media slot (migration 0073). */
export const POST_EXTRA_MEDIA_MAX = 9;

/** Primary media plus extras, capped for API and client use. */
export const POST_MEDIA_TOTAL_MAX = 1 + POST_EXTRA_MEDIA_MAX;

export type PostMediaGallery = {
  /** The first / primary photo or video (posts.media). */
  primary: string | null;
  /** Additional photos in display order (1-based positions). */
  extras: string[];
};

/** Flattens primary + extras into one ordered gallery for the feed card. */
export function flattenPostMedia(gallery: PostMediaGallery): string[] {
  const items: string[] = [];
  if (gallery.primary) items.push(gallery.primary);
  for (const url of gallery.extras) {
    if (url && !items.includes(url)) items.push(url);
  }
  return items;
}

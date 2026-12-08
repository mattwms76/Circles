/**
 * Multi-photo selection helpers for the create composer.
 * Keeps the first asset as the primary posts.media slot and the rest as extras.
 */
import { POST_EXTRA_MEDIA_MAX } from "../shared/post-extra-media";

export type PickedMediaAsset = {
  uri: string;
  type?: string | null;
  mimeType?: string | null;
  fileSize?: number | null;
  width?: number | null;
  height?: number | null;
  duration?: number | null;
  base64?: string | null;
};

export type MultiPhotoSelection = {
  primary: PickedMediaAsset;
  extras: PickedMediaAsset[];
};

/** Splits a multi-select ImagePicker result into primary + extras (photos only). */
export function splitMultiPhotoSelection(
  assets: readonly PickedMediaAsset[],
): MultiPhotoSelection | null {
  const photos = assets.filter((asset) => {
    const mime = (asset.mimeType || "").toLowerCase();
    const type = (asset.type || "").toLowerCase();
    if (type === "video" || mime.startsWith("video/")) return false;
    return Boolean(asset.uri);
  });
  if (!photos.length) return null;
  return {
    primary: photos[0]!,
    extras: photos.slice(1, 1 + POST_EXTRA_MEDIA_MAX),
  };
}

export function multiPhotoSelectionCount(
  selection: MultiPhotoSelection,
): number {
  return 1 + selection.extras.length;
}

/**
 * Limits that more than one layer (client, server, validators) must agree on.
 * Each value lives here once; importing it keeps the layers from drifting apart.
 */

/** Largest photo or video a person can upload (20 MB). */
export const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;

/** How long a live host's lease lasts before another heartbeat is required. */
export const HOST_LEASE_MS = 45_000;

/** Maximum characters in a circle's weekly prompt. */
export const CIRCLE_PROMPT_MAX = 180;

/**
 * "Last signed in" is refreshed at most this often per account instead of on every
 * authenticated request.
 */
export const LAST_SIGNED_IN_REFRESH_MS = 5 * 60 * 1000;

/** MP4 container-parser bounds shared by the client recorder check and the server validator. */
export const MP4_PARSER_LIMITS = {
  maxTopLevelBoxes: 16,
  maxMoovBytes: 4 * 1024 * 1024,
  maxTracks: 4,
  maxTrackSamples: 120_000,
} as const;

/**
 * Largest stored video poster (1 MiB). The client grabs one frame at roughly 720p and the server
 * re-encodes it to a bounded JPEG, so a real poster is usually well under 200 KB.
 */
export const MAX_VIDEO_POSTER_BYTES = 1024 * 1024;

/** Longest poster edge the server keeps after re-encoding; matches the 720p video target. */
export const MAX_VIDEO_POSTER_EDGE = 1280;

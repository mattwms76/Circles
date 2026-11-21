/** Live streaming limits and lease windows. Pure constants: no database or router imports. */
import { HOST_LEASE_MS } from "../shared/limits";

export const MAX_SIGNAL_BYTES = 32_768;
export const MAX_ICE_CANDIDATE_BYTES = 8_192;
export const MAX_ICE_SDP_MID_BYTES = 256;
/** Direct P2P fans out a media stream per viewer; this is deliberately not SFU scalability. */
export const P2P_VIEWER_LIMIT = 4;
/** One signal poll has a small, bounded protocol work unit. */
export const MAX_LIVE_SIGNAL_BATCH = 64;
/** Expiry prevents an abandoned participant from retaining durable signals indefinitely. */
export const LIVE_SIGNAL_TTL_MS = 2 * 60_000;
export const MAX_LIVE_SIGNALS_PER_STREAM = 512;
export const MAX_LIVE_SIGNALS_PER_PARTICIPANT = 128;
export const LIVE_SIGNAL_RATE_WINDOW_MS = 10_000;
export const MAX_LIVE_SIGNALS_PER_PARTICIPANT_PER_WINDOW = 48;
/** Provisional setup heartbeats cannot keep an unready stream alive forever. */
export const HOST_SETUP_DEADLINE_MS = 90_000;
/** A crashed host disappears quickly without requiring a browser unload event. */
export { HOST_LEASE_MS };
/** Viewer counts and signaling do not retain abandoned browser sessions. */
export const VIEWER_LEASE_MS = 30_000;

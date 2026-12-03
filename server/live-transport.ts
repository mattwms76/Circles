import {
  loadLiveKitConfiguration,
  type LiveKitConfiguration,
} from "./livekit-config";
import { P2P_VIEWER_LIMIT } from "./live-limits";
import { loadTurnConfiguration, type TurnConfiguration } from "./turn-config";

/**
 * Server-side media transport selection. The client never chooses: it uses
 * whatever the authenticated join response names.
 *
 * - "sfu": LiveKit is configured. The host publishes once; LiveKit fans out and
 *   handles its own TURN/ICE. P2P TURN is not loaded at all.
 * - "p2p": LiveKit is absent. The original direct host-to-viewer star, which in
 *   production requires a TURN relay (loadTurnConfiguration throws otherwise).
 */
export type LiveMediaTransport =
  | Readonly<{
      kind: "sfu";
      livekit: LiveKitConfiguration;
      viewerLimit: number;
    }>
  | Readonly<{
      kind: "p2p";
      turn: TurnConfiguration | null;
      viewerLimit: number;
    }>;

export type LiveMediaTransportKind = LiveMediaTransport["kind"];

type TransportEnvironment = Parameters<typeof loadLiveKitConfiguration>[0] &
  Parameters<typeof loadTurnConfiguration>[0];

/** Throws a provider configuration error; callers map it to an unavailable live surface. */
export function loadLiveMediaTransport(
  env: TransportEnvironment = process.env as TransportEnvironment,
): LiveMediaTransport {
  const livekit = loadLiveKitConfiguration(env);
  if (livekit) {
    return Object.freeze({
      kind: "sfu" as const,
      livekit,
      viewerLimit: livekit.viewerLimit,
    });
  }
  return Object.freeze({
    kind: "p2p" as const,
    turn: loadTurnConfiguration(env),
    viewerLimit: P2P_VIEWER_LIMIT,
  });
}

/**
 * Value-free readiness view. `configured` is true only when a production-grade
 * transport is ready: LiveKit, or P2P with a validated TURN relay.
 */
export function describeLiveMediaTransport(
  env: TransportEnvironment = process.env as TransportEnvironment,
): Readonly<{ configured: boolean; kind: LiveMediaTransportKind | null }> {
  try {
    const transport = loadLiveMediaTransport(env);
    return {
      configured: transport.kind === "sfu" || transport.turn !== null,
      kind: transport.kind,
    };
  } catch {
    return { configured: false, kind: null };
  }
}

export function isLiveAudienceAtCapacity(
  activeViewerCount: number,
  transport: Pick<LiveMediaTransport, "viewerLimit">,
): boolean {
  return activeViewerCount >= transport.viewerLimit;
}

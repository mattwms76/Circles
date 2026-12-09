import { TRPCError } from "@trpc/server";
import type { ApiErrorReason } from "../shared/error-reasons";
import { z } from "zod";
import { activeHostLeases } from "../drizzle/live-schema";

import { isLiveCircleParticipantRole } from "../shared/live-peer-authority";
import type { CirclesDatabase } from "./db";

import {
  loadLiveMediaTransport,
  type LiveMediaTransport,
  type LiveMediaTransportKind,
} from "./live-transport";
import {
  createLiveSfuCredentials,
  LiveKitConfigurationError,
  type LiveSfuCredentials,
} from "./livekit-config";
import { TurnConfigurationError, type TurnConfiguration } from "./turn-config";
import { issueTurnIceConfiguration } from "./turn-credentials";

import { ApiErrorReasonCause, apiError } from "./api-error";
import {
  HOST_LEASE_MS,
  MAX_ICE_CANDIDATE_BYTES,
  MAX_ICE_SDP_MID_BYTES,
  MAX_LIVE_SIGNALS_PER_PARTICIPANT,
  MAX_LIVE_SIGNALS_PER_PARTICIPANT_PER_WINDOW,
  MAX_LIVE_SIGNALS_PER_STREAM,
  MAX_SIGNAL_BYTES,
  P2P_VIEWER_LIMIT,
  VIEWER_LEASE_MS,
} from "./live-limits";
import { signalKind } from "./live-schemas";

/** What a live procedure needs from the request: the authenticated, age-gated viewer. */
export type LiveContext = { user: { id: number } };

export type SignalKind = z.infer<typeof signalKind>;
export type LiveSignalKind = SignalKind | "join" | "leave";
export type CircleMembershipRole = "owner" | "moderator" | "member" | "pending";
export type LiveDatabase = CirclesDatabase;
export type LiveTransaction = Parameters<
  Parameters<LiveDatabase["transaction"]>[0]
>[0];
export type LiveReadDatabase = LiveDatabase | LiveTransaction;
export type ActiveHostLease = typeof activeHostLeases.$inferSelect;

/** Strict boundary keeps an expired lease expired at exactly its cutoff. */
function hasActiveLease(
  lastSeenAt: Date | null | undefined,
  now: number,
  leaseMs: number,
): boolean {
  return !!lastSeenAt && lastSeenAt.getTime() > now - leaseMs;
}

export function hasActiveHostLease(
  lastHeartbeatAt: Date | null | undefined,
  now = Date.now(),
): boolean {
  return hasActiveLease(lastHeartbeatAt, now, HOST_LEASE_MS);
}

/** The lease may be released only by the stream that currently owns it. */
export function hostLeaseBelongsToStream(
  leaseStreamId: number | null,
  streamId: number,
): boolean {
  return leaseStreamId === streamId;
}

export function hasActiveViewerLease(
  viewer: { leftAt: Date | null; lastSeenAt: Date | null | undefined },
  now = Date.now(),
): boolean {
  return (
    viewer.leftAt === null &&
    hasActiveLease(viewer.lastSeenAt, now, VIEWER_LEASE_MS)
  );
}

export function isP2pAudienceAtCapacity(activeViewerCount: number): boolean {
  return activeViewerCount >= P2P_VIEWER_LIMIT;
}

/**
 * This predicate is evaluated with the stream row locked, immediately before
 * an insert. It limits both retained rows and burst work per participant.
 */
export function wouldExceedLiveSignalQuota(input: {
  streamSignals: number;
  participantSignals: number;
  recentParticipantSignals: number;
}): boolean {
  return (
    input.streamSignals >= MAX_LIVE_SIGNALS_PER_STREAM ||
    input.participantSignals >= MAX_LIVE_SIGNALS_PER_PARTICIPANT ||
    input.recentParticipantSignals >=
      MAX_LIVE_SIGNALS_PER_PARTICIPANT_PER_WINDOW
  );
}

/** Hosting is a member capability even when a circle is publicly readable. */
export function canHostCircleRole(
  role: CircleMembershipRole | string | null | undefined,
): boolean {
  return isLiveCircleParticipantRole(role);
}

/**
 * Pure authorization rule used by the signal mutation. The sender identity is
 * always derived from the session; callers never submit a fromId.
 */
export function canSendSignal(input: {
  streamIsLive: boolean;
  hostId: number;
  senderId: number;
  recipientId: number;
  kind: SignalKind;
  recipientIsActiveViewer: boolean;
  senderIsActiveViewer: boolean;
  senderHasJoinedCurrentHostGeneration?: boolean;
}): boolean {
  if (!input.streamIsLive) return false;

  if (input.senderId === input.hostId) {
    return (
      input.recipientId !== input.hostId &&
      input.recipientIsActiveViewer &&
      (input.kind === "offer" || input.kind === "ice")
    );
  }

  return (
    input.senderIsActiveViewer &&
    input.senderHasJoinedCurrentHostGeneration !== false &&
    input.recipientId === input.hostId &&
    (input.kind === "answer" || input.kind === "ice")
  );
}

type LiveSignalSession = {
  generation: number;
  cursor: number;
};

/** A replaced media lifecycle cannot read or write through its old generation. */
export function hasCurrentLiveSignalGeneration(
  presentedGeneration: number,
  currentGeneration: number | null,
): boolean {
  return (
    currentGeneration !== null && presentedGeneration === currentGeneration
  );
}

/** Defense in depth for the SQL generation/cursor predicates in signals. */
export function isLiveSignalVisibleToSession(
  signal: { id: number; toGeneration: number },
  session: LiveSignalSession,
): boolean {
  return (
    signal.id > session.cursor && signal.toGeneration === session.generation
  );
}

/** The generation-bound lifecycle a join transaction committed, before media credentials. */
export type LiveJoinGrant = Readonly<{
  streamId: number;
  hostId: number;
  generation: number;
  hostGeneration: number;
  signalCursor: number;
  userId: number;
  /** Set when this join is an active co-host on a LiveKit room. */
  mediaRole?: "cohost";
}>;

type LiveJoinSession = Readonly<{
  hostId: number;
  generation: number;
  hostGeneration: number;
  signalCursor: number;
  /** Server-selected media transport; the client never chooses. */
  transport: LiveMediaTransportKind;
  /** host, cohost, or viewer. Absent only on older in-process callers. */
  role: "host" | "cohost" | "viewer";
  /** Short-lived P2P relay credentials (null for SFU and non-production STUN). */
  ice: Awaited<ReturnType<typeof issueTurnIceConfiguration>>;
  /** Short-lived, room-scoped LiveKit credentials (null for P2P). */
  sfu: LiveSfuCredentials | null;
}>;

/**
 * Media credentials are minted only after the join transaction committed the
 * caller's authorized generation, and outside it, so a provider request never
 * holds stream or circle row locks. Neither path exposes a server secret.
 */
export async function issueLiveJoinSession(
  grant: LiveJoinGrant,
  transport: LiveMediaTransport,
): Promise<LiveJoinSession> {
  const role: "host" | "cohost" | "viewer" =
    grant.userId === grant.hostId
      ? "host"
      : grant.mediaRole === "cohost" && transport.kind === "sfu"
        ? "cohost"
        : "viewer";
  const base = {
    hostId: grant.hostId,
    generation: grant.generation,
    hostGeneration: grant.hostGeneration,
    signalCursor: grant.signalCursor,
    role,
  };
  try {
    if (transport.kind === "sfu") {
      return {
        ...base,
        transport: "sfu",
        ice: null,
        sfu: await createLiveSfuCredentials({
          config: transport.livekit,
          streamId: grant.streamId,
          userId: grant.userId,
          hostId: grant.hostId,
          role,
          generation: grant.generation,
        }),
      };
    }
    return {
      ...base,
      transport: "p2p",
      ice: await issueTurnIceConfiguration(grant.userId, transport.turn),
      sfu: null,
    };
  } catch (error) {
    if (
      error instanceof TurnConfigurationError ||
      error instanceof LiveKitConfigurationError
    ) {
      unavailable();
    }
    throw error;
  }
}

/** Relay-only refresh for a P2P session, with the same error mapping as join. */
export async function issueLiveRelayIceConfiguration(
  userId: number,
  turn: TurnConfiguration | null,
) {
  try {
    return await issueTurnIceConfiguration(userId, turn);
  } catch (error) {
    if (error instanceof TurnConfigurationError) unavailable();
    throw error;
  }
}

export function unavailable(): never {
  apiError("SERVICE_UNAVAILABLE", "Live streaming is temporarily unavailable.");
}

/**
 * Selects the media transport for one live operation. Malformed provider
 * settings disable live calls only.
 */
export function loadLiveTransport(): LiveMediaTransport {
  try {
    return loadLiveMediaTransport();
  } catch (error) {
    if (
      error instanceof TurnConfigurationError ||
      error instanceof LiveKitConfigurationError
    ) {
      unavailable();
    }
    throw error;
  }
}

export function notFound(): never {
  apiError("NOT_FOUND", "Live stream not found.");
}

export function forbidden(
  message = "You are not allowed to access this live stream.",
  reason?: ApiErrorReason,
): never {
  throw new TRPCError({
    code: "FORBIDDEN",
    message,
    ...(reason ? { cause: new ApiErrorReasonCause(reason) } : {}),
  });
}

export function signalPayloadIsValid(
  kind: SignalKind,
  payload: string,
): boolean {
  try {
    if (Buffer.byteLength(payload, "utf8") > MAX_SIGNAL_BYTES) return false;
    const value: unknown = JSON.parse(payload);
    if (!value || typeof value !== "object" || Array.isArray(value))
      return false;
    const signal = value as Record<string, unknown>;
    const liveOfferEpoch = signal.liveOfferEpoch;
    if (
      liveOfferEpoch !== undefined &&
      (typeof liveOfferEpoch !== "number" ||
        !Number.isInteger(liveOfferEpoch) ||
        liveOfferEpoch <= 0)
    ) {
      return false;
    }

    if (kind === "ice") {
      return (
        typeof signal.candidate === "string" &&
        signal.candidate.length > 0 &&
        Buffer.byteLength(signal.candidate, "utf8") <=
          MAX_ICE_CANDIDATE_BYTES &&
        (signal.sdpMid === null ||
          signal.sdpMid === undefined ||
          (typeof signal.sdpMid === "string" &&
            Buffer.byteLength(signal.sdpMid, "utf8") <=
              MAX_ICE_SDP_MID_BYTES)) &&
        (signal.sdpMLineIndex === null ||
          signal.sdpMLineIndex === undefined ||
          (typeof signal.sdpMLineIndex === "number" &&
            Number.isInteger(signal.sdpMLineIndex) &&
            signal.sdpMLineIndex >= 0))
      );
    }

    return (
      signal.type === kind &&
      typeof signal.sdp === "string" &&
      signal.sdp.length > 0 &&
      Buffer.byteLength(signal.sdp, "utf8") <= MAX_SIGNAL_BYTES
    );
  } catch {
    return false;
  }
}

/** Pure live admission, lease, readiness, and signaling rules. No database I/O. */
import type { z } from "zod";
import type { Stream } from "../drizzle/live-schema";
import { isLiveCircleParticipantRole } from "../shared/live-peer-authority";
import type { signalKind } from "./live-schemas";
import {
  HOST_LEASE_MS,
  VIEWER_LEASE_MS,
  P2P_VIEWER_LIMIT,
  MAX_SIGNAL_BYTES,
  MAX_ICE_CANDIDATE_BYTES,
  MAX_ICE_SDP_MID_BYTES,
  MAX_LIVE_SIGNALS_PER_STREAM,
  MAX_LIVE_SIGNALS_PER_PARTICIPANT,
  MAX_LIVE_SIGNALS_PER_PARTICIPANT_PER_WINDOW,
} from "./live-limits";

export type SignalKind = z.infer<typeof signalKind>;
export type LiveSignalKind = SignalKind | "join" | "leave";
export type CircleMembershipRole = "owner" | "moderator" | "member" | "pending";

/** Strict boundary keeps an expired lease expired at exactly its cutoff. */
export function hasActiveLease(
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

export type LiveSignalSession = {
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

export function streamHasActiveHostLease(
  stream: Stream,
  now = Date.now(),
): boolean {
  return (
    stream.status === "live" && hasActiveHostLease(stream.lastHeartbeatAt, now)
  );
}

export function isValidDate(value: Date | null | undefined): value is Date {
  return value instanceof Date && Number.isFinite(value.getTime());
}

export function streamIsReadyAndActive(
  stream: Stream,
  now = Date.now(),
): boolean {
  return streamHasActiveHostLease(stream, now) && isValidDate(stream.readyAt);
}

/**
 * A discovery response is allowed to show a live indicator only while the
 * ready stream's host lease is still current. Malformed timestamps fail closed
 * rather than creating an unbounded or fabricated indicator.
 */
export function liveAvailability(
  stream: Stream,
  now: number,
): {
  liveReady: boolean;
  liveExpiresAt: string | null;
} {
  if (!streamIsReadyAndActive(stream, now)) {
    return { liveReady: false, liveExpiresAt: null };
  }

  const heartbeatMs = stream.lastHeartbeatAt.getTime();
  const expiresAt = new Date(heartbeatMs + HOST_LEASE_MS);
  if (!isValidDate(expiresAt)) {
    return { liveReady: false, liveExpiresAt: null };
  }

  return { liveReady: true, liveExpiresAt: expiresAt.toISOString() };
}

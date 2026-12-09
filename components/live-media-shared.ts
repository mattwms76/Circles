/**
 * Pieces of the live-video transport that are identical on web and native.
 * Platform files (live-media.web.tsx / live-media.native.tsx) own the actual
 * RTCPeerConnection handling; everything here is platform-neutral.
 */
import {
  createLiveIceConfiguration,
  isLiveOfferEpoch,
  type LiveTurnCredentials,
} from "../lib/live-ice";
import type { A26LiveMediaPhaseChange } from "../lib/live-media-state";
import type { LivePeerAuthorityViewer } from "../shared/live-peer-authority";
import type { LiveHostLease } from "./live-ui";
import type { LiveSfuCredentials } from "./live-sfu-room";
import { t } from "../lib/i18n";

export type LiveMediaProps = {
  streamId: number;
  host: boolean;
  currentUserId: number | null;
  /** Route owns the detailed error announcement and recovery action. */
  errorRecoveryInRoute?: boolean;
  onError?: (message: string) => void;
  /** Hosts receive their owned join generation; viewers receive no argument. */
  onReady?: (generation?: number) => void;
  /** Hosts receive only their current authenticated join lease before readiness. */
  onHostLease?: (lease: LiveHostLease) => void;
  /** Current adapter lifecycle transition; route state must reject stale generations. */
  onMediaPhaseChange?: (change: A26LiveMediaPhaseChange) => void;
};

export type SignalKind = "join" | "offer" | "answer" | "ice" | "leave";
export type Signal = {
  id: number;
  fromId: number;
  toId: number | null;
  kind: SignalKind;
  fromGeneration: number;
  payload: string;
};

export const MAX_VIEWER_REJOIN_ATTEMPTS = 2;
export const VIEWER_REJOIN_BASE_DELAY_MS = 700;
// Must expire before the server's setup deadline; this is not a broadcast-ready lease.
export const HOST_SETUP_CLIENT_DEADLINE_MS = 85_000;

export function messageFor(_error: unknown): string {
  return t("live.weCouldntConnectToTheLive");
}

/** Mutable ICE server list for an RTCPeerConnection configuration. */
export function liveIceServerList(relay: LiveTurnCredentials | null) {
  const configuration = createLiveIceConfiguration(relay);
  return configuration.iceServers.map((server) => ({
    urls: [...server.urls],
    ...(server.username === undefined ? {} : { username: server.username }),
    ...(server.credential === undefined
      ? {}
      : { credential: server.credential }),
    ...(server.credentialType === undefined
      ? {}
      : { credentialType: server.credentialType }),
  }));
}

/** Validates a signalled session description and returns the parsed object. */
export function parseDescriptionFields(
  payload: string,
  type: "offer" | "answer",
): { type: "offer" | "answer"; sdp: string; liveOfferEpoch?: number } {
  const value: unknown = JSON.parse(payload);
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new Error("Invalid session description.");
  const description = value as {
    type?: unknown;
    sdp?: unknown;
    liveOfferEpoch?: unknown;
  };
  if (description.type !== type || typeof description.sdp !== "string") {
    throw new Error("Invalid session description.");
  }
  if (
    description.liveOfferEpoch !== undefined &&
    !isLiveOfferEpoch(description.liveOfferEpoch)
  ) {
    throw new Error("Invalid live offer epoch.");
  }
  return value as {
    type: "offer" | "answer";
    sdp: string;
    liveOfferEpoch?: number;
  };
}

/** Validates a signalled ICE candidate and returns the parsed object. */
export function parseCandidateFields(payload: string): {
  candidate: string;
  sdpMid?: string | null;
  sdpMLineIndex?: number | null;
  liveOfferEpoch?: number;
} {
  const value: unknown = JSON.parse(payload);
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new Error("Invalid ICE candidate.");
  const candidate = value as {
    candidate?: unknown;
    liveOfferEpoch?: unknown;
  };
  if (typeof candidate.candidate !== "string" || !candidate.candidate) {
    throw new Error("Invalid ICE candidate.");
  }
  if (
    candidate.liveOfferEpoch !== undefined &&
    !isLiveOfferEpoch(candidate.liveOfferEpoch)
  ) {
    throw new Error("Invalid live offer epoch.");
  }
  return value as {
    candidate: string;
    sdpMid?: string | null;
    sdpMLineIndex?: number | null;
    liveOfferEpoch?: number;
  };
}

/** The subset of the live tRPC client the transport uses. */
export type LiveApi = {
  live: {
    join: {
      mutate(input: { streamId: number }): Promise<{
        hostId: number;
        generation: number;
        hostGeneration: number;
        signalCursor: number;
        ice: LiveTurnCredentials | null;
        /** Server-selected media transport; absent from legacy servers (P2P). */
        transport?: "sfu" | "p2p";
        /** Co-host joins publish. Absent on older servers, which stay viewers. */
        role?: "host" | "cohost" | "viewer";
        sfu?: LiveSfuCredentials | null;
      }>;
    };
    relay: {
      query(input: { streamId: number; generation: number }): Promise<{
        ice: LiveTurnCredentials | null;
      }>;
    };
    peerAuthority: {
      query(input: { streamId: number; generation: number }): Promise<{
        viewers: LivePeerAuthorityViewer[];
      }>;
    };
    leave: {
      mutate(input: {
        streamId: number;
        generation: number;
      }): Promise<{ success: true }>;
    };
    end: {
      mutate(input: {
        streamId: number;
        generation: number;
      }): Promise<{ success: true }>;
    };
    heartbeat: {
      mutate(input: {
        streamId: number;
        ready?: boolean;
        setup?: true;
        generation: number;
      }): Promise<{ success: true }>;
    };
    signals: {
      query(input: {
        streamId: number;
        generation: number;
        afterId?: number;
      }): Promise<Signal[]>;
    };
    signal: {
      mutate(input: {
        streamId: number;
        toId: number;
        kind: "offer" | "answer" | "ice";
        generation: number;
        payload: string;
      }): Promise<{ success: true }>;
    };
  };
};

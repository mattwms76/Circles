/**
 * Platform-neutral core of the live-video transport. The web and native adapters
 * (live-media.web.tsx / live-media.native.tsx) own the RTCPeerConnection handling and media
 * acquisition; this factory owns the session state and the lifecycle functions that were
 * previously duplicated verbatim in both adapters: media phase reporting, terminal handling,
 * generation capture, relay credential refresh and host peer reconciliation.
 */
import {
  LIVE_RELAY_REFRESH_SKEW_MS,
  liveRelayExpiryMs,
  liveRelayNeedsRefresh,
  type LiveTurnCredentials,
} from "../lib/live-ice";
import { shouldPreserveLiveParticipantReadiness } from "../lib/live-media-recovery";
import type {
  A26LiveMediaPhase,
  A26LiveMediaPhaseChange,
} from "../lib/live-media-state";
import { liveHostPeerIdsToEvict } from "../lib/live-peer-authority";
import type { LivePeerAuthorityViewer } from "../shared/live-peer-authority";
import type { LiveHostLease } from "./live-ui";
import { terminateLiveTransportForError } from "./live-media-terminal";
import { messageFor, type LiveApi } from "./live-media-shared";

type PeerHandler = ((event: never) => void) | null;

/** What the core needs from an adapter's peer record. */
export type LiveCorePeer<TConfig> = {
  connection: {
    onicecandidate: PeerHandler;
    ontrack: PeerHandler;
    onconnectionstatechange: PeerHandler;
    close(): void;
    setConfiguration(configuration: TConfig): void;
  };
  viewerGeneration: number | null;
};

export type LiveMediaCallbacks = {
  onError?: (message: string) => void;
  onReady?: (generation?: number) => void;
  onHostLease?: (lease: LiveHostLease) => void;
  onMediaPhaseChange?: (change: A26LiveMediaPhaseChange) => void;
};

/** Mutable session state shared by the core and the adapter that owns the RTC objects. */
export type LiveMediaState<TConfig> = {
  active: boolean;
  joined: boolean;
  polling: boolean;
  pollTimer: ReturnType<typeof setInterval> | undefined;
  heartbeatTimer: ReturnType<typeof setInterval> | undefined;
  relayRefreshTimer: ReturnType<typeof setTimeout> | undefined;
  viewerRecoveryTimer: ReturnType<typeof setTimeout> | undefined;
  setupDeadlineTimer: ReturnType<typeof setTimeout> | undefined;
  relayRefreshPromise: Promise<void> | null;
  relay: LiveTurnCredentials | null;
  iceConfiguration: TConfig | null;
  relayVersion: number;
  cursor: number;
  generation: number | null;
  hostId: number | null;
  hostGeneration: number | null;
  viewerRestarting: boolean;
  viewerGenerationUnavailable: boolean;
  /** Invalidate requests immediately, even before leave has completed. */
  generationOperation: number;
  viewerRecoveryAttempts: number;
  viewerMediaReady: boolean;
  hostMediaReady: boolean;
  terminal: boolean;
  authorizedHostViewers: readonly LivePeerAuthorityViewer[];
  hostedStreamEndPromise: Promise<void> | null;
};

export function createLiveMediaState<TConfig>(): LiveMediaState<TConfig> {
  return {
    active: true,
    joined: false,
    polling: false,
    pollTimer: undefined,
    heartbeatTimer: undefined,
    relayRefreshTimer: undefined,
    viewerRecoveryTimer: undefined,
    setupDeadlineTimer: undefined,
    relayRefreshPromise: null,
    relay: null,
    iceConfiguration: null,
    relayVersion: 0,
    cursor: 0,
    generation: null,
    hostId: null,
    hostGeneration: null,
    viewerRestarting: false,
    viewerGenerationUnavailable: false,
    generationOperation: 0,
    viewerRecoveryAttempts: 0,
    viewerMediaReady: false,
    hostMediaReady: false,
    terminal: false,
    authorizedHostViewers: [],
    hostedStreamEndPromise: null,
  };
}

/** Adapter-owned operations the core calls back into once the adapter has defined them. */
export type LivePlatformBindings<TPeer> = {
  stopTransport(): void;
  sendHostOffer(
    viewerId: number,
    peer: TPeer,
    restart?: boolean,
  ): Promise<void>;
  hostPeer(
    viewerId: number,
    viewerGeneration: number | null,
  ): Promise<TPeer | null>;
};

export type LiveMediaCoreEnv<TPeer, TConfig> = {
  api: LiveApi;
  callbackRef: { current: LiveMediaCallbacks };
  host: boolean;
  iceConfigurationFor(relay: LiveTurnCredentials | null): TConfig;
  peersRef: { current: Map<number, TPeer> };
  s: LiveMediaState<TConfig>;
  setStatus(message: string): void;
  streamId: number;
};

export function createLiveMediaCore<
  TPeer extends LiveCorePeer<TConfig>,
  TConfig,
>({
  api,
  callbackRef,
  host,
  iceConfigurationFor,
  peersRef,
  s,
  setStatus,
  streamId,
}: LiveMediaCoreEnv<TPeer, TConfig>) {
  let bound: LivePlatformBindings<TPeer> | null = null;
  const platform = (): LivePlatformBindings<TPeer> => {
    if (!bound) throw new Error("Live media platform is not bound.");
    return bound;
  };
  const bindPlatform = (bindings: LivePlatformBindings<TPeer>) => {
    bound = bindings;
  };

  const emitMediaPhase = (phase: A26LiveMediaPhase, message?: string) => {
    if (!s.active) return;
    callbackRef.current.onMediaPhaseChange?.({
      phase,
      generation: s.generation,
      ...(message === undefined ? {} : { message }),
    });
  };

  const report = (error: unknown) => {
    if (!s.active) return;
    if (terminateLiveTransportForError(error, terminate)) return;
    const message = messageFor(error);
    setStatus(message);
    if (
      shouldPreserveLiveParticipantReadiness({
        host,
        hostMediaReady: s.hostMediaReady,
        viewerMediaReady: s.viewerMediaReady,
      })
    ) {
      return;
    }
    emitMediaPhase("error", message);
    callbackRef.current.onError?.(message);
  };

  const closePeer = (participantId: number) => {
    const peer = peersRef.current.get(participantId);
    if (!peer) return;
    peer.connection.onicecandidate = null;
    peer.connection.ontrack = null;
    peer.connection.onconnectionstatechange = null;
    peer.connection.close();
    peersRef.current.delete(participantId);
  };

  const stopAllPeers = () => {
    for (const participantId of [...peersRef.current.keys()])
      closePeer(participantId);
  };

  const terminate = (state: { message: string }) => {
    if (s.terminal || !s.active) return;
    emitMediaPhase("error", state.message);
    s.terminal = true;
    s.active = false;
    platform().stopTransport();
    const generation = s.generation;
    if (generation !== null) {
      const cleanup = host
        ? endHostedStream(generation)
        : api.live.leave.mutate({ streamId, generation });
      void cleanup.catch(() => undefined);
    }
    setStatus(state.message);
    callbackRef.current.onError?.(state.message);
  };

  const requireGeneration = (): number => {
    if (s.generation === null)
      throw new Error("Live media session is not ready.");
    return s.generation;
  };

  const captureGenerationRequest = (): {
    generation: number;
    operation: number;
  } | null => {
    if (
      !s.active ||
      s.viewerRestarting ||
      s.viewerGenerationUnavailable ||
      s.generation === null
    )
      return null;
    return { generation: s.generation, operation: s.generationOperation };
  };

  const generationRequestIsCurrent = (request: {
    generation: number;
    operation: number;
  }): boolean =>
    s.active &&
    !s.viewerRestarting &&
    !s.viewerGenerationUnavailable &&
    s.generation === request.generation &&
    s.generationOperation === request.operation;

  const requireIceConfiguration = (): TConfig => {
    if (!s.iceConfiguration)
      throw new Error("Live relay credentials are unavailable. Please retry.");
    return s.iceConfiguration;
  };

  const scheduleRelayRefresh = () => {
    if (s.relayRefreshTimer) clearTimeout(s.relayRefreshTimer);
    s.relayRefreshTimer = undefined;
    if (!s.active || s.relay === null) return;
    const refreshInMs = Math.max(
      1_000,
      liveRelayExpiryMs(s.relay) - Date.now() - LIVE_RELAY_REFRESH_SKEW_MS,
    );
    s.relayRefreshTimer = setTimeout(() => {
      void refreshRelay().catch(report);
    }, refreshInMs);
  };

  const restartHostPeerOffers = async () => {
    if (!host || !s.active) return;
    for (const [viewerId, peer] of [...peersRef.current.entries()]) {
      await platform().sendHostOffer(viewerId, peer, true);
    }
  };

  const applyRelayCredentials = async (
    nextRelay: LiveTurnCredentials | null,
    restartHostPeers: boolean,
  ) => {
    const nextConfiguration = iceConfigurationFor(nextRelay);
    s.relay = nextRelay;
    s.iceConfiguration = nextConfiguration;
    s.relayVersion += 1;
    for (const peer of peersRef.current.values()) {
      peer.connection.setConfiguration(nextConfiguration);
    }
    scheduleRelayRefresh();
    if (restartHostPeers) await restartHostPeerOffers();
  };

  const refreshRelay = async (force = false): Promise<void> => {
    const request = captureGenerationRequest();
    if (s.relay === null || request === null) return;
    if (!force && !liveRelayNeedsRefresh(s.relay)) {
      scheduleRelayRefresh();
      return;
    }
    if (s.relayRefreshPromise) return s.relayRefreshPromise;

    const expectedGeneration = request.generation;
    const expectedRelayVersion = s.relayVersion;
    const refreshPromise = (async () => {
      const refreshed = await api.live.relay.query({
        streamId,
        generation: expectedGeneration,
      });
      if (
        !generationRequestIsCurrent(request) ||
        s.generation !== expectedGeneration ||
        s.relayVersion !== expectedRelayVersion
      ) {
        return;
      }
      await applyRelayCredentials(refreshed.ice, host);
    })().catch((error: unknown) => {
      if (generationRequestIsCurrent(request)) throw error;
    });
    s.relayRefreshPromise = refreshPromise;
    try {
      await refreshPromise;
    } finally {
      if (s.relayRefreshPromise === refreshPromise)
        s.relayRefreshPromise = null;
    }
  };

  const reconcileHostPeers = async (): Promise<void> => {
    if (!host || !s.active) return;
    const authority = await api.live.peerAuthority.query({
      streamId,
      generation: requireGeneration(),
    });
    if (!s.active) return;
    s.authorizedHostViewers = authority.viewers;

    const peerIdsToEvict = liveHostPeerIdsToEvict({
      peers: [...peersRef.current.entries()].map(([viewerId, peer]) => ({
        viewerId,
        viewerGeneration: peer.viewerGeneration,
      })),
      authority: s.authorizedHostViewers,
    });
    for (const viewerId of peerIdsToEvict) closePeer(viewerId);

    for (const viewer of s.authorizedHostViewers) {
      if (!s.active || peersRef.current.has(viewer.userId)) continue;
      const peer = await platform().hostPeer(viewer.userId, viewer.generation);
      if (!peer) return;
      try {
        await platform().sendHostOffer(viewer.userId, peer);
      } catch {
        // A viewer can leave or be revoked after the snapshot commits. Close
        // this one peer and let the next authority snapshot decide retries.
        closePeer(viewer.userId);
      }
    }
  };

  const endHostedStream = (ownedGeneration: number): Promise<void> => {
    if (s.hostedStreamEndPromise) return s.hostedStreamEndPromise;
    const ending = api.live.end
      .mutate({ streamId, generation: ownedGeneration })
      .then(
        () => undefined,
        () => undefined,
      );
    s.hostedStreamEndPromise = ending;
    return ending;
  };

  return {
    applyRelayCredentials,
    bindPlatform,
    captureGenerationRequest,
    closePeer,
    emitMediaPhase,
    endHostedStream,
    generationRequestIsCurrent,
    reconcileHostPeers,
    refreshRelay,
    report,
    requireGeneration,
    requireIceConfiguration,
    restartHostPeerOffers,
    scheduleRelayRefresh,
    stopAllPeers,
    terminate,
  };
}

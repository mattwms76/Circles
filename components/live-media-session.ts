/**
 * The complete live-video session, independent of WebRTC implementation.
 *
 * live-media.web.tsx and live-media.native.tsx used to carry this logic twice: join, admit,
 * capture, offer/answer, ICE epochs, polling, viewer recovery, host reconciliation, heartbeats and
 * teardown were duplicated verbatim, with only the platform primitives differing. That duplication
 * is why the two could drift. This module owns the session; each adapter now supplies a small
 * LivePlatform and returns the transport UI.
 *
 * createLiveMediaCore remains the lifecycle/relay layer beneath this one; this adds the peer and
 * signalling orchestration that used to sit in each component's effect.
 */
import {
  planLiveViewerRecovery,
  type LiveIceCandidateEnvelope,
  type LiveTurnCredentials,
  queuePendingLiveIce,
  serializeLiveSessionDescription,
  splitPendingLiveIceForOfferEpoch,
  withLiveOfferEpoch,
} from "../lib/live-ice";
import { hostGenerationFromRestartSignal } from "../shared/live-generation-restart";
import { assertLiveSfuAdmission } from "../lib/live-sfu-admission";
import { shouldPreserveLiveParticipantReadiness } from "../lib/live-media-recovery";
import {
  createSec27CaptureLifecycle,
  type Sec27CaptureTerminalReason,
} from "./capture-lifecycle";
import {
  createLiveMediaCore,
  createLiveMediaState,
  type LiveMediaCallbacks,
} from "./live-media-core";
import {
  HOST_SETUP_CLIENT_DEADLINE_MS,
  MAX_VIEWER_REJOIN_ATTEMPTS,
  parseCandidateFields,
  parseDescriptionFields,
  VIEWER_REJOIN_BASE_DELAY_MS,
  type LiveApi,
  type Signal,
} from "./live-media-shared";
import { liveHostLeaseFromJoin } from "./live-ui";
import {
  connectLiveSfuRoom,
  type LiveConnectionQuality,
  type LiveKitClientModule,
  type LiveSfuConnection,
  type LiveSfuCredentials,
  type LiveSfuDisconnect,
  type LiveSfuEvents,
  type LiveSfuRemoteTracks,
} from "./live-sfu-room";
import {
  INITIAL_QUALITY_STATE,
  nextQualityState,
  qualitySampleFromStats,
  settingsFor,
  type QualityState,
  type VideoTier,
} from "./live-quality-policy";
import { t } from "../lib/i18n";

/**
 * SFU (LiveKit) support. Optional so a platform without it fails closed with
 * an accessible error when the server selects the SFU transport.
 */
export type LiveSfuPlatform = {
  /** Loads livekit-client (after any platform globals are registered). */
  loadClient(): Promise<LiveKitClientModule>;
  /** Attach (or with null, detach) the host's subscribed tracks for a viewer. */
  showRemoteTracks(tracks: LiveSfuRemoteTracks | null): void;
};

const SFU_DISCONNECT_MESSAGES: Record<LiveSfuDisconnect, string> = {
  get ended() {
    return t("live.thisLiveMomentHasEnded");
  },
  get removed() {
    return t("live.youWereDisconnectedFromThisLive");
  },
  get replaced() {
    return t("live.thisLiveMomentWasOpenedIn");
  },
  get client() {
    return t("live.theLiveVideoConnectionCouldNot");
  },
  get lost() {
    return t("live.theLiveVideoConnectionCouldNot");
  },
};

/** How often the host reads the outgoing video path. */
export const QUALITY_SAMPLE_INTERVAL_MS = 3000;

/**
 * Keeps one host connection's outgoing video within what the network can carry: it reads round trip
 * and loss, steps the video down when the path struggles, and steps back up when it recovers. The
 * timer stops by itself once the connection closes or fails, so no cleanup hook is needed. A failed
 * read is ignored rather than ending the call.
 */
export function startAdaptiveQuality(connection: LiveConnection): void {
  let state: QualityState = INITIAL_QUALITY_STATE;
  let applied: VideoTier | null = null;
  const timer = setInterval(async () => {
    if (
      connection.connectionState === "closed" ||
      connection.connectionState === "failed"
    ) {
      clearInterval(timer);
      return;
    }
    if (!connection.getStats || !connection.getSenders) return;
    try {
      const sample = qualitySampleFromStats(await connection.getStats());
      if (!sample) return;
      state = nextQualityState(state, sample);
      const settings = settingsFor(state);
      if (settings.tier === applied) return;
      applied = settings.tier;
      for (const sender of connection.getSenders()) {
        if (sender.track?.kind !== "video" || !sender.setParameters) continue;
        const parameters = sender.getParameters?.() ?? {};
        const encodings = parameters.encodings?.length
          ? parameters.encodings
          : [{}];
        await sender.setParameters({
          ...parameters,
          encodings: encodings.map((encoding) => ({
            ...encoding,
            maxBitrate: settings.maxBitrate,
            scaleResolutionDownBy: settings.scaleResolutionDownBy,
          })),
          degradationPreference: "maintain-framerate",
        });
      }
    } catch {
      // A failed stats read or parameter change must never end the broadcast.
    }
  }, QUALITY_SAMPLE_INTERVAL_MS);
}

/** The RTCPeerConnection surface this module drives. Both adapters satisfy it. */
export type LiveConnection = {
  signalingState: string;
  connectionState: string;
  remoteDescription: unknown;
  localDescription: unknown;
  createOffer(options?: { iceRestart?: boolean }): Promise<unknown>;
  createAnswer(): Promise<unknown>;
  setLocalDescription(description: unknown): Promise<void>;
  setRemoteDescription(description: unknown): Promise<void>;
  addIceCandidate(candidate: unknown): Promise<void>;
  addTrack(track: unknown, stream: unknown): void;
  setConfiguration(configuration: unknown): void;
  close(): void;
  onicecandidate: ((event: { candidate: unknown }) => void) | null;
  ontrack: ((event: { streams: unknown[]; track?: unknown }) => void) | null;
  onconnectionstatechange: (() => void) | null;
  /** Optional: present on real connections, so adaptive quality can read and set video. */
  getStats?: () => Promise<Iterable<unknown>>;
  getSenders?: () => LiveSender[];
};

/** The part of an RTCRtpSender that adaptive quality uses. */
export type LiveSender = {
  track?: { kind?: string } | null;
  getParameters?: () => {
    encodings?: Record<string, unknown>[];
    degradationPreference?: string;
  };
  setParameters?: (parameters: unknown) => Promise<unknown>;
};

type PeerState = {
  connection: LiveConnection;
  pendingIce: LiveIceCandidateEnvelope[];
  restartPending: boolean;
  viewerGeneration: number | null;
  localOfferEpoch: number;
  remoteOfferEpoch: number | null;
};

/**
 * Everything platform specific. Every method has a direct counterpart in both adapters, so the
 * session below never branches on web vs native.
 */
export type LivePlatform<TStream> = {
  createConnection(configuration: unknown): LiveConnection;
  /** Build this platform's RTCPeerConnection configuration from relay credentials. */
  iceConfigurationFor(relay: LiveTurnCredentials | null): unknown;
  toIceCandidate(value: unknown): unknown;
  toSessionDescription(value: unknown): unknown;
  acquireLocalStream(): Promise<TStream>;
  streamTracks(stream: TStream): unknown[];
  stopStream(stream: TStream): void;
  /** Attach (or with null, detach) the host's own preview. */
  showLocalStream(stream: TStream | null): void;
  /** Whether an incoming track should be shown at all. */
  acceptRemoteStream(stream: unknown, track?: unknown): boolean;
  showRemoteStream(stream: unknown | null): void;
  /**
   * Register the platform's terminal triggers (AppState on native, pagehide/visibility on web).
   * Returns an unregister function.
   */
  registerTerminalTriggers(
    onTerminate: (reason: Sec27CaptureTerminalReason) => void,
  ): () => void;
  sfu?: LiveSfuPlatform;
};

export type LiveMediaSessionOptions<TStream> = {
  /** Stable for one mounted component, including account/route changes. */
  coordinator?: LiveMediaSessionCoordinator;
  api: LiveApi;
  streamId: number;
  host: boolean;
  currentUserId: number | null;
  platform: LivePlatform<TStream>;
  callbacks: LiveMediaCallbacks;
  setStatus(message: string): void;
  /** SFU connection quality for the indicator; null when not on the SFU. */
  setConnectionQuality?(quality: LiveConnectionQuality | null): void;
};

export type LiveMediaSession = {
  /** Runs the whole join lifecycle. Resolves when setup has settled. */
  start(): Promise<void>;
  /** Stops local capture and releases this session's server generation if it owns one. */
  stop(): Promise<void>;
};

/** Component-owned, never shared globally or keyed only by stream/role. */
export type LiveMediaSessionCoordinator = {
  current?: LiveMediaSession;
  hostClaim?: {
    api: LiveApi;
    streamId: number;
    currentUserId: number | null;
    handoff(): () => Promise<void>;
  };
};

export function createLiveMediaSessionCoordinator(): LiveMediaSessionCoordinator {
  return {};
}

export function createLiveMediaSession<TStream>({
  coordinator = createLiveMediaSessionCoordinator(),
  api,
  streamId,
  host,
  currentUserId,
  platform,
  callbacks,
  setStatus,
  setConnectionQuality,
}: LiveMediaSessionOptions<TStream>): LiveMediaSession {
  const predecessor = coordinator.current;
  const previousClaim = coordinator.hostClaim;
  let hostHandedOff = false;
  let inheritedHostRelease: (() => Promise<void>) | undefined;
  // Construction happens synchronously in the replacement effect, before an
  // already-running cleanup reaches release after its awaited setup drains.
  // This only protects synchronous effect replay. Once a true unmount has
  // dispatched end, a later claim cannot retract it or resurrect the stream;
  // the server must reject a subsequent join of that ended stream.
  if (
    host &&
    previousClaim &&
    previousClaim.api === api &&
    previousClaim.streamId === streamId &&
    currentUserId !== null &&
    previousClaim.currentUserId === currentUserId
  )
    inheritedHostRelease = previousClaim.handoff();
  coordinator.hostClaim = host
    ? {
        api,
        streamId,
        currentUserId,
        handoff: () => {
          hostHandedOff = true;
          // Evaluated only after predecessor.stop() has drained its late join.
          // A never-started/import-failed successor inherits the obligation.
          return async () => {
            if (ownedHostGeneration !== null)
              await endHostedStream(ownedHostGeneration);
            else await inheritedHostRelease?.();
          };
        },
      }
    : undefined;
  const callbackRef = { current: callbacks };
  const s = createLiveMediaState<unknown>();
  const peersRef = { current: new Map<number, PeerState>() };
  let localStream: TStream | null = null;
  let sfuConnection: LiveSfuConnection | null = null;
  let usesSfu = false;
  let disposed = false;
  let transportDrain: Promise<void> = Promise.resolve();

  const core = createLiveMediaCore<PeerState, unknown>({
    api,
    callbackRef,
    host,
    iceConfigurationFor: (relay) => platform.iceConfigurationFor(relay),
    peersRef,
    s,
    setStatus,
    streamId,
  });
  const {
    emitMediaPhase,
    report,
    closePeer,
    stopAllPeers,
    terminate,
    requireGeneration,
    captureGenerationRequest,
    generationRequestIsCurrent,
    requireIceConfiguration,
    applyRelayCredentials,
    refreshRelay,
    reconcileHostPeers,
    endHostedStream,
  } = core;

  const stopTransport = () => {
    if (s.pollTimer) clearInterval(s.pollTimer);
    if (s.heartbeatTimer) clearInterval(s.heartbeatTimer);
    if (s.relayRefreshTimer) clearTimeout(s.relayRefreshTimer);
    if (s.viewerRecoveryTimer) clearTimeout(s.viewerRecoveryTimer);
    if (s.setupDeadlineTimer) clearTimeout(s.setupDeadlineTimer);
    stopAllPeers();
    const connection = sfuConnection;
    sfuConnection = null;
    if (connection) {
      const disconnected = connection.disconnect().catch(() => undefined);
      transportDrain = Promise.all([transportDrain, disconnected]).then(
        () => undefined,
      );
    }
    platform.sfu?.showRemoteTracks(null);
    setConnectionQuality?.(null);
    const stream = localStream;
    localStream = null;
    if (stream) platform.stopStream(stream);
    platform.showLocalStream(null);
    platform.showRemoteStream(null);
  };

  const addQueuedIce = async (peer: PeerState) => {
    if (!peer.connection.remoteDescription) return;
    const { apply, retain } = splitPendingLiveIceForOfferEpoch(
      peer.pendingIce,
      peer.remoteOfferEpoch,
    );
    peer.pendingIce = retain;
    for (const candidate of apply) {
      await peer.connection.addIceCandidate(platform.toIceCandidate(candidate));
    }
  };

  const receiveIce = async (peer: PeerState, payload: string) => {
    const candidate = parseCandidateFields(payload);
    const candidateEpoch = candidate.liveOfferEpoch;
    if (!peer.connection.remoteDescription) {
      peer.pendingIce = queuePendingLiveIce(peer.pendingIce, candidate);
      return;
    }
    if (candidateEpoch === undefined) {
      await peer.connection.addIceCandidate(platform.toIceCandidate(candidate));
      return;
    }
    if (
      peer.remoteOfferEpoch === null ||
      candidateEpoch > peer.remoteOfferEpoch
    ) {
      peer.pendingIce = queuePendingLiveIce(peer.pendingIce, candidate);
      return;
    }
    if (candidateEpoch < peer.remoteOfferEpoch) return;
    await peer.connection.addIceCandidate(platform.toIceCandidate(candidate));
  };

  const sendHostOffer = async (
    viewerId: number,
    peer: PeerState,
    iceRestart = false,
  ) => {
    if (
      !s.active ||
      peersRef.current.get(viewerId) !== peer ||
      peer.connection.signalingState !== "stable"
    ) {
      if (iceRestart && s.active && peersRef.current.get(viewerId) === peer) {
        peer.restartPending = true;
      }
      return;
    }
    const offerEpoch = peer.localOfferEpoch + 1;
    peer.localOfferEpoch = offerEpoch;
    const offer = await peer.connection.createOffer(
      iceRestart ? { iceRestart: true } : undefined,
    );
    if (!s.active || peersRef.current.get(viewerId) !== peer) return;
    await peer.connection.setLocalDescription(offer);
    if (
      !s.active ||
      peersRef.current.get(viewerId) !== peer ||
      !peer.connection.localDescription
    ) {
      return;
    }
    try {
      await api.live.signal.mutate({
        streamId,
        toId: viewerId,
        kind: "offer",
        generation: requireGeneration(),
        payload: JSON.stringify(
          withLiveOfferEpoch(
            serializeLiveSessionDescription(peer.connection.localDescription),
            offerEpoch,
          ),
        ),
      });
    } catch (error) {
      closePeer(viewerId);
      throw error;
    }
  };

  const signalIce = (
    participantId: number,
    candidate: unknown,
    liveOfferEpoch: number | null,
  ) => {
    const request = captureGenerationRequest();
    if (request === null) return;
    const value = candidate as { toJSON?: () => unknown };
    const serialized = value.toJSON ? value.toJSON() : candidate;
    void api.live.signal
      .mutate({
        streamId,
        toId: participantId,
        kind: "ice",
        generation: request.generation,
        payload: JSON.stringify(
          liveOfferEpoch === null
            ? serialized
            : withLiveOfferEpoch(serialized as object, liveOfferEpoch),
        ),
      })
      .catch((error: unknown) => {
        if (generationRequestIsCurrent(request)) report(error);
      });
  };

  const attachHostTracks = (peer: PeerState, stream: TStream) => {
    for (const track of platform.streamTracks(stream)) {
      peer.connection.addTrack(track, stream);
    }
    startAdaptiveQuality(peer.connection);
  };

  const hostPeer = async (
    viewerId: number,
    viewerGeneration: number | null,
  ): Promise<PeerState | null> => {
    const existing = peersRef.current.get(viewerId);
    if (existing?.viewerGeneration === viewerGeneration) return existing;
    if (existing) closePeer(viewerId);
    await refreshRelay();
    if (!s.active) return null;
    if (!localStream) throw new Error("Camera and microphone are not ready.");

    const connection = platform.createConnection(requireIceConfiguration());
    const peer: PeerState = {
      connection,
      pendingIce: [],
      restartPending: false,
      viewerGeneration,
      localOfferEpoch: 0,
      remoteOfferEpoch: null,
    };
    peersRef.current.set(viewerId, peer);
    attachHostTracks(peer, localStream);
    connection.onicecandidate = (event) => {
      if (s.active && event.candidate)
        signalIce(viewerId, event.candidate, peer.localOfferEpoch || null);
    };
    connection.onconnectionstatechange = () => {
      if (["failed", "closed"].includes(connection.connectionState))
        closePeer(viewerId);
    };
    return peer;
  };

  // The core calls back into these adapter-owned operations for relay restart,
  // host reconciliation and teardown.
  core.bindPlatform({ hostPeer, sendHostOffer, stopTransport });

  const viewerPeer = (hostId: number): PeerState => {
    const existing = peersRef.current.get(hostId);
    if (existing) return existing;
    const connection = platform.createConnection(requireIceConfiguration());
    const peer: PeerState = {
      connection,
      pendingIce: [],
      restartPending: false,
      viewerGeneration: null,
      localOfferEpoch: 0,
      remoteOfferEpoch: null,
    };
    peersRef.current.set(hostId, peer);
    connection.onicecandidate = (event) => {
      if (s.active && event.candidate)
        signalIce(hostId, event.candidate, peer.remoteOfferEpoch);
    };
    connection.ontrack = (event) => {
      const stream = event.streams[0];
      if (!s.active) return;
      if (!platform.acceptRemoteStream(stream, event.track)) return;
      platform.showRemoteStream(stream);
      if (!s.viewerMediaReady) {
        s.viewerMediaReady = true;
        s.viewerRecoveryAttempts = 0;
        setStatus("Live");
        emitMediaPhase("ready");
        callbackRef.current.onReady?.();
      }
    };
    connection.onconnectionstatechange = () => {
      if (connection.connectionState === "failed" && s.active) {
        void restartViewer(hostId, null);
      }
    };
    return peer;
  };

  /**
   * Server resets are recoverable: close the old direct peer and replace the viewer media
   * lifecycle with exactly one fresh, generation-bound join.
   */
  let recoveryPromise: Promise<void> | null = null;
  const restartViewer = (hostId: number, generation: number | null) => {
    if (recoveryPromise) return recoveryPromise;
    const pending = restartViewerRun(hostId, generation);
    recoveryPromise = pending;
    const clearRecovery = () => {
      if (recoveryPromise === pending) recoveryPromise = null;
    };
    // Handle both branches: detached finally() would create a rejected promise.
    void pending.then(clearRecovery, clearRecovery);
    return pending;
  };

  const restartViewerRun = async (
    restartedHostId: number,
    restartedHostGeneration: number | null,
  ) => {
    if (
      host ||
      !s.active ||
      s.viewerRestarting ||
      (restartedHostGeneration !== null &&
        s.hostGeneration !== null &&
        restartedHostGeneration <= s.hostGeneration)
    ) {
      return;
    }
    const recoveringFailedPeer = restartedHostGeneration === null;
    const recoveryPlan = recoveringFailedPeer
      ? planLiveViewerRecovery(
          s.viewerRecoveryAttempts,
          MAX_VIEWER_REJOIN_ATTEMPTS,
          VIEWER_REJOIN_BASE_DELAY_MS,
        )
      : null;
    if (recoveryPlan?.terminal) {
      const ownedGeneration = s.generation;
      closePeer(restartedHostId);
      if (ownedGeneration !== null) {
        void api.live.leave
          .mutate({ streamId, generation: ownedGeneration })
          .catch(() => undefined);
      }
      terminate({
        get message() {
          return t("live.theLiveVideoConnectionCouldNot");
        },
      });
      return;
    }
    if (s.viewerRecoveryTimer) {
      clearTimeout(s.viewerRecoveryTimer);
      s.viewerRecoveryTimer = undefined;
    }
    s.viewerRestarting = true;
    const recoveryOperation = ++s.generationOperation;
    if (recoveryPlan && !recoveryPlan.terminal) {
      s.viewerRecoveryAttempts = recoveryPlan.attempt;
    }
    const ownedGeneration = s.generation;
    // No generation-bound work is authorized during leave/rejoin or retry.
    // Retain the presentation generation so route error/joining phases match.
    s.viewerGenerationUnavailable = true;
    closePeer(restartedHostId);
    if (usesSfu) {
      const oldConnection = sfuConnection;
      sfuConnection = null;
      await oldConnection?.disconnect();
      platform.sfu?.showRemoteTracks(null);
      if (!s.active || s.generationOperation !== recoveryOperation) return;
    }
    s.viewerMediaReady = false;
    platform.showRemoteStream(null);
    setStatus("Rejoining live stream…");
    emitMediaPhase("joining");
    try {
      if (ownedGeneration !== null) {
        await api.live.leave
          .mutate({ streamId, generation: ownedGeneration })
          .catch(() => undefined);
      }
      if (!s.active || s.generationOperation !== recoveryOperation) return;
      const session = await api.live.join.mutate({ streamId });
      if (!s.active || s.generationOperation !== recoveryOperation) {
        // A cancelled recovery must release its exact late join, never the
        // mutable current generation (which could belong to a replacement).
        await api.live.leave
          .mutate({ streamId, generation: session.generation })
          .catch(() => undefined);
        return;
      }
      s.generation = session.generation;
      s.hostId = session.hostId;
      s.hostGeneration = session.hostGeneration;
      s.cursor = session.signalCursor;
      emitMediaPhase("admitted");
      if (usesSfu) {
        if (session.transport !== "sfu")
          throw new Error("Live media transport changed.");
        await connectSfu(session.sfu);
      } else await applyRelayCredentials(session.ice, false);
      if (!s.active || s.generationOperation !== recoveryOperation) return;
      s.viewerGenerationUnavailable = false;
    } catch {
      if (!s.active || s.generationOperation !== recoveryOperation) return;
      const nextRecoveryPlan = recoveringFailedPeer
        ? planLiveViewerRecovery(
            s.viewerRecoveryAttempts,
            MAX_VIEWER_REJOIN_ATTEMPTS,
            VIEWER_REJOIN_BASE_DELAY_MS,
          )
        : null;
      if (!recoveringFailedPeer || nextRecoveryPlan?.terminal) {
        const currentGeneration = s.generation;
        if (
          currentGeneration !== null &&
          currentGeneration !== ownedGeneration
        ) {
          void api.live.leave
            .mutate({ streamId, generation: currentGeneration })
            .catch(() => undefined);
        }
        terminate({
          get message() {
            return t("live.theLiveVideoConnectionCouldNot");
          },
        });
        return;
      }
      setStatus("Reconnecting live video…");
      s.viewerRecoveryTimer = setTimeout(() => {
        s.viewerRecoveryTimer = undefined;
        void restartViewer(restartedHostId, null);
      }, recoveryPlan?.retryDelayMs ?? VIEWER_REJOIN_BASE_DELAY_MS);
    } finally {
      if (s.generationOperation === recoveryOperation)
        s.viewerRestarting = false;
    }
  };

  const handleSignal = async (signal: Signal) => {
    const request = captureGenerationRequest();
    if (request === null) return;
    if (!host && s.hostId !== null) {
      const restartedHostGeneration = hostGenerationFromRestartSignal({
        kind: signal.kind,
        fromId: signal.fromId,
        expectedHostId: s.hostId,
        payload: signal.payload,
      });
      if (restartedHostGeneration !== null) {
        await restartViewer(s.hostId, restartedHostGeneration);
        return;
      }
    }

    if (host) {
      if (signal.kind === "join") {
        // Host reconciliation creates offers from the authoritative snapshot;
        // a retained join row must never resurrect an expired/revoked peer.
        return;
      }
      if (signal.kind === "answer") {
        const peer = peersRef.current.get(signal.fromId);
        if (
          !peer ||
          peer.viewerGeneration !== signal.fromGeneration ||
          !s.authorizedHostViewers.some(
            (viewer) =>
              viewer.userId === signal.fromId &&
              viewer.generation === signal.fromGeneration,
          )
        ) {
          return;
        }
        const answer = parseDescriptionFields(signal.payload, "answer");
        if (
          answer.liveOfferEpoch !== undefined &&
          answer.liveOfferEpoch !== peer.localOfferEpoch
        ) {
          throw new Error("Live answer does not match the active offer.");
        }
        await peer.connection.setRemoteDescription(
          platform.toSessionDescription(answer),
        );
        // The host created this offer, so its local epoch is authoritative
        // even when supporting a deliberately untagged legacy answer.
        peer.remoteOfferEpoch = peer.localOfferEpoch;
        await addQueuedIce(peer);
        if (peer.restartPending) {
          peer.restartPending = false;
          void sendHostOffer(signal.fromId, peer, true).catch(report);
        }
        return;
      }
      if (signal.kind === "ice") {
        const peer = peersRef.current.get(signal.fromId);
        if (
          peer &&
          peer.viewerGeneration === signal.fromGeneration &&
          s.authorizedHostViewers.some(
            (viewer) =>
              viewer.userId === signal.fromId &&
              viewer.generation === signal.fromGeneration,
          )
        ) {
          await receiveIce(peer, signal.payload);
        }
        return;
      }
      if (signal.kind === "leave") {
        const peer = peersRef.current.get(signal.fromId);
        if (peer?.viewerGeneration === signal.fromGeneration) {
          closePeer(signal.fromId);
        }
      }
      return;
    }

    if (signal.kind === "offer") {
      const existingPeer = peersRef.current.get(signal.fromId);
      // A host relay renewal is an ICE-restart offer. Refresh before the
      // answer so a throttled viewer never responds with expired TURN data.
      await refreshRelay(existingPeer?.connection.remoteDescription != null);
      if (!generationRequestIsCurrent(request)) return;
      const peer = viewerPeer(signal.fromId);
      const offer = parseDescriptionFields(signal.payload, "offer");
      await peer.connection.setRemoteDescription(
        platform.toSessionDescription(offer),
      );
      if (
        !generationRequestIsCurrent(request) ||
        peersRef.current.get(signal.fromId) !== peer
      )
        return;
      // Keep legacy explicit: untagged candidate handling is permitted, but
      // tagged ICE is never attached to an invented epoch.
      peer.remoteOfferEpoch = offer.liveOfferEpoch ?? null;
      await addQueuedIce(peer);
      if (
        !generationRequestIsCurrent(request) ||
        peersRef.current.get(signal.fromId) !== peer
      )
        return;
      const answer = await peer.connection.createAnswer();
      if (
        !generationRequestIsCurrent(request) ||
        peersRef.current.get(signal.fromId) !== peer
      )
        return;
      await peer.connection.setLocalDescription(answer);
      if (
        !generationRequestIsCurrent(request) ||
        peersRef.current.get(signal.fromId) !== peer ||
        !peer.connection.localDescription
      )
        return;
      await api.live.signal.mutate({
        streamId,
        toId: signal.fromId,
        kind: "answer",
        generation: request.generation,
        payload: JSON.stringify(
          peer.remoteOfferEpoch === null
            ? serializeLiveSessionDescription(peer.connection.localDescription)
            : withLiveOfferEpoch(
                serializeLiveSessionDescription(
                  peer.connection.localDescription,
                ),
                peer.remoteOfferEpoch,
              ),
        ),
      });
      return;
    }
    if (signal.kind === "ice")
      await receiveIce(viewerPeer(signal.fromId), signal.payload);
  };

  const poll = async () => {
    const request = captureGenerationRequest();
    if (request === null || s.polling) return;
    s.polling = true;
    try {
      await reconcileHostPeers();
      if (!generationRequestIsCurrent(request)) return;
      const signals = await api.live.signals.query({
        streamId,
        generation: request.generation,
        afterId: s.cursor,
      });
      for (const signal of signals) {
        if (!generationRequestIsCurrent(request)) return;
        try {
          await handleSignal(signal);
        } catch (error) {
          if (generationRequestIsCurrent(request)) report(error);
        }
        if (!generationRequestIsCurrent(request)) return;
        // Advance even for a bad historic signal so polling cannot deadlock.
        s.cursor = Math.max(s.cursor, signal.id);
      }
      if (
        generationRequestIsCurrent(request) &&
        shouldPreserveLiveParticipantReadiness({
          host,
          hostMediaReady: s.hostMediaReady,
          viewerMediaReady: s.viewerMediaReady,
        })
      ) {
        setStatus("Live");
      }
    } catch (error) {
      if (generationRequestIsCurrent(request)) report(error);
    } finally {
      s.polling = false;
    }
  };

  let terminalRelease: Promise<unknown> | null = null;
  const captureLifecycle = createSec27CaptureLifecycle({
    stopLocalCapture: () => {
      s.terminal = true;
      s.active = false;
      stopTransport();
    },
    notifyTerminal: () => {
      const message =
        "Live video was disconnected while the app was not active. Rejoin live video to continue.";
      setStatus(message);
      callbackRef.current.onMediaPhaseChange?.({
        phase: "error",
        generation: s.generation,
        message,
      });
      callbackRef.current.onError?.(message);
    },
    sendGenerationTerminal: (ownedGeneration) => {
      terminalRelease = host
        ? endHostedStream(ownedGeneration)
        : api.live.leave.mutate({ streamId, generation: ownedGeneration });
      return terminalRelease;
    },
  });

  const unregisterTerminalTriggers = platform.registerTerminalTriggers(
    (reason) => {
      captureLifecycle.terminate(reason, s.generation);
    },
  );

  const sfuEvents: LiveSfuEvents = {
    onRemoteTracks(tracks) {
      if (!s.active || host) return;
      const sfu = platform.sfu;
      if (tracks.video) {
        sfu?.showRemoteTracks(tracks);
        if (!s.viewerMediaReady) {
          s.viewerMediaReady = true;
          setStatus("Live");
          emitMediaPhase("ready");
          callbackRef.current.onReady?.();
        }
        return;
      }
      sfu?.showRemoteTracks(tracks.audio ? tracks : null);
      if (s.viewerMediaReady) {
        // The host reloaded or unpublished; the room stays subscribed and
        // picks up the next host generation's track without a rejoin.
        s.viewerMediaReady = false;
        setStatus("Waiting for host video…");
        emitMediaPhase("admitted");
      }
    },
    onReconnecting() {
      if (s.active) setStatus("Reconnecting live video…");
    },
    onReconnected() {
      if (!s.active) return;
      setStatus(
        host
          ? s.hostMediaReady
            ? "Live"
            : "Preparing camera…"
          : s.viewerMediaReady
            ? "Live"
            : "Waiting for host video…",
      );
    },
    onConnectionQuality(quality) {
      if (s.active) setConnectionQuality?.(quality);
    },
    onDisconnected(reason) {
      sfuConnection = null;
      if (!s.active) return;
      // An old generation room is closed on host replacement. Consult current
      // DB authority before treating that provider event as a whole-stream end.
      const request = captureGenerationRequest();
      if (
        !host &&
        request !== null &&
        (reason === "ended" || reason === "lost")
      ) {
        void api.live.heartbeat
          .mutate({ streamId, generation: request.generation })
          .then((result) => {
            if (!generationRequestIsCurrent(request) || s.hostId === null)
              return;
            const changed =
              result.hostGeneration !== undefined &&
              s.hostGeneration !== null &&
              result.hostGeneration > s.hostGeneration;
            if (changed || reason === "lost")
              return restartViewer(
                s.hostId,
                changed ? result.hostGeneration! : null,
              );
            terminate({ message: SFU_DISCONNECT_MESSAGES[reason] });
          })
          .catch((error: unknown) => {
            if (generationRequestIsCurrent(request)) report(error);
          });
        return;
      }
      terminate({ message: SFU_DISCONNECT_MESSAGES[reason] });
    },
  };

  const connectSfu = async (
    credentials: LiveSfuCredentials | null | undefined,
  ): Promise<LiveSfuConnection | null> => {
    const sfu = platform.sfu;
    if (!credentials || !sfu) {
      throw new Error("Live video SFU support is unavailable.");
    }
    assertLiveSfuAdmission(credentials, {
      streamId,
      actorId: currentUserId,
      generation: s.generation,
      hostId: s.hostId,
      hostGeneration: s.hostGeneration,
      host,
    });
    const client = await sfu.loadClient();
    if (!s.active) return null;
    setConnectionQuality?.("unknown");
    const connection = await connectLiveSfuRoom(
      client,
      credentials,
      host ? "host" : "viewer",
      sfuEvents,
    );
    if (!s.active) {
      await connection.disconnect();
      return null;
    }
    sfuConnection = connection;
    return connection;
  };

  const initialise = async (): Promise<number | null> => {
    let ownedHostGeneration: number | null = null;
    try {
      const session = await api.live.join.mutate({ streamId });
      s.generation = session.generation;
      s.hostId = session.hostId;
      s.hostGeneration = session.hostGeneration;
      s.cursor = session.signalCursor;
      s.joined = true;
      ownedHostGeneration = host ? session.generation : null;
      if (!s.active) {
        captureLifecycle.bindGenerationAfterTerminal(session.generation);
        return ownedHostGeneration;
      }
      emitMediaPhase("admitted");
      const hostLease = liveHostLeaseFromJoin({
        host,
        streamId,
        generation: session.generation,
        joinedHostId: session.hostId,
        currentUserId,
      });
      if (hostLease) callbackRef.current.onHostLease?.(hostLease);
      // The server selects the transport; SFU sessions carry no P2P relay.
      usesSfu = session.transport === "sfu";
      if (!usesSfu) await applyRelayCredentials(session.ice, false);
      if (!s.active) {
        stopTransport();
        return ownedHostGeneration;
      }

      if (host) {
        const hostCleanupGeneration = ownedHostGeneration;
        if (hostCleanupGeneration === null) {
          throw new Error("Host live media generation is unavailable.");
        }
        const renewHostHeartbeat = () => {
          if (!s.active) return;
          void api.live.heartbeat
            .mutate({
              streamId,
              generation: hostCleanupGeneration,
              ...(s.hostMediaReady ? {} : { setup: true }),
            })
            .catch(report);
        };
        // Permission/capture may outlive the 45-second host lease. These are
        // provisional setup heartbeats only; readyAt remains null until the
        // ready heartbeat below succeeds, and both sides retain a deadline.
        renewHostHeartbeat();
        s.heartbeatTimer = setInterval(renewHostHeartbeat, 5_000);
        s.setupDeadlineTimer = setTimeout(() => {
          if (!s.active || s.hostMediaReady) return;
          void endHostedStream(hostCleanupGeneration);
          terminate({
            get message() {
              return t("live.cameraSetupTimedOutStartA");
            },
          });
        }, HOST_SETUP_CLIENT_DEADLINE_MS);
        const stream = await platform.acquireLocalStream();
        if (!s.active) {
          platform.stopStream(stream);
          return ownedHostGeneration;
        }
        localStream = stream;
        platform.showLocalStream(stream);
        if (usesSfu) {
          // Publish once to the SFU; LiveKit fans out to every viewer.
          const connection = await connectSfu(session.sfu);
          if (!s.active || !connection) return ownedHostGeneration;
          await connection.publish(platform.streamTracks(stream));
          if (!s.active) return ownedHostGeneration;
        }
        // The stream is discoverable only after a successful capture and a
        // server-side ready heartbeat, never merely after create().
        await api.live.heartbeat.mutate({
          streamId,
          ready: true,
          generation: hostCleanupGeneration,
        });
        if (!s.active) return ownedHostGeneration;
        s.hostMediaReady = true;
        if (s.setupDeadlineTimer) clearTimeout(s.setupDeadlineTimer);
        s.setupDeadlineTimer = undefined;
        setStatus("Live");
        emitMediaPhase("ready");
        callbackRef.current.onReady?.(hostCleanupGeneration);
      } else if (usesSfu) {
        setStatus("Connecting live video…");
        const connection = await connectSfu(session.sfu);
        if (!s.active || !connection) return ownedHostGeneration;
        if (!s.viewerMediaReady) setStatus("Waiting for host video…");
      } else {
        setStatus("Waiting for host video…");
      }

      if (!usesSfu) {
        await poll();
        if (s.active) s.pollTimer = setInterval(() => void poll(), 900);
      }
      if (s.active && !s.heartbeatTimer) {
        s.heartbeatTimer = setInterval(() => {
          const request = captureGenerationRequest();
          if (request === null) return;
          const heartbeatGeneration = host ? ownedHostGeneration : s.generation;
          if (heartbeatGeneration === null) return;
          void api.live.heartbeat
            .mutate({
              streamId,
              generation: heartbeatGeneration,
              ...(host && !s.hostMediaReady ? { setup: true } : {}),
            })
            .then((result) => {
              if (
                !generationRequestIsCurrent(request) ||
                host ||
                !usesSfu ||
                s.hostId === null
              )
                return;
              if (
                result.hostGeneration !== undefined &&
                s.hostGeneration !== null &&
                result.hostGeneration > s.hostGeneration
              )
                return restartViewer(s.hostId, result.hostGeneration);
            })
            .catch((error: unknown) => {
              if (generationRequestIsCurrent(request)) report(error);
            });
        }, 5_000);
      }
      return ownedHostGeneration;
    } catch (error) {
      if (s.active) report(error);
      if (host) stopTransport();
      if (
        host &&
        ownedHostGeneration !== null &&
        !s.terminal &&
        !hostHandedOff
      ) {
        void endHostedStream(ownedHostGeneration);
      }
      return ownedHostGeneration;
    }
  };

  let released = false;
  let startPromise: Promise<void> | null = null;
  let ownedHostGeneration: number | null = null;

  /**
   * Releases this session's server membership exactly once. A viewer leaves its own generation; a
   * host ends the stream it owns. Server generation CAS makes a late release a no-op for any
   * replacement session, so a stale cleanup can never revoke a newer join.
   */
  const release = async () => {
    if (released) return;
    released = true;
    if (s.terminal) {
      await terminalRelease?.catch(() => undefined);
      if (host && ownedHostGeneration === null && !hostHandedOff)
        await inheritedHostRelease?.();
      return;
    }
    if (!host && s.joined) {
      const leavingGeneration = s.generation;
      if (leavingGeneration !== null) {
        await api.live.leave
          .mutate({ streamId, generation: leavingGeneration })
          .catch(() => undefined);
      }
    } else if (host && !hostHandedOff) {
      if (ownedHostGeneration !== null)
        await endHostedStream(ownedHostGeneration);
      else await inheritedHostRelease?.();
    }
  };

  const run = async (): Promise<void> => {
    emitMediaPhase("joining");
    ownedHostGeneration = await initialise();
    // Setup can settle after the effect was torn down; that join must still be released.
    if (disposed) await release();
  };

  const start = (): Promise<void> => {
    startPromise ??= (async () => {
      // Drain old setup/recovery and exact-generation release before joining.
      await predecessor?.stop();
      if (!disposed && s.active) await run();
    })();
    return startPromise;
  };

  let stopPromise: Promise<void> | null = null;
  const stop = (): Promise<void> => {
    disposed = true;
    s.active = false;
    s.generationOperation += 1;
    unregisterTerminalTriggers();
    stopTransport();
    stopPromise ??= (async () => {
      // Even a never-started intermediate effect must drain its predecessor.
      await predecessor?.stop();
      if (startPromise) await startPromise.catch(() => undefined);
      if (recoveryPromise) await recoveryPromise.catch(() => undefined);
      await release();
      await transportDrain;
    })();
    return stopPromise;
  };

  const session = { start, stop };
  coordinator.current = session;
  return session;
}

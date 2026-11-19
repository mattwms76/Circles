import { useEffect, useRef, useState } from "react";
import {
  planLiveViewerRecovery,
  queuePendingLiveIce,
  serializeLiveSessionDescription,
  splitPendingLiveIceForOfferEpoch,
  type LiveTurnCredentials,
  type LiveIceCandidateEnvelope,
  type LiveOfferEpoch,
  withLiveOfferEpoch,
} from "@/lib/live-ice";
import { shouldPreserveLiveParticipantReadiness } from "@/lib/live-media-recovery";
import { createTRPCClient } from "@/lib/trpc";

import { hostGenerationFromRestartSignal } from "@/shared/live-generation-restart";

import { StatusMessage } from "./status-message";
import { SPACE, TYPE } from "../lib/ui-scales";
import { liveHostLeaseFromJoin, liveMediaStatusPresentation } from "./live-ui";

import { createLiveMediaCore, createLiveMediaState } from "./live-media-core";
import { createSec27CaptureLifecycle } from "./capture-lifecycle";

import {
  HOST_SETUP_CLIENT_DEADLINE_MS,
  type LiveApi,
  liveIceServerList,
  MAX_VIEWER_REJOIN_ATTEMPTS,
  parseCandidateFields,
  parseDescriptionFields,
  VIEWER_REJOIN_BASE_DELAY_MS,
  type LiveMediaProps,
  type Signal,
} from "./live-media-shared";
export type { LiveMediaProps } from "./live-media-shared";

type WebCandidate = RTCIceCandidateInit & LiveIceCandidateEnvelope;
type WebDescription = RTCSessionDescriptionInit & LiveOfferEpoch;

type PeerState = {
  connection: RTCPeerConnection;
  pendingIce: WebCandidate[];
  restartPending: boolean;
  /** Hosts bind a peer to the exact viewer lifecycle from authority polling. */
  viewerGeneration: number | null;
  /** Monotonically tags offers created by the host peer. */
  localOfferEpoch: number;
  /** The exact offer epoch whose remote description has been applied. */
  remoteOfferEpoch: number | null;
};

type DeferredTeardown = {
  streamId: number;
  host: boolean;
  controller: AbortController;
};

function browserIceConfiguration(
  relay: LiveTurnCredentials | null,
): RTCConfiguration {
  return { iceServers: liveIceServerList(relay) };
}

function parseDescription(
  payload: string,
  type: "offer" | "answer",
): WebDescription {
  return parseDescriptionFields(payload, type) as WebDescription;
}

function parseCandidate(payload: string): WebCandidate {
  return parseCandidateFields(payload) as WebCandidate;
}

/** Actual browser WebRTC transport. Signaling is authenticated tRPC polling. */
export default function LiveMedia({
  streamId,
  host,
  currentUserId,
  onError,
  errorRecoveryInRoute = false,
  onReady,
  onHostLease,
  onMediaPhaseChange,
}: LiveMediaProps) {
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const peersRef = useRef<Map<number, PeerState>>(new Map());
  const callbackRef = useRef({
    onError,
    onReady,
    onHostLease,
    onMediaPhaseChange,
  });
  const deferredTeardownRef = useRef<DeferredTeardown | null>(null);
  const [api] = useState(() => createTRPCClient() as unknown as LiveApi);
  const [status, setStatus] = useState(
    host ? "Preparing camera…" : "Joining live stream…",
  );
  const statusPresentation = liveMediaStatusPresentation(
    status,
    errorRecoveryInRoute,
  );

  useEffect(() => {
    callbackRef.current = {
      onError,
      onReady,
      onHostLease,
      onMediaPhaseChange,
    };
  }, [onError, onHostLease, onMediaPhaseChange, onReady]);

  useEffect(() => {
    const previousTeardown = deferredTeardownRef.current;
    if (
      previousTeardown?.streamId === streamId &&
      previousTeardown.host === host
    ) {
      previousTeardown.controller.abort();
    }
    const teardownController = new AbortController();
    deferredTeardownRef.current = {
      streamId,
      host,
      controller: teardownController,
    };
    const localVideo = localVideoRef.current;
    const remoteVideo = remoteVideoRef.current;
    const s = createLiveMediaState<RTCConfiguration>();
    const core = createLiveMediaCore<PeerState, RTCConfiguration>({
      api,
      callbackRef,
      host,
      iceConfigurationFor: browserIceConfiguration,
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
      const localStream = localStreamRef.current;
      localStreamRef.current = null;
      localStream?.getTracks().forEach((track) => track.stop());
      if (localVideo) localVideo.srcObject = null;
      if (remoteVideo) remoteVideo.srcObject = null;
    };

    const addQueuedIce = async (peer: PeerState) => {
      if (!peer.connection.remoteDescription) return;
      const { apply, retain } = splitPendingLiveIceForOfferEpoch(
        peer.pendingIce,
        peer.remoteOfferEpoch,
      );
      peer.pendingIce = retain;
      for (const candidate of apply) {
        await peer.connection.addIceCandidate(new RTCIceCandidate(candidate));
      }
    };

    const receiveIce = async (peer: PeerState, payload: string) => {
      const candidate = parseCandidate(payload);
      const candidateEpoch = candidate.liveOfferEpoch;
      if (!peer.connection.remoteDescription) {
        peer.pendingIce = queuePendingLiveIce(peer.pendingIce, candidate);
        return;
      }
      if (candidateEpoch === undefined) {
        await peer.connection.addIceCandidate(new RTCIceCandidate(candidate));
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
      await peer.connection.addIceCandidate(new RTCIceCandidate(candidate));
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
      candidate: RTCIceCandidate,
      liveOfferEpoch: number | null,
    ) => {
      const request = captureGenerationRequest();
      if (request === null) return;
      const serialized = candidate.toJSON ? candidate.toJSON() : candidate;
      void api.live.signal
        .mutate({
          streamId,
          toId: participantId,
          kind: "ice",
          generation: request.generation,
          payload: JSON.stringify(
            liveOfferEpoch === null
              ? serialized
              : withLiveOfferEpoch(serialized, liveOfferEpoch),
          ),
        })
        .catch((error: unknown) => {
          if (generationRequestIsCurrent(request)) report(error);
        });
    };

    const hostPeer = async (
      viewerId: number,
      viewerGeneration: number,
    ): Promise<PeerState | null> => {
      const existing = peersRef.current.get(viewerId);
      if (existing?.viewerGeneration === viewerGeneration) return existing;
      if (existing) closePeer(viewerId);
      await refreshRelay();
      if (!s.active) return null;
      const localStream = localStreamRef.current;
      if (!localStream) throw new Error("Camera and microphone are not ready.");

      const connection = new RTCPeerConnection(requireIceConfiguration());
      const peer: PeerState = {
        connection,
        pendingIce: [],
        restartPending: false,
        viewerGeneration,
        localOfferEpoch: 0,
        remoteOfferEpoch: null,
      };
      peersRef.current.set(viewerId, peer);
      localStream
        .getTracks()
        .forEach((track) => connection.addTrack(track, localStream));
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

    core.bindPlatform({ hostPeer, sendHostOffer, stopTransport });

    const viewerPeer = (hostId: number): PeerState => {
      const existing = peersRef.current.get(hostId);
      if (existing) return existing;

      const connection = new RTCPeerConnection(requireIceConfiguration());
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
        if (!stream || !event.track) return;
        if (remoteVideo) {
          remoteVideo.srcObject = stream;
          void remoteVideo.play().catch(() => undefined);
        }
        if (s.active && !s.viewerMediaReady) {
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
     * A host reload is not a terminal access failure. The server first sends a
     * generation-bound restart to each active viewer; closing the old peer
     * before join makes the new viewer generation and its single join atomic
     * from this transport's perspective.
     */
    const restartViewer = async (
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
          message:
            "The live video connection could not be restored. Reopen this live moment to try again.",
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
      s.viewerMediaReady = false;
      if (remoteVideo) remoteVideo.srcObject = null;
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
        await applyRelayCredentials(session.ice, false);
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
            message:
              "The live video connection could not be restored. Reopen this live moment to try again.",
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
          const answer = parseDescription(signal.payload, "answer");
          if (
            answer.liveOfferEpoch !== undefined &&
            answer.liveOfferEpoch !== peer.localOfferEpoch
          ) {
            throw new Error("Live answer does not match the active offer.");
          }
          await peer.connection.setRemoteDescription(answer);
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
        await refreshRelay(existingPeer?.connection.remoteDescription !== null);
        if (!generationRequestIsCurrent(request)) return;
        const peer = viewerPeer(signal.fromId);
        const offer = parseDescription(signal.payload, "offer");
        await peer.connection.setRemoteDescription(offer);
        if (
          !generationRequestIsCurrent(request) ||
          peersRef.current.get(signal.fromId) !== peer
        )
          return;
        // An untagged legacy offer stays explicitly unknown. That path can
        // apply untagged ICE, but never guesses that tagged ICE belongs here.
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
              ? serializeLiveSessionDescription(
                  peer.connection.localDescription,
                )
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
      if (signal.kind === "ice") {
        await receiveIce(viewerPeer(signal.fromId), signal.payload);
      }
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

    const captureLifecycle = createSec27CaptureLifecycle({
      stopLocalCapture: () => {
        s.terminal = true;
        s.active = false;
        teardownController.abort();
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
      sendGenerationTerminal: (ownedGeneration) =>
        host
          ? endHostedStream(ownedGeneration)
          : api.live.leave.mutate({
              streamId,
              generation: ownedGeneration,
            }),
    });
    const pageHideHandler = () => {
      captureLifecycle.terminate("web-pagehide", s.generation);
    };
    const visibilityChangeHandler = () => {
      if (
        typeof document !== "undefined" &&
        document.visibilityState === "hidden"
      ) {
        captureLifecycle.terminate("web-hidden", s.generation);
      }
    };
    if (typeof window !== "undefined") {
      window.addEventListener("pagehide", pageHideHandler);
    }
    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", visibilityChangeHandler);
      visibilityChangeHandler();
    }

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
        await applyRelayCredentials(session.ice, false);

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
          // Permissions can legitimately take longer than the initial lease.
          // This remains provisional (readyAt stays null) and is bounded on both
          // client and server rather than becoming an invisible indefinite live.
          renewHostHeartbeat();
          s.heartbeatTimer = setInterval(renewHostHeartbeat, 5_000);
          s.setupDeadlineTimer = setTimeout(() => {
            if (!s.active || s.hostMediaReady) return;
            void endHostedStream(hostCleanupGeneration);
            terminate({
              message:
                "Camera setup timed out. Start a new live moment to try again.",
            });
          }, HOST_SETUP_CLIENT_DEADLINE_MS);
          const stream = await navigator.mediaDevices.getUserMedia({
            audio: true,
            video: { facingMode: "user" },
          });
          if (!s.active) {
            stream.getTracks().forEach((track) => track.stop());
            return ownedHostGeneration;
          }
          localStreamRef.current = stream;
          if (localVideo) {
            localVideo.srcObject = stream;
            void localVideo.play().catch(() => undefined);
          }
          // Do not expose this stream to viewers until camera capture has really
          // completed and the server has accepted the host heartbeat.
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
        } else {
          setStatus("Waiting for host video…");
        }

        await poll();
        if (s.active) s.pollTimer = setInterval(() => void poll(), 900);
        if (s.active && !s.heartbeatTimer) {
          s.heartbeatTimer = setInterval(() => {
            const request = captureGenerationRequest();
            if (request === null) return;
            const heartbeatGeneration = host
              ? ownedHostGeneration
              : s.generation;
            if (heartbeatGeneration === null) return;
            void api.live.heartbeat
              .mutate({
                streamId,
                generation: heartbeatGeneration,
                ...(host && !s.hostMediaReady ? { setup: true } : {}),
              })
              .catch((error: unknown) => {
                if (generationRequestIsCurrent(request)) report(error);
              });
          }, 5_000);
        }
        return ownedHostGeneration;
      } catch (error) {
        report(error);
        if (host) stopTransport();
        if (
          host &&
          ownedHostGeneration !== null &&
          !s.terminal &&
          !teardownController.signal.aborted
        ) {
          void endHostedStream(ownedHostGeneration);
        }
        return ownedHostGeneration;
      }
    };

    emitMediaPhase("joining");
    const initialisePromise = initialise();
    return () => {
      s.active = false;
      if (typeof window !== "undefined") {
        window.removeEventListener("pagehide", pageHideHandler);
      }
      if (typeof document !== "undefined") {
        document.removeEventListener(
          "visibilitychange",
          visibilityChangeHandler,
        );
      }
      stopTransport();

      // Wait for an in-flight join before leaving. A matching Strict Mode replay
      // aborts this effect-owned teardown during its next setup; a true unmount
      // or stream change still releases the membership after join settles.
      if (!s.terminal && !host) {
        void initialisePromise.then(async () => {
          const leavingGeneration = s.generation;
          if (
            s.joined &&
            leavingGeneration !== null &&
            !teardownController.signal.aborted
          ) {
            // The server applies this only if this effect's media generation is
            // still current, so a delayed cleanup cannot revoke a replacement.
            await api.live.leave
              .mutate({ streamId, generation: leavingGeneration })
              .catch(() => undefined);
          }
        });
      } else if (!s.terminal) {
        void initialisePromise.then((ownedHostGeneration) => {
          if (
            ownedHostGeneration !== null &&
            !teardownController.signal.aborted
          ) {
            void endHostedStream(ownedHostGeneration);
          }
        });
      }
    };
  }, [api, currentUserId, host, streamId]);

  return (
    <div>
      <div
        style={{
          position: "relative",
          width: "100%",
          aspectRatio: "16 / 9",
          overflow: "hidden",
          background: "#0a0a0a", // Fixed video black is independent of the app theme.
          borderRadius: 12,
        }}
      >
        {host ? (
          <video
            ref={localVideoRef}
            autoPlay
            muted
            playsInline
            style={{
              width: "100%",
              height: "100%",
              objectFit: "cover",
              transform: "scaleX(-1)",
            }}
          />
        ) : (
          <video
            ref={remoteVideoRef}
            autoPlay
            playsInline
            controls={status === "Live"}
            style={{ width: "100%", height: "100%", objectFit: "cover" }}
          />
        )}
        {statusPresentation.message ? (
          <div
            style={{
              position: "absolute",
              inset: 0,
              display: "grid",
              placeItems: "center",
              padding: SPACE[16],
              pointerEvents: "none",
            }}
          >
            <div
              style={{
                maxWidth: "100%",
                borderRadius: 12,
                padding: `${SPACE[10]}px ${SPACE[14]}px`,
                backgroundColor: statusPresentation.backplateColor,
              }}
            >
              <StatusMessage
                message={statusPresentation.message}
                announce={
                  !(errorRecoveryInRoute && statusPresentation.tone === "error")
                }
                tone={statusPresentation.tone}
                style={{
                  ...TYPE.label,
                  textAlign: "center",
                }}
              />
            </div>
          </div>
        ) : null}
      </div>
      <div
        style={{
          padding: `${SPACE[10]}px ${SPACE[14]}px ${SPACE[12]}px`,
          color: "#F9F8F5",
          ...TYPE.meta,
          // Raw HTML treats a numeric line-height as a font-size multiplier;
          // the shared React Native token is in points, so pin it to pixels.
          lineHeight: `${TYPE.meta.lineHeight}px`,
        }}
      >
        Some networks need a TURN relay for reliable video.
      </div>
    </div>
  );
}

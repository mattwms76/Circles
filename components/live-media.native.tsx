import Constants from "expo-constants";
import React, { useEffect, useRef, useState } from "react";
import {
  AppState,
  StyleSheet,
  Text,
  View,
  type AppStateStatus,
  type HostComponent,
  type StyleProp,
  type ViewStyle,
} from "react-native";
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

type NativeDescription = { type: "offer" | "answer"; sdp: string };
type NativeCandidate = {
  candidate: string;
  sdpMid?: string | null;
  sdpMLineIndex?: number | null;
  toJSON?: () => Record<string, unknown>;
};
type NativeTrack = { stop: () => void };
type NativeStream = {
  getTracks: () => NativeTrack[];
  toURL: () => string;
};
type NativePeer = {
  localDescription: NativeDescription | null;
  remoteDescription: NativeDescription | null;
  connectionState: string;
  signalingState: string;
  onicecandidate:
    ((event: { candidate: NativeCandidate | null }) => void) | null;
  ontrack: ((event: { streams: NativeStream[] }) => void) | null;
  onconnectionstatechange: (() => void) | null;
  addTrack: (track: NativeTrack, stream: NativeStream) => void;
  createOffer: (options?: {
    iceRestart?: boolean;
  }) => Promise<NativeDescription>;
  createAnswer: () => Promise<NativeDescription>;
  setConfiguration: (configuration: NativeIceConfiguration) => void;
  setLocalDescription: (description: NativeDescription) => Promise<void>;
  setRemoteDescription: (description: unknown) => Promise<void>;
  addIceCandidate: (candidate: unknown) => Promise<void>;
  close: () => void;
};
type RTCViewProps = {
  streamURL: string;
  style?: StyleProp<ViewStyle>;
  objectFit?: "contain" | "cover";
  mirror?: boolean;
};
type NativeIceConfiguration = {
  iceServers: {
    urls: string[];
    username?: string;
    credential?: string;
    credentialType?: "password";
  }[];
};
type NativeRTCView =
  React.ComponentType<RTCViewProps> | HostComponent<RTCViewProps>;
type NativeWebRTC = {
  RTCPeerConnection: new (configuration: NativeIceConfiguration) => NativePeer;
  RTCIceCandidate: new (candidate: NativeCandidate) => unknown;
  RTCSessionDescription: new (description: NativeDescription) => unknown;
  RTCView: NativeRTCView;
  mediaDevices: {
    getUserMedia: (constraints: {
      audio: boolean;
      video: { facingMode: "user" };
    }) => Promise<NativeStream>;
  };
};

type EpochNativeCandidate = NativeCandidate & LiveIceCandidateEnvelope;
type EpochNativeDescription = NativeDescription & LiveOfferEpoch;

type PeerState = {
  connection: NativePeer;
  pendingIce: EpochNativeCandidate[];
  restartPending: boolean;
  /** Hosts bind a peer to the exact viewer lifecycle from authority polling. */
  viewerGeneration: number | null;
  localOfferEpoch: number;
  remoteOfferEpoch: number | null;
};

function nativeIceConfiguration(
  relay: LiveTurnCredentials | null,
): NativeIceConfiguration {
  return { iceServers: liveIceServerList(relay) };
}

function isNativeWebRTC(value: unknown): value is NativeWebRTC {
  if (!value || typeof value !== "object") return false;
  const mediaDevices = Reflect.get(value, "mediaDevices");
  return (
    typeof Reflect.get(value, "RTCPeerConnection") === "function" &&
    typeof Reflect.get(value, "RTCIceCandidate") === "function" &&
    typeof Reflect.get(value, "RTCSessionDescription") === "function" &&
    (typeof Reflect.get(value, "RTCView") === "function" ||
      Reflect.get(value, "RTCView") === "RTCVideoView") &&
    !!mediaDevices &&
    typeof mediaDevices === "object" &&
    typeof Reflect.get(mediaDevices, "getUserMedia") === "function"
  );
}

type LifecycleCoordinator = {
  begin: () => symbol;
  isCurrent: (token: symbol) => boolean;
  complete: (token: symbol) => void;
};

/**
 * Coordinates an asynchronous setup/teardown pair without reading a React ref
 * during render. A replacement effect adopts the active live membership before
 * a previous setup has settled (including React strict-mode effect replay).
 */
function createLifecycleCoordinator(): LifecycleCoordinator {
  let current: symbol | null = null;
  return {
    begin: () => {
      const token = Symbol("live-media-lifecycle");
      current = token;
      return token;
    },
    isCurrent: (token) => current === token,
    complete: (token) => {
      if (current === token) current = null;
    },
  };
}

function parseDescription(
  payload: string,
  type: "offer" | "answer",
): EpochNativeDescription {
  const description = parseDescriptionFields(payload, type);
  return {
    type,
    sdp: description.sdp,
    ...(description.liveOfferEpoch === undefined
      ? {}
      : { liveOfferEpoch: description.liveOfferEpoch }),
  };
}

function parseCandidate(payload: string): EpochNativeCandidate {
  const candidate = parseCandidateFields(payload);
  return {
    candidate: candidate.candidate,
    sdpMid: candidate.sdpMid ?? null,
    sdpMLineIndex: candidate.sdpMLineIndex ?? null,
    ...(candidate.liveOfferEpoch === undefined
      ? {}
      : { liveOfferEpoch: candidate.liveOfferEpoch }),
  };
}

/** Native RTC transport. Expo Go deliberately never loads the native module. */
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
  const localStreamRef = useRef<NativeStream | null>(null);
  const peersRef = useRef<Map<number, PeerState>>(new Map());
  const callbackRef = useRef({
    onError,
    onReady,
    onHostLease,
    onMediaPhaseChange,
  });
  const [api] = useState<LiveApi>(
    () => createTRPCClient() as unknown as LiveApi,
  );
  const [lifecycle] = useState(createLifecycleCoordinator);
  const [RTCView, setRTCView] = useState<NativeRTCView | null>(null);
  const [streamURL, setStreamURL] = useState<string | null>(null);
  const [status, setStatus] = useState(
    host ? "Preparing camera…" : "Joining live stream…",
  );
  const expoGoMessage =
    Constants.appOwnership === "expo" ||
    Constants.executionEnvironment === "storeClient"
      ? "Live video needs a development or release build; Expo Go cannot load react-native-webrtc."
      : null;
  const displayedStatus = expoGoMessage ?? status;
  const statusPresentation = liveMediaStatusPresentation(
    displayedStatus,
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
    if (expoGoMessage) {
      callbackRef.current.onMediaPhaseChange?.({
        phase: "joining",
        generation: null,
      });
      callbackRef.current.onMediaPhaseChange?.({
        phase: "error",
        generation: null,
        message: expoGoMessage,
      });
      callbackRef.current.onError?.(expoGoMessage);
      if (host) {
        void api.live.join
          .mutate({ streamId })
          .then(({ generation }) =>
            api.live.end.mutate({ streamId, generation }),
          )
          .catch(() => undefined);
      }
      return;
    }

    let webRtc: NativeWebRTC;
    const lifecycleToken = lifecycle.begin();
    const s = createLiveMediaState<NativeIceConfiguration>();
    const core = createLiveMediaCore<PeerState, NativeIceConfiguration>({
      api,
      callbackRef,
      host,
      iceConfigurationFor: nativeIceConfiguration,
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

    let nativeModuleUnavailable = false;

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
      setStreamURL(null);
    };

    const addQueuedIce = async (peer: PeerState) => {
      if (!peer.connection.remoteDescription) return;
      const { apply, retain } = splitPendingLiveIceForOfferEpoch(
        peer.pendingIce,
        peer.remoteOfferEpoch,
      );
      peer.pendingIce = retain;
      for (const candidate of apply) {
        await peer.connection.addIceCandidate(
          new webRtc.RTCIceCandidate(candidate),
        );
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
        await peer.connection.addIceCandidate(
          new webRtc.RTCIceCandidate(candidate),
        );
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
      await peer.connection.addIceCandidate(
        new webRtc.RTCIceCandidate(candidate),
      );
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
      candidate: NativeCandidate,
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

      const connection = new webRtc.RTCPeerConnection(
        requireIceConfiguration(),
      );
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
      const connection = new webRtc.RTCPeerConnection(
        requireIceConfiguration(),
      );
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
        if (!stream || stream.getTracks().length === 0 || !s.active) return;
        if (!s.viewerMediaReady) {
          s.viewerMediaReady = true;
          s.viewerRecoveryAttempts = 0;
          setStreamURL(stream.toURL());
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
     * Server resets are recoverable: close the old direct peer and replace the
     * viewer media lifecycle with exactly one fresh, generation-bound join.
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
      setStreamURL(null);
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
          await peer.connection.setRemoteDescription(
            new webRtc.RTCSessionDescription(answer),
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
        await refreshRelay(existingPeer?.connection.remoteDescription !== null);
        if (!generationRequestIsCurrent(request)) return;
        const peer = viewerPeer(signal.fromId);
        const offer = parseDescription(signal.payload, "offer");
        await peer.connection.setRemoteDescription(
          new webRtc.RTCSessionDescription(offer),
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
    const terminateForAppState = (nextAppState: AppStateStatus) => {
      if (nextAppState === "inactive" || nextAppState === "background") {
        captureLifecycle.terminate(
          nextAppState === "inactive" ? "native-inactive" : "native-background",
          s.generation,
        );
      }
    };
    const appStateSubscription = AppState.addEventListener(
      "change",
      terminateForAppState,
    );
    const initialAppState = AppState.currentState;
    if (
      initialAppState === "active" ||
      initialAppState === "inactive" ||
      initialAppState === "background"
    ) {
      terminateForAppState(initialAppState);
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
          // Permission/capture may outlive the 45-second host lease. These are
          // provisional setup heartbeats only; readyAt remains null until the
          // ready heartbeat below succeeds, and both sides retain a deadline.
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
          const stream = await webRtc.mediaDevices.getUserMedia({
            audio: true,
            video: { facingMode: "user" },
          });
          if (!s.active) {
            stream.getTracks().forEach((track) => track.stop());
            return ownedHostGeneration;
          }
          localStreamRef.current = stream;
          setStreamURL(stream.toURL());
          // The stream is discoverable only after a successful native capture
          // and a server-side ready heartbeat, never merely after create().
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
        if (host && ownedHostGeneration !== null && !s.terminal) {
          void endHostedStream(ownedHostGeneration);
        }
        return ownedHostGeneration;
      }
    };

    emitMediaPhase("joining");
    const initialisePromise = (async (): Promise<number | null> => {
      try {
        // Dynamic loading remains behind the Expo Go guard, so the stock Expo
        // client never evaluates an unlinked react-native-webrtc module.
        const nativeModule: unknown = await import("react-native-webrtc");
        if (!isNativeWebRTC(nativeModule)) {
          throw new Error("The native WebRTC module is incomplete.");
        }
        webRtc = nativeModule;
        if (!s.active) return null;
        setRTCView(() => webRtc.RTCView);
        return await initialise();
      } catch {
        if (!s.active) return null;
        nativeModuleUnavailable = true;
        const message =
          "Live video native support is unavailable. Rebuild the app with the WebRTC config plugin.";
        setStatus(message);
        emitMediaPhase("error", message);
        callbackRef.current.onError?.(message);
        return null;
      }
    })();
    return () => {
      appStateSubscription.remove();
      s.active = false;
      stopTransport();

      // Setup must settle before a joined viewer can leave. If another effect
      // took over meanwhile, it owns the membership and no stale cleanup can
      // terminate the replacement session.
      void initialisePromise.then(async (ownedHostGeneration) => {
        if (!lifecycle.isCurrent(lifecycleToken)) return;
        if (s.terminal || nativeModuleUnavailable) {
          lifecycle.complete(lifecycleToken);
        } else if (!host && s.joined) {
          const leavingGeneration = s.generation;
          if (leavingGeneration !== null) {
            // A new effect can join while this setup settles. The server-side
            // generation CAS makes this cleanup a no-op for that replacement.
            await api.live.leave
              .mutate({ streamId, generation: leavingGeneration })
              .catch(() => undefined);
          }
        } else if (host && ownedHostGeneration !== null) {
          await endHostedStream(ownedHostGeneration);
        }
        lifecycle.complete(lifecycleToken);
      });
    };
  }, [api, currentUserId, expoGoMessage, host, lifecycle, streamId]);

  return (
    <View>
      <View style={styles.frame}>
        {RTCView && streamURL ? (
          <RTCView
            streamURL={streamURL}
            style={styles.video}
            objectFit="cover"
            mirror={host}
          />
        ) : null}
        {statusPresentation.message ? (
          <View style={styles.overlay} pointerEvents="none">
            <View
              style={[
                styles.statusBackplate,
                { backgroundColor: statusPresentation.backplateColor },
              ]}
            >
              <StatusMessage
                message={statusPresentation.message}
                announce={
                  !(errorRecoveryInRoute && statusPresentation.tone === "error")
                }
                tone={statusPresentation.tone}
                style={styles.status}
              />
            </View>
          </View>
        ) : null}
      </View>
      <View style={styles.networkNote}>
        <Text style={styles.networkNoteText}>
          Some networks need a TURN relay for reliable video.
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  frame: {
    width: "100%",
    aspectRatio: 16 / 9,
    overflow: "hidden",
    borderRadius: 12,
    backgroundColor: "#0a0a0a", // Fixed video black is independent of the app theme.
  },
  video: { width: "100%", height: "100%" },
  overlay: {
    ...StyleSheet.absoluteFill,
    alignItems: "center",
    justifyContent: "center",
    padding: SPACE[16],
  },
  statusBackplate: {
    maxWidth: "100%",
    borderRadius: 12,
    paddingHorizontal: SPACE[14],
    paddingVertical: SPACE[10],
  },
  status: {
    ...TYPE.label,
    textAlign: "center",
  },
  networkNote: {
    paddingHorizontal: SPACE[14],
    paddingTop: SPACE[10],
    paddingBottom: SPACE[12],
  },
  networkNoteText: { color: "#F9F8F5", ...TYPE.meta },
});

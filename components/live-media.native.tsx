import Constants from "expo-constants";
import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  AppState,
  type AppStateStatus,
  StyleSheet,
  Text,
  View,
  type HostComponent,
  type StyleProp,
  type ViewStyle,
} from "react-native";

import { createTRPCClient } from "@/lib/trpc";
import { createActorBoundLiveApi } from "@/lib/live-actor-api";
import { credentialAdmission } from "@/lib/credential-admission";
import { liveAudioSessionCoordinator } from "@/lib/live-audio-session";
import { useLiveCredentialGeneration } from "@/hooks/use-live-credential-generation";
import { StatusMessage } from "./status-message";
import { SPACE, TYPE } from "../lib/ui-scales";
import { liveMediaStatusPresentation } from "./live-ui";
import type { A26LiveMediaPhaseChange } from "../lib/live-media-state";
import type { LiveHostLease } from "./live-ui";
import {
  createLiveMediaSession,
  createLiveMediaSessionCoordinator,
  type LiveConnection,
  type LivePlatform,
} from "./live-media-session";
import {
  liveIceServerList,
  type LiveApi,
  type LiveMediaProps,
} from "./live-media-shared";
import {
  liveConnectionQualityLabel,
  type LiveConnectionQuality,
  type LiveKitClientModule,
  type LiveSfuRemoteTrack,
} from "./live-sfu-room";
import { t } from "../lib/i18n";

type NativeDescription = {
  type: "offer" | "answer";
  sdp: string;
  liveOfferEpoch?: number;
};
type NativeCandidate = {
  candidate: string;
  sdpMid?: string | null;
  sdpMLineIndex?: number | null;
  liveOfferEpoch?: number;
  toJSON?: () => Record<string, unknown>;
};
type NativeTrack = { stop: () => void };
type NativeStream = {
  getTracks: () => NativeTrack[];
  toURL: () => string;
};

type RTCViewProps = {
  streamURL: string;
  style?: StyleProp<ViewStyle>;
  objectFit?: "contain" | "cover";
  mirror?: boolean;
};

type NativeIceConfiguration = {
  iceServers: ReturnType<typeof liveIceServerList>;
};

type NativeRTCView =
  React.ComponentType<RTCViewProps> | HostComponent<RTCViewProps>;

type NativeVideoViewProps = {
  videoTrack?: unknown;
  style?: ViewStyle;
  objectFit?: "contain" | "cover";
  mirror?: boolean;
};
type NativeVideoView = React.ComponentType<NativeVideoViewProps>;

/** The subset of @livekit/react-native this adapter touches. */
type NativeLiveKit = {
  registerGlobals(): void;
  AudioSession: {
    startAudioSession(): Promise<void>;
    stopAudioSession(): Promise<void>;
  };
  VideoView: NativeVideoView;
};

function isNativeLiveKit(value: unknown): value is NativeLiveKit {
  if (!value || typeof value !== "object") return false;
  const audioSession = Reflect.get(value, "AudioSession");
  return (
    typeof Reflect.get(value, "registerGlobals") === "function" &&
    typeof Reflect.get(value, "VideoView") === "function" &&
    !!audioSession &&
    typeof Reflect.get(audioSession, "startAudioSession") === "function" &&
    typeof Reflect.get(audioSession, "stopAudioSession") === "function"
  );
}

// registerGlobals() installs LiveKit's WebRTC globals once per JS runtime.
let liveKitGlobalsRegistered = false;

/**
 * The subset of @livekit/react-native-webrtc (LiveKit's maintained fork of
 * react-native-webrtc, required by the LiveKit SDK) this adapter touches. The
 * P2P fallback uses the same module, so only one WebRTC native library ships.
 */
type NativeWebRTC = {
  RTCPeerConnection: new (configuration: NativeIceConfiguration) => {
    signalingState: string;
    connectionState: string;
    remoteDescription: unknown;
    localDescription: unknown;
    createOffer(options?: { iceRestart?: boolean }): Promise<NativeDescription>;
    createAnswer(): Promise<NativeDescription>;
    setLocalDescription(description: NativeDescription): Promise<void>;
    setRemoteDescription(description: NativeDescription): Promise<void>;
    addIceCandidate(candidate: NativeCandidate): Promise<void>;
    addTrack(track: NativeTrack, stream: NativeStream): void;
    setConfiguration(configuration: NativeIceConfiguration): void;
    close(): void;
    onicecandidate:
      ((event: { candidate: NativeCandidate | null }) => void) | null;
    ontrack:
      | ((event: { streams: NativeStream[]; track?: NativeTrack }) => void)
      | null;
    onconnectionstatechange: (() => void) | null;
  };
  RTCIceCandidate: new (candidate: NativeCandidate) => NativeCandidate;
  RTCSessionDescription: new (
    description: NativeDescription,
  ) => NativeDescription;
  mediaDevices: {
    getUserMedia(constraints: {
      audio: boolean;
      video: { facingMode: string };
    }): Promise<NativeStream>;
  };
  RTCView: NativeRTCView;
};

function nativeIceConfiguration(
  relay: Parameters<typeof liveIceServerList>[0],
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
      Reflect.get(value, "RTCView") === "RTCVideoView" ||
      Reflect.get(value, "RTCView") === "LKRNRTCVideoView") &&
    !!mediaDevices &&
    typeof mediaDevices === "object" &&
    typeof Reflect.get(mediaDevices, "getUserMedia") === "function"
  );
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
  const [coordinator] = useState(createLiveMediaSessionCoordinator);
  const [transportApi] = useState<LiveApi>(() => createTRPCClient());
  const credentialGeneration = useLiveCredentialGeneration();
  const api = useMemo(
    () =>
      createActorBoundLiveApi(
        transportApi,
        { id: currentUserId, credentialGeneration },
        credentialAdmission.isGenerationAdmitted,
      ),
    [transportApi, currentUserId, credentialGeneration],
  );
  // Callbacks are read through a ref so a parent re-render never tears down and
  // rejoins the stream; only a genuine identity or route change should.
  const latestCallbacks = useRef({
    onError,
    onReady,
    onHostLease,
    onMediaPhaseChange,
  });
  const [callbacks] = useState(() => ({
    onError: (message: string) => latestCallbacks.current.onError?.(message),
    onReady: (generation?: number) =>
      latestCallbacks.current.onReady?.(generation),
    onHostLease: (lease: LiveHostLease) =>
      latestCallbacks.current.onHostLease?.(lease),
    onMediaPhaseChange: (change: A26LiveMediaPhaseChange) =>
      latestCallbacks.current.onMediaPhaseChange?.(change),
  }));
  useEffect(() => {
    latestCallbacks.current = {
      onError,
      onReady,
      onHostLease,
      onMediaPhaseChange,
    };
  }, [onError, onHostLease, onMediaPhaseChange, onReady]);
  const [RTCView, setRTCView] = useState<NativeRTCView | null>(null);
  const [streamURL, setStreamURL] = useState<string | null>(null);
  const [VideoView, setVideoView] = useState<NativeVideoView | null>(null);
  const [remoteVideoTrack, setRemoteVideoTrack] =
    useState<LiveSfuRemoteTrack | null>(null);
  const [connectionQuality, setConnectionQuality] =
    useState<LiveConnectionQuality | null>(null);
  const [status, setStatus] = useState(
    host ? "Preparing camera…" : "Joining live stream…",
  );
  const expoGoMessage =
    Constants.appOwnership === "expo" ||
    Constants.executionEnvironment === "storeClient"
      ? t("live.liveVideoNeedsADevelopmentOr")
      : null;
  const displayedStatus = expoGoMessage ?? status;
  const statusPresentation = liveMediaStatusPresentation(
    displayedStatus,
    errorRecoveryInRoute,
  );

  useEffect(() => {
    if (expoGoMessage) {
      callbacks.onMediaPhaseChange?.({ phase: "joining", generation: null });
      callbacks.onMediaPhaseChange?.({
        phase: "error",
        generation: null,
        message: expoGoMessage,
      });
      callbacks.onError?.(expoGoMessage);
      // Stock Expo never joins, publishes, or claims a replacement host generation.
      // A previously created setup remains governed by the independent server lease expiry.
      return;
    }

    let active = true;
    // Assigned by the dynamic import below and read only after start() begins.
    let webRtc: NativeWebRTC | null = null;
    let audioLease: Promise<() => Promise<void>> | null = null;

    const platform: LivePlatform<NativeStream> = {
      sfu: {
        async loadClient() {
          const liveKit: unknown = await import("@livekit/react-native");
          if (!isNativeLiveKit(liveKit)) {
            throw new Error("The LiveKit native module is incomplete.");
          }
          if (!liveKitGlobalsRegistered) {
            liveKit.registerGlobals();
            liveKitGlobalsRegistered = true;
          }
          if (!active) throw new Error("Native live session stopped.");
          audioLease = liveAudioSessionCoordinator.acquire(
            liveKit.AudioSession,
          );
          await audioLease;
          if (active) setVideoView(() => liveKit.VideoView);
          return (await import("livekit-client")) as unknown as LiveKitClientModule;
        },
        showRemoteTracks(tracks) {
          // Remote audio plays through the started audio session; video
          // renders via LiveKit's VideoView so adaptive streaming sees it.
          setRemoteVideoTrack(tracks?.video ?? null);
        },
      },
      createConnection(configuration) {
        const runtime = webRtc;
        if (!runtime)
          throw new Error("The native WebRTC module is incomplete.");
        return new runtime.RTCPeerConnection(
          configuration as NativeIceConfiguration,
        ) as unknown as LiveConnection;
      },
      iceConfigurationFor: nativeIceConfiguration,
      toIceCandidate(value) {
        const runtime = webRtc;
        if (!runtime)
          throw new Error("The native WebRTC module is incomplete.");
        return new runtime.RTCIceCandidate(value as NativeCandidate);
      },
      toSessionDescription(value) {
        const runtime = webRtc;
        if (!runtime)
          throw new Error("The native WebRTC module is incomplete.");
        return new runtime.RTCSessionDescription(value as NativeDescription);
      },
      acquireLocalStream() {
        const runtime = webRtc;
        if (!runtime)
          throw new Error("The native WebRTC module is incomplete.");
        return runtime.mediaDevices.getUserMedia({
          audio: true,
          video: { facingMode: "user" },
        });
      },
      streamTracks(stream) {
        return stream.getTracks();
      },
      stopStream(stream) {
        stream.getTracks().forEach((track) => track.stop());
      },
      showLocalStream(stream) {
        setStreamURL(stream ? stream.toURL() : null);
      },
      acceptRemoteStream(stream) {
        return (
          Boolean(stream) && (stream as NativeStream).getTracks().length > 0
        );
      },
      showRemoteStream(stream) {
        setStreamURL(stream ? (stream as NativeStream).toURL() : null);
      },
      registerTerminalTriggers(onTerminate) {
        const terminateForAppState = (nextAppState: AppStateStatus) => {
          if (nextAppState === "inactive") {
            onTerminate("native-inactive");
          } else if (nextAppState === "background") {
            onTerminate("native-background");
          }
        };
        const subscription = AppState.addEventListener(
          "change",
          terminateForAppState,
        );
        const initialAppState = AppState.currentState;
        if (
          initialAppState === "inactive" ||
          initialAppState === "background"
        ) {
          terminateForAppState(initialAppState);
        }
        return () => subscription.remove();
      },
    };

    const session = createLiveMediaSession<NativeStream>({
      api,
      streamId,
      host,
      currentUserId,
      coordinator,
      platform,
      callbacks,
      setStatus,
      setConnectionQuality,
    });

    void (async () => {
      try {
        // Dynamic loading remains behind the Expo Go guard, so the stock Expo
        // client never evaluates an unlinked react-native-webrtc module.
        const nativeModule: unknown =
          await import("@livekit/react-native-webrtc");
        if (!isNativeWebRTC(nativeModule)) {
          throw new Error("The native WebRTC module is incomplete.");
        }
        webRtc = nativeModule;
        if (!active) return;
        setRTCView(() => nativeModule.RTCView);
        await session.start();
      } catch {
        if (!active) return;
        const message = t("live.liveVideoNativeSupportIsUnavailable");
        setStatus(message);
        callbacks.onMediaPhaseChange?.({
          phase: "error",
          generation: null,
          message,
        });
        callbacks.onError?.(message);
        await session.stop();
      }
    })();

    return () => {
      active = false;
      void session
        .stop()
        .then(async () => {
          // startAudioSession may settle after unmount; drain that exact lease too.
          const release = await audioLease;
          await release?.();
        })
        .catch(() => undefined);
    };
  }, [
    api,
    callbacks,
    coordinator,
    currentUserId,
    expoGoMessage,
    host,
    streamId,
  ]);

  return (
    <View>
      <View style={styles.frame}>
        {VideoView && remoteVideoTrack && !host ? (
          <VideoView
            videoTrack={remoteVideoTrack}
            style={styles.video}
            objectFit="cover"
          />
        ) : RTCView && streamURL ? (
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
        <Text
          style={styles.networkNoteText}
          accessibilityLabel={
            connectionQuality
              ? liveConnectionQualityLabel(connectionQuality)
              : undefined
          }
        >
          {connectionQuality
            ? liveConnectionQualityLabel(connectionQuality)
            : t("live.someNetworksNeedATurnRelay")}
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

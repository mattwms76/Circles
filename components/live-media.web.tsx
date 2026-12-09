import { useEffect, useRef, useState } from "react";

import { createTRPCClient } from "@/lib/trpc";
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
  type LiveSfuRemoteTracks,
} from "./live-sfu-room";
import { t } from "../lib/i18n";

function browserIceConfiguration(
  relay: Parameters<typeof liveIceServerList>[0],
): RTCConfiguration {
  return { iceServers: liveIceServerList(relay) };
}

/**
 * Browser live video. The server selects the transport per join: the LiveKit
 * SFU (livekit-client) or the P2P fallback with authenticated tRPC signaling.
 */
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
  const stageRef = useRef<HTMLDivElement | null>(null);
  const [localOn, setLocalOn] = useState(false);
  const [coordinator] = useState(createLiveMediaSessionCoordinator);
  const [api] = useState(() => createTRPCClient() as unknown as LiveApi);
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
  const [status, setStatus] = useState(
    host ? "Preparing camera…" : "Joining live stream…",
  );
  const [connectionQuality, setConnectionQuality] =
    useState<LiveConnectionQuality | null>(null);
  const statusPresentation = liveMediaStatusPresentation(
    status,
    errorRecoveryInRoute,
  );

  useEffect(() => {
    const localVideo = localVideoRef.current;
    const remoteVideo = remoteVideoRef.current;
    const stage = stageRef.current;

    let attachedRemote: LiveSfuRemoteTracks | null = null;
    const extraElements = new Map<string, HTMLVideoElement>();
    const platform: LivePlatform<MediaStream> = {
      sfu: {
        async loadClient() {
          return (await import("livekit-client")) as unknown as LiveKitClientModule;
        },
        showRemoteTracks(tracks) {
          if (!remoteVideo) return;
          for (const previous of [
            attachedRemote?.video,
            attachedRemote?.audio,
          ]) {
            if (
              previous &&
              previous !== tracks?.video &&
              previous !== tracks?.audio
            )
              previous.detach?.(remoteVideo);
          }
          attachedRemote = tracks;
          if (!tracks) {
            remoteVideo.srcObject = null;
            return;
          }
          // attach() keeps adaptive streaming aware of the element's size
          // and visibility, so viewers only receive the layer they render.
          tracks.video?.attach?.(remoteVideo);
          tracks.audio?.attach?.(remoteVideo);
          void remoteVideo.play().catch(() => undefined);
          if (!stage) return;
          const extras = (tracks.publishers ?? []).filter(
            (publisher) => publisher.video && publisher.video !== tracks.video,
          );
          const keep = new Set(extras.map((publisher) => publisher.identity));
          for (const [identity, element] of extraElements) {
            if (keep.has(identity)) continue;
            element.remove();
            extraElements.delete(identity);
          }
          for (const publisher of extras) {
            let element = extraElements.get(publisher.identity);
            if (!element) {
              element = document.createElement("video");
              element.autoplay = true;
              element.playsInline = true;
              element.muted = true;
              element.style.width = "28%";
              element.style.aspectRatio = "16 / 9";
              element.style.objectFit = "cover";
              element.style.borderRadius = "8px";
              stage.appendChild(element);
              extraElements.set(publisher.identity, element);
            }
            publisher.video?.attach?.(element);
            publisher.audio?.attach?.(element);
            void element.play().catch(() => undefined);
          }
        },
      },
      createConnection(configuration) {
        return new RTCPeerConnection(
          configuration as RTCConfiguration,
        ) as unknown as LiveConnection;
      },
      iceConfigurationFor: browserIceConfiguration,
      toIceCandidate(value) {
        return new RTCIceCandidate(value as RTCIceCandidateInit);
      },
      // Browsers accept a plain session-description init object.
      toSessionDescription(value) {
        return value;
      },
      acquireLocalStream() {
        return navigator.mediaDevices.getUserMedia({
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
        if (!localVideo) return;
        localVideo.srcObject = stream;
        setLocalOn(Boolean(stream));
        if (stream) void localVideo.play().catch(() => undefined);
      },
      acceptRemoteStream(_stream, track) {
        return Boolean(track);
      },
      showRemoteStream(stream) {
        if (!remoteVideo) return;
        remoteVideo.srcObject = (stream as MediaStream | null) ?? null;
        if (stream) void remoteVideo.play().catch(() => undefined);
      },
      registerTerminalTriggers(onTerminate) {
        const pageHideHandler = () => onTerminate("web-pagehide");
        const visibilityChangeHandler = () => {
          if (
            typeof document !== "undefined" &&
            document.visibilityState === "hidden"
          ) {
            onTerminate("web-hidden");
          }
        };
        if (typeof window !== "undefined") {
          window.addEventListener("pagehide", pageHideHandler);
        }
        if (typeof document !== "undefined") {
          document.addEventListener(
            "visibilitychange",
            visibilityChangeHandler,
          );
          visibilityChangeHandler();
        }
        return () => {
          if (typeof window !== "undefined") {
            window.removeEventListener("pagehide", pageHideHandler);
          }
          if (typeof document !== "undefined") {
            document.removeEventListener(
              "visibilitychange",
              visibilityChangeHandler,
            );
          }
        };
      },
    };

    const session = createLiveMediaSession<MediaStream>({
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

    void session.start();

    return () => {
      void session.stop();
    };
  }, [api, callbacks, coordinator, currentUserId, host, streamId]);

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
        <video
          ref={localVideoRef}
          autoPlay
          muted
          playsInline
          style={{
            display: host || localOn ? "block" : "none",
            width: host ? "100%" : "28%",
            height: host ? "100%" : "auto",
            aspectRatio: host ? undefined : "16 / 9",
            objectFit: "cover",
            transform: "scaleX(-1)",
            position: host ? "absolute" : "absolute",
            left: host ? 0 : undefined,
            right: host ? 0 : 8,
            top: host ? 0 : 8,
            bottom: host ? 0 : undefined,
          }}
        />
        <video
          ref={remoteVideoRef}
          autoPlay
          playsInline
          controls={!host && status === "Live"}
          style={{
            display: host ? "none" : "block",
            width: "100%",
            height: "100%",
            objectFit: "cover",
          }}
        />
        <div
          ref={stageRef}
          style={{
            position: "absolute",
            left: 8,
            right: host || localOn ? "32%" : 8,
            bottom: 8,
            display: "flex",
            gap: 8,
            pointerEvents: "none",
          }}
        />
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
        {connectionQuality ? (
          <span
            aria-label={liveConnectionQualityLabel(connectionQuality)}
            data-quality={connectionQuality}
          >
            {liveConnectionQualityLabel(connectionQuality)}
          </span>
        ) : (
          t("live.someNetworksNeedATurnRelay")
        )}
      </div>
    </div>
  );
}

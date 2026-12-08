export type Sec27CaptureTerminalReason =
  "native-inactive" | "native-background" | "web-hidden" | "web-pagehide";

/**
 * Stable status passed to the live screen when capture stops but the broadcast
 * stays up. The screen translates it; the session does not show this code.
 */
export const LIVE_CAPTURE_PAUSED = "live-capture-paused";

/**
 * Control Center, backgrounding and a hidden browser tab stop the camera.
 * They do not end the broadcast. Only a real page unload ends it immediately;
 * otherwise the host lease is what ends a stream that is not resumed.
 */
export function captureKeepsServerSession(
  reason: Sec27CaptureTerminalReason,
): boolean {
  return reason !== "web-pagehide";
}

type Sec27CaptureLifecycleOptions = {
  stopLocalCapture: () => void;
  notifyTerminal: (reason: Sec27CaptureTerminalReason) => void;
  sendGenerationTerminal: (generation: number) => Promise<unknown>;
};

type Sec27CaptureLifecycle = {
  /**
   * Stops local capture immediately. A terminal call is sent only after the
   * local teardown and only when this effect owns a generation.
   */
  terminate: (
    reason: Sec27CaptureTerminalReason,
    generation: number | null,
  ) => boolean;
  /**
   * Settles a join that completed after a background transition without
   * reacquiring capture or duplicating a previously sent terminal request.
   */
  bindGenerationAfterTerminal: (generation: number) => boolean;
  /** Background is terminal for this mounted adapter; only a new user action may rejoin. */
  resumeRequiresExplicitRejoin: () => true;
  isTerminal: () => boolean;
};

/**
 * Keeps platform lifecycle callbacks independent from WebRTC/provider APIs.
 * A late join can still release its exact server generation after local capture
 * was stopped, but a foreground event never recreates tracks or peers.
 */
export function createSec27CaptureLifecycle({
  stopLocalCapture,
  notifyTerminal,
  sendGenerationTerminal,
}: Sec27CaptureLifecycleOptions): Sec27CaptureLifecycle {
  let terminal = false;
  let endServerSession = false;
  let terminalRequestSent = false;

  const sendTerminalOnce = (generation: number): boolean => {
    if (!endServerSession || terminalRequestSent) return false;
    terminalRequestSent = true;
    try {
      void sendGenerationTerminal(generation).catch(() => undefined);
    } catch {
      // Lifecycle release is best effort; local capture remains stopped.
    }
    return true;
  };

  return {
    terminate(reason, generation) {
      if (!terminal) {
        terminal = true;
        endServerSession = !captureKeepsServerSession(reason);
        // This synchronous order prevents a background transition from waiting
        // on an API response before camera, microphone, peers, or renderers stop.
        stopLocalCapture();
        notifyTerminal(reason);
      }
      return generation === null ? false : sendTerminalOnce(generation);
    },
    bindGenerationAfterTerminal(generation) {
      return terminal ? sendTerminalOnce(generation) : false;
    },
    resumeRequiresExplicitRejoin() {
      return true;
    },
    isTerminal() {
      return terminal;
    },
  };
}

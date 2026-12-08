import { describe, expect, it, vi } from "vitest";
import {
  createSec27CaptureLifecycle,
  type Sec27CaptureTerminalReason,
} from "../components/capture-lifecycle";
import { sourceWithDataHooks } from "./helpers/with-data-hooks";
import { readLocalizedSource } from "./helpers/localized-source";

const sessionSource = readLocalizedSource(
  new URL("../components/live-media-session.ts", import.meta.url),
  "utf8",
);
const nativeAdapterSource = readLocalizedSource(
  new URL("../components/live-media.native.tsx", import.meta.url),
  "utf8",
);
const webAdapterSource = readLocalizedSource(
  new URL("../components/live-media.web.tsx", import.meta.url),
  "utf8",
);
const liveRouteSource = sourceWithDataHooks("app/live/[id].tsx");

type MockPlatform = {
  stopCapture: () => void;
  emit: (reason: Sec27CaptureTerminalReason, generation: number | null) => void;
  foreground: () => true;
};

function createMockPlatform(events: string[]): MockPlatform {
  const lifecycle = createSec27CaptureLifecycle({
    stopLocalCapture: () => events.push("local-stop"),
    notifyTerminal: (reason) => events.push(`terminal:${reason}`),
    sendGenerationTerminal: async (generation) => {
      events.push(`network-terminal:${generation}`);
    },
  });

  return {
    stopCapture: () => lifecycle.terminate("native-background", null),
    emit: (reason, generation) => lifecycle.terminate(reason, generation),
    foreground: () => lifecycle.resumeRequiresExplicitRejoin(),
  };
}

describe("SEC014 background capture lifecycle", () => {
  it("stops mock tracks, peers, and renderers before the native generation terminal request", async () => {
    const events: string[] = [];
    const lifecycle = createSec27CaptureLifecycle({
      stopLocalCapture: () => {
        events.push("tracks-stopped");
        events.push("peers-closed");
        events.push("renderers-detached");
      },
      notifyTerminal: () => events.push("terminal-notified"),
      sendGenerationTerminal: async (generation) => {
        events.push(`leave:${generation}`);
      },
    });

    lifecycle.terminate("native-inactive", 44);
    await Promise.resolve();

    expect(events).toEqual([
      "tracks-stopped",
      "peers-closed",
      "renderers-detached",
      "terminal-notified",
    ]);
    expect(events).not.toContain("leave:44");
  });

  it("stops capture when the page hides and does not end the broadcast", async () => {
    const events: string[] = [];
    const platform = createMockPlatform(events);

    platform.emit("web-hidden", 71);
    platform.emit("web-pagehide", 71);
    const requiresExplicitRejoin = platform.foreground();
    await Promise.resolve();

    expect(events).toEqual(["local-stop", "terminal:web-hidden"]);
    expect(requiresExplicitRejoin).toBe(true);
    expect(events).not.toContain("reacquire-capture");
    expect(events).not.toContain("network-terminal:71");
  });

  it("ends the server session on a real page unload", async () => {
    const events: string[] = [];
    const platform = createMockPlatform(events);

    platform.emit("web-pagehide", 71);
    await Promise.resolve();

    expect(events).toEqual([
      "local-stop",
      "terminal:web-pagehide",
      "network-terminal:71",
    ]);
  });

  it("does not end a late join that completed after the app was only backgrounded", async () => {
    const sendGenerationTerminal = vi.fn<
      (generation: number) => Promise<unknown>
    >(async () => undefined);
    const stopLocalCapture = vi.fn();
    const notifyTerminal = vi.fn();
    const lifecycle = createSec27CaptureLifecycle({
      stopLocalCapture,
      notifyTerminal,
      sendGenerationTerminal,
    });

    expect(lifecycle.terminate("native-background", null)).toBe(false);
    expect(lifecycle.bindGenerationAfterTerminal(93)).toBe(false);
    expect(lifecycle.terminate("native-background", 93)).toBe(false);
    await Promise.resolve();

    expect(stopLocalCapture).toHaveBeenCalledTimes(1);
    expect(notifyTerminal).toHaveBeenCalledTimes(1);
    expect(sendGenerationTerminal).not.toHaveBeenCalled();
  });

  it("sends one terminal for a late generation after the page unloads", async () => {
    const sendGenerationTerminal = vi.fn<
      (generation: number) => Promise<unknown>
    >(async () => undefined);
    const lifecycle = createSec27CaptureLifecycle({
      stopLocalCapture: vi.fn(),
      notifyTerminal: vi.fn(),
      sendGenerationTerminal,
    });

    expect(lifecycle.terminate("web-pagehide", null)).toBe(false);
    expect(lifecycle.bindGenerationAfterTerminal(93)).toBe(true);
    expect(lifecycle.bindGenerationAfterTerminal(93)).toBe(false);
    await Promise.resolve();

    expect(sendGenerationTerminal).toHaveBeenCalledTimes(1);
    expect(sendGenerationTerminal).toHaveBeenCalledWith(93);
  });

  it("wires the coordinator to native AppState, web visibility/pagehide, and a user-only keyed rejoin", () => {
    // The coordinator is created once, in the shared session module.
    const lifecycleStart = sessionSource.indexOf(
      "const captureLifecycle = createSec27CaptureLifecycle",
    );
    const lifecycleEnd = sessionSource.indexOf(
      "const initialise = async",
      lifecycleStart,
    );
    expect(lifecycleStart).toBeGreaterThan(-1);
    const lifecycle = sessionSource.slice(lifecycleStart, lifecycleEnd);

    expect(lifecycle).toContain("stopTransport();");
    expect(lifecycle).toContain("sendGenerationTerminal");
    // Local capture must stop before any terminal request is sent.
    expect(lifecycle.indexOf("stopTransport();")).toBeLessThan(
      lifecycle.indexOf("sendGenerationTerminal"),
    );
    expect(sessionSource).toContain(
      "bindGenerationAfterTerminal(session.generation)",
    );
    expect(nativeAdapterSource).toContain("AppState.addEventListener");
    // The registered listener must be removable on teardown.
    expect(nativeAdapterSource).toContain("subscription.remove()");
    expect(nativeAdapterSource).toContain('"native-inactive"');
    expect(nativeAdapterSource).toContain('"native-background"');
    expect(webAdapterSource).toContain('window.addEventListener("pagehide"');
    // Formatting may wrap the call; assert the listener and event name separately.
    expect(webAdapterSource).toContain("document.addEventListener(");
    expect(webAdapterSource).toContain('"visibilitychange"');
    expect(webAdapterSource).toContain('document.visibilityState === "hidden"');
    expect(liveRouteSource).toContain("key={mediaAttempt}");
    expect(liveRouteSource).toContain("const rejoinLiveMedia = useCallback");
    expect(liveRouteSource).toContain("Rejoin live video");
    expect(liveRouteSource).toContain("Resume live video");
    expect(liveRouteSource).toContain("useLiveStreamList(streamId)");
    expect(sessionSource).toContain("LIVE_CAPTURE_PAUSED");
  });
});

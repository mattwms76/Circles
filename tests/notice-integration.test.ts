import { liveMediaSource } from "./helpers/live-media-source";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createScreenSource } from "./helpers/create-source";
import { circleScreenSource } from "./helpers/circle-source";
import { postCardSource } from "./helpers/post-card-source";
import { chatScreenSource } from "./helpers/chat-source";
import { circlesProviderSource } from "./helpers/provider-source";
import { sourceWithDataHooks } from "./helpers/with-data-hooks";
import { readLocalizedSource } from "./helpers/localized-source";

const native = vi.hoisted(() => ({
  platform: "ios",
  announcements: [] as {
    message: string;
    options?: { queue?: boolean; priority?: "low" | "default" | "high" };
  }[],
}));

vi.mock("react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react")>();
  return {
    ...actual,
    useEffect: (setup: () => void | (() => void)) => {
      void setup();
    },
    useState: (initialValue: unknown) => [
      typeof initialValue === "function" ? initialValue() : initialValue,
      vi.fn(),
    ],
  };
});

vi.mock("react-native", () => ({
  Platform: {
    get OS() {
      return native.platform;
    },
  },
  AccessibilityInfo: {
    announceForAccessibilityWithOptions: (
      message: string,
      options: { queue?: boolean; priority?: "low" | "default" | "high" },
    ) => {
      native.announcements.push({ message, options });
    },
  },
}));

vi.mock("@/components/circles-ui", () => ({
  C: { action: "#A53728", secondary: "#4D5948" },
  T: "T",
  Heading: "T",
}));

const { StatusMessage } = await import("../components/status-message");

function source(path: string) {
  return readLocalizedSource(new URL(`../${path}`, import.meta.url), "utf8");
}

const contextCore = source("hooks/circles-context-core.ts");
const contextProvider = circlesProviderSource();
const liveRoute = sourceWithDataHooks("app/live/[id].tsx");
const unsupportedLiveMedia = source("components/live-media.tsx");
const webLiveMedia = liveMediaSource("web");
const nativeLiveMedia = liveMediaSource("native");
const sharedLiveMedia = source("components/live-media-shared.ts");

const noticeProducerSources = [
  sourceWithDataHooks("app/(tabs)/discover.tsx"),
  sourceWithDataHooks("components/profile-screen.tsx"),
  postCardSource(),
  createScreenSource(),
  chatScreenSource(),
  circleScreenSource(),
  sourceWithDataHooks("components/app-shell.tsx"),
  sourceWithDataHooks("components/circle-card.tsx"),
  liveRoute,
];

describe("D26-07 / D26-21 notice integration", () => {
  beforeEach(() => {
    native.platform = "ios";
    native.announcements.length = 0;
  });

  it("exposes the provider's existing typed tone through the shared context", () => {
    expect(contextCore).toContain(
      "notify: (message: string, tone?: StatusTone) => void;",
    );
    expect(contextProvider).toContain(
      '(message: string, tone: StatusTone = "info") => {',
    );
    expect(contextProvider).toContain("notify: showNotice,");
  });

  it("keeps a duplicate visual status visible without adding another platform announcement", () => {
    const visualOnly = StatusMessage({
      message: "Live video is unavailable.",
      tone: "error",
      announce: false,
    });

    expect(native.announcements).toEqual([]);
    expect(visualOnly?.props.accessibilityRole).toBeUndefined();
    expect(visualOnly?.props.accessibilityLiveRegion).toBeUndefined();

    native.platform = "web";
    const webVisualOnly = StatusMessage({
      message: "Live video is unavailable.",
      tone: "error",
      announce: false,
    });
    expect(webVisualOnly?.props["aria-live"]).toBeUndefined();
  });

  it("uses one route-owned assertive recovery announcement and non-announcing media placeholders", () => {
    expect(liveRoute).toContain("onError={handleLiveMediaError}");
    expect(liveRoute).toContain('mediaState.phase === "error"');
    expect(liveRoute).toContain('tone="error"');
    expect(liveRoute).toContain("errorRecoveryInRoute");
    expect(liveRoute).not.toContain("announce={false}");
    expect(unsupportedLiveMedia).toContain("<StatusMessage");
    expect(unsupportedLiveMedia).toMatch(
      /message=\{\s*errorRecoveryInRoute \? "Video unavailable" : message\s*\}/,
    );
    expect(unsupportedLiveMedia).toContain("announce={!errorRecoveryInRoute}");
    for (const adapter of [webLiveMedia, nativeLiveMedia]) {
      expect(adapter).toContain(
        '!(errorRecoveryInRoute && statusPresentation.tone === "error")',
      );
    }
    expect(unsupportedLiveMedia).not.toContain('accessibilityRole="alert"');
  });

  it("uses feature-safe recovery copy and explicit success or error tones for every declared producer", () => {
    for (const producer of noticeProducerSources) {
      expect(producer).not.toMatch(/\b(?:error|e)\.message\b/);
      expect(producer).not.toMatch(/\b(?:error|e) instanceof Error\b/);
    }

    expect(noticeProducerSources.join("\n")).toContain('"success"');
    expect(noticeProducerSources.join("\n")).toContain('"error"');
    expect(webLiveMedia).not.toMatch(/error\.message/);
    expect(nativeLiveMedia).not.toMatch(/error\.message/);
    expect(webLiveMedia).toContain("messageFor");
    expect(nativeLiveMedia).toContain("messageFor");
    expect(sharedLiveMedia).toContain(
      "We couldn’t connect to the live stream. Check your connection and try again.",
    );
  });
});

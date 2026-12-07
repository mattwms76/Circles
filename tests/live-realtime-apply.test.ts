import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import {
  applyLiveRealtimeEvent,
  LIVE_AVATAR_ACTIVE_POLL_MS,
  LIVE_AVATAR_SAFETY_NET_MS,
  LIVE_CHAT_ACTIVE_POLL_MS,
  LIVE_LOBBY_ACTIVE_POLL_MS,
  LIVE_REALTIME_SAFETY_NET_MS,
  LIVE_SCREEN_LIST_ACTIVE_POLL_MS,
  liveRefetchIntervalMs,
  type LiveRealtimeUtils,
} from "../lib/live-realtime-apply";

function fakeUtils() {
  const chat = vi.fn();
  const list = vi.fn();
  const hearts = vi.fn();
  const utils: LiveRealtimeUtils = {
    live: {
      chat: { invalidate: chat },
      hearts: { invalidate: hearts },
      list: { invalidate: list },
    },
  };
  return { utils, chat, hearts, list };
}

const keep = { cancelRefetch: false };

describe("applyLiveRealtimeEvent", () => {
  it("refetches only the heart count, not the chat, for a reaction hint", () => {
    const { utils, chat, hearts, list } = fakeUtils();
    expect(
      applyLiveRealtimeEvent(utils, {
        type: "live",
        streamId: 7,
        kind: "reaction",
      }),
    ).toBe(true);
    expect(hearts).toHaveBeenCalledWith({ streamId: 7 }, undefined, keep);
    expect(chat).not.toHaveBeenCalled();
    expect(list).not.toHaveBeenCalled();
  });

  it("refetches only that stream's chat for chat and removal hints", () => {
    for (const kind of ["chat", "chat_removed"] as const) {
      const { utils, chat, list } = fakeUtils();
      expect(
        applyLiveRealtimeEvent(utils, { type: "live", streamId: 7, kind }),
      ).toBe(true);
      expect(chat).toHaveBeenCalledWith({ streamId: 7 }, undefined, keep);
      expect(list).not.toHaveBeenCalled();
    }
  });

  it("refetches every live.list variant for viewer counts and the live list", () => {
    const viewers = fakeUtils();
    applyLiveRealtimeEvent(viewers.utils, {
      type: "live",
      streamId: 7,
      kind: "viewers",
    });
    expect(viewers.list).toHaveBeenCalledWith(undefined, undefined, keep);
    expect(viewers.chat).not.toHaveBeenCalled();

    const listed = fakeUtils();
    expect(applyLiveRealtimeEvent(listed.utils, { type: "live_list" })).toBe(
      true,
    );
    expect(listed.list).toHaveBeenCalledWith(undefined, undefined, keep);
  });

  it("refreshes both the card and the chat when a stream starts or ends", () => {
    const { utils, chat, list } = fakeUtils();
    applyLiveRealtimeEvent(utils, { type: "live", streamId: 3, kind: "state" });
    expect(list).toHaveBeenCalledTimes(1);
    expect(chat).toHaveBeenCalledWith({ streamId: 3 }, undefined, keep);
  });

  it("leaves non-live events to the inbox/activity handler", () => {
    const { utils, chat, list } = fakeUtils();
    expect(applyLiveRealtimeEvent(utils, { type: "activity" })).toBe(false);
    expect(
      applyLiveRealtimeEvent(utils, {
        type: "message",
        conversationId: 1,
      }),
    ).toBe(false);
    expect(chat).not.toHaveBeenCalled();
    expect(list).not.toHaveBeenCalled();
  });
});

describe("live polling cadence", () => {
  it("keeps the fast fallback poll while realtime is down", () => {
    expect(liveRefetchIntervalMs(false, LIVE_CHAT_ACTIVE_POLL_MS)).toBe(2_000);
    expect(liveRefetchIntervalMs(false, LIVE_SCREEN_LIST_ACTIVE_POLL_MS)).toBe(
      4_000,
    );
    expect(liveRefetchIntervalMs(false, LIVE_LOBBY_ACTIVE_POLL_MS)).toBe(5_000);
    expect(
      liveRefetchIntervalMs(
        false,
        LIVE_AVATAR_ACTIVE_POLL_MS,
        LIVE_AVATAR_SAFETY_NET_MS,
      ),
    ).toBe(10_000);
  });

  it("relaxes to a slow safety net while realtime is connected", () => {
    expect(liveRefetchIntervalMs(true, LIVE_CHAT_ACTIVE_POLL_MS)).toBe(
      LIVE_REALTIME_SAFETY_NET_MS,
    );
    expect(LIVE_REALTIME_SAFETY_NET_MS).toBeGreaterThanOrEqual(15_000);
    expect(LIVE_REALTIME_SAFETY_NET_MS).toBeLessThanOrEqual(30_000);
    expect(
      liveRefetchIntervalMs(
        true,
        LIVE_AVATAR_ACTIVE_POLL_MS,
        LIVE_AVATAR_SAFETY_NET_MS,
      ),
    ).toBe(30_000);
    // Never faster than the fallback cadence.
    expect(liveRefetchIntervalMs(true, 60_000)).toBe(60_000);
  });
});

describe("live realtime wiring", () => {
  const read = (path: string) => readFileSync(path, "utf8");

  it("routes live hints before the inbox/activity handlers", () => {
    const source = read("hooks/circles-provider/use-circles-live.ts");
    const liveIndex = source.indexOf("applyLiveRealtimeEvent(");
    expect(liveIndex).toBeGreaterThan(0);
    expect(liveIndex).toBeLessThan(
      source.indexOf("applyHealthyRealtimeEvent("),
    );
  });

  it("live queries poll by realtime health instead of fixed fast intervals", () => {
    for (const path of [
      "hooks/server/use-live-session-actions.ts",
      "hooks/server/use-live-stream-list.ts",
      "hooks/server/use-live-lobby-data.ts",
    ]) {
      const source = read(path);
      expect(source).toContain("realtimeStreamHealthy");
      expect(source).toContain("liveRefetchIntervalMs(");
      expect(source).not.toMatch(/refetchInterval:\s*\d/);
    }
  });

  it("publishes hints only after the live mutations resolve", () => {
    const router = read("server/live-router.ts");
    for (const [handler, notify] of [
      ["handleLiveEnd", "notifyLiveStreamEnded"],
      ["handleLiveHeartbeat", "noteLiveHeartbeat"],
      ["handleLiveJoin", "notifyLiveViewersChanged"],
      ["handleLiveLeave", "notifyLiveViewersChanged"],
      ["handleLiveSendChat", "notifyLiveChat"],
      ["handleLiveRemoveChat", "notifyLiveChatRemoved"],
      ["handleLiveReact", "notifyLiveReaction"],
    ]) {
      const call = router.indexOf(`await ${handler}(ctx, input)`);
      expect(call, handler).toBeGreaterThan(0);
      expect(router.indexOf(notify, call), notify).toBeGreaterThan(call);
    }
    // Signalling stays on its own transport.
    expect(router).toMatch(
      /signal: liveEnabledProcedure\s*\.input\(liveSignalInput\)\s*\.mutation\(\(\{ ctx, input \}\) => handleLiveSignal\(ctx, input\)\)/,
    );
  });
});

import { describe, expect, it } from "vitest";
import { contrastRatio, UI_ACCESSIBLE_COLORS } from "../lib/ui-accessibility";
import { sourceWithDataHooks } from "./helpers/with-data-hooks";
import { postCardSource } from "./helpers/post-card-source";
import { readLocalizedSource } from "./helpers/localized-source";

const home = sourceWithDataHooks("app/(tabs)/index.tsx");
const liveLobby = sourceWithDataHooks("app/live/index.tsx");
const liveScreen = sourceWithDataHooks("app/live/[id].tsx");
const oauthCallback = readLocalizedSource("app/oauth/callback.tsx", "utf8");
const postCard = postCardSource();
const statusMessage = readLocalizedSource(
  "components/status-message.tsx",
  "utf8",
);

describe("Batch 4 route contrast, status, and media accessibility", () => {
  it("keeps changed normal status and action pairs at normal-text contrast", () => {
    for (const surface of ["#F9F8F5", "#FFFFFF", "#E9EEE5", "#FFF0EB"]) {
      expect(
        contrastRatio(UI_ACCESSIBLE_COLORS.secondary, surface),
      ).toBeGreaterThanOrEqual(4.5);
    }
    expect(
      contrastRatio(
        UI_ACCESSIBLE_COLORS.actionText,
        UI_ACCESSIBLE_COLORS.action,
      ),
    ).toBeGreaterThanOrEqual(4.5);
  });

  it("makes the Home terminal disclosure accessible and clearly announces feed completion", () => {
    expect(home).toContain('d4Copy("feedEnd")');
    expect(home).toContain('title={d4Copy("guestInvitation")}');
    expect(home).toContain('authState === "guest"');
    expect(home).toContain('variant="meta"');
    expect(home).not.toContain("Example community content");
    const terminal = home.slice(home.indexOf("feedControls.showEnd"));
    expect(terminal).toContain('textAlign: "center"');
    expect(terminal).toContain("onPress={() =>");
    expect(terminal).not.toContain("numberOfLines");
    expect(home).not.toContain('color: "#A3A799"');
  });

  it("keeps Live list freshness while exposing truthful card labels and retry state", () => {
    // Fast poll while realtime is down; a slow safety net while live hints are pushed.
    expect(liveLobby).toMatch(
      /trpc\.live\.list\.useQuery\(\s*\{ viewerScope: user\?\.id \?\? null \},\s*\{\s*staleTime: 0,\s*refetchOnMount: "always",\s*retry: false,\s*refetchInterval: liveRefetchIntervalMs\(\s*realtimeStreamHealthy,\s*LIVE_LOBBY_ACTIVE_POLL_MS,\s*\),\s*\},?\s*\)/,
    );
    expect(liveLobby).toContain(
      "const liveRetrying = lives.isFetching && !lives.isLoading;",
    );
    // The recovery panel is shared with the single-stream route, so the lobby
    // passes its truthful retry state into it rather than rendering it inline.
    expect(liveLobby).toContain("retrying={liveRetrying}");
    expect(liveLobby).toContain('accessibilityRole="button"');
    expect(liveLobby).toContain("accessibilityLabel={actionLabel}");
    expect(liveLobby).toContain("Continue camera setup");
    expect(liveLobby).toContain("Open live conversation:");
    expect(liveLobby).toContain(
      "backgroundColor: preparing ? C.secondary : C.action",
    );
    expect(liveLobby).toContain("color: C.actionText");
    expect(liveLobby).toContain("loading={platformStatus.isFetching}");
  });

  it("keeps Live session retries, bottom clearance, modal containment, and generation authority scoped", () => {
    expect(liveScreen).toContain("useSafeAreaInsets");
    expect(liveScreen).toContain(
      "const contentBottomInset = Math.max(32, insets.bottom + 16);",
    );
    expect(liveScreen).toContain("paddingBottom: contentBottomInset");
    expect(liveScreen).toContain("const endModalMaxHeight = Math.max(");
    expect(liveScreen).toContain("maxHeight: endModalMaxHeight");
    expect(liveScreen).toContain(
      'contentContainerStyle={{ flexGrow: 1, justifyContent: "center" }}',
    );
    expect(liveScreen).toMatch(
      /trpc\.live\.list\.useQuery\(\s*\{ viewerScope: user\?\.id \?\? null \},\s*\{\s*staleTime: 0,\s*refetchOnMount: "always",\s*retry: false,\s*refetchInterval: liveRefetchIntervalMs\(\s*realtimeStreamHealthy,\s*LIVE_SCREEN_LIST_ACTIVE_POLL_MS,\s*\),\s*\},?\s*\)/,
    );
    expect(liveScreen).toContain("retrying={livesRetrying}");
    expect(liveScreen).toContain("retrying={chatRetrying}");
    expect(liveScreen).toContain(
      'const liveScope = `${user?.id ?? "guest"}:${streamId}`;',
    );
    expect(liveScreen).toContain(
      "if (!isCurrentLiveScope(operationScope)) return;",
    );
    expect(liveScreen).toContain("const generation = hostGeneration;");
    expect(liveScreen).toContain(
      "{ streamId, generation, viewerScope: actorId },",
    );
    expect(liveScreen).toContain("onPress={endLiveSession}");
    expect(liveScreen).toContain("const sendLiveReaction = useCallback");
    expect(liveScreen).toContain("onPress={sendLiveReaction}");
    expect(liveScreen).toContain(
      "!participantReady || isLiveChatSubmitting || !text.trim()",
    );
    expect(liveScreen).toContain(
      "editable={participantReady && !isLiveChatSubmitting}",
    );
    expect(liveScreen).not.toContain("onReady={");
  });

  it("keeps OAuth recovery scrollable with safe-area ownership while leaving exchange authority intact", () => {
    expect(oauthCallback).toContain(
      'edges={["top", "bottom", "left", "right"]}',
    );
    expect(oauthCallback).toContain("<ScrollView");
    expect(oauthCallback).toContain("flexGrow: 1");
    expect(oauthCallback).toContain("<StatusMessage");
    expect(statusMessage).toContain(
      'tone === "error" ? C.action : C.secondary',
    );
    expect(oauthCallback).toContain("color: C.action");
    expect(oauthCallback).toMatch(
      /await OAuth\.exchangeNativeOAuthHandoff\(\s*handoff,\s*flow\.flowToken/,
    );
    expect(oauthCallback).toContain("await completeNativeLoginWithResult()");
    expect(oauthCallback).toContain(
      "OAuth.isNativeOAuthPendingFlowCurrent(flow)",
    );
    expect(oauthCallback).toContain(
      "OAuth.clearNativeOAuthPendingFlowIfCurrent(flow)",
    );
    expect(oauthCallback).not.toMatch(
      /^\s*await (?:OAuth\.)?clearNativeOAuthFlowToken\(/m,
    );
  });

  it("uses only truthful generic post-media descriptions and keeps controls scoped and operable", () => {
    expect(postCard).toMatch(
      /const mediaAccessibilityLabel =\s*post\.mediaType === "video"\s*\? `Video shared by \$\{post\.author\.name\}`\s*: `Photo shared by \$\{post\.author\.name\}`;/,
    );
    expect(postCard).toContain('accessibilityRole="image"');
    expect(postCard).toContain("accessibilityLabel={mediaAccessibilityLabel}");
    expect(postCard).toContain("controlAccessibilityProps({");
    expect(postCard).toContain("selected: liked,");
    expect(postCard).toContain("selected: commentsOpen,");
    expect(postCard).toContain("const actionBusy = !actionsAvailable;");
    expect(postCard).toContain("disabled: actionBusy,");
    expect(postCard).toContain("minWidth: 44");
    expect(postCard).toContain("(actionBusy || !commentWriteAuthority)) ||");
    expect(postCard).toContain("loading={actionBusy || report.isPending}");
    expect(postCard).toContain("loading={actionBusy || remove.isPending}");
    expect(postCard).toContain(
      "isCurrentSource(operationScope, operationPost)",
    );
  });
});

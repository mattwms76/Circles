import { describe, expect, it } from "vitest";
import { conversationAccessibility } from "../lib/batch2-message-accessibility";
import { inkOnBackground } from "../lib/ui-accessibility";
import { CIRCLES_PALETTES } from "../lib/circles-palette";
import { readLocalizedSource } from "./helpers/localized-source";
import { circleScreenSource } from "./helpers/circle-source";
import { chatScreenSource } from "./helpers/chat-source";

const read = (rel: string) => readLocalizedSource(rel, "utf8");
const palette = CIRCLES_PALETTES.light;

describe("design audit 2026-12-08 phase 1 repairs", () => {
  it("D26-01 picks ink from cover fill luminance", () => {
    expect(inkOnBackground(palette.soft)).toBe(palette.ink);
    expect(inkOnBackground("#3E6B4F")).toBe(palette.onInk);
    expect(read("components/circle-card.tsx")).toContain("inkOnBackground");
  });

  it("D26-02 gates empty circle covers like CircleCard", () => {
    const cover = read("components/circle-screen/circle-cover.tsx");
    expect(cover).toContain("group.image ?");
    expect(cover).toContain("unavailableLabel");
  });

  it("D26-03 stacks joined circle CTAs when narrow", () => {
    const header = read("components/circle-screen/circle-header.tsx");
    expect(header).toContain("narrowActions");
    expect(header).toContain('flexBasis: narrowActions ? "100%"');
    expect(circleScreenSource()).toContain("narrowActions={narrowActions}");
  });

  it("D26-04/18/19 pin live composer with border and maxLength", () => {
    const live = read("app/live/[id].tsx");
    expect(live).toContain("maxLength={500}");
    expect(live).toContain("borderColor: C.controlBorder");
    expect(live.indexOf("</ScrollView>")).toBeLessThan(
      live.indexOf("maxLength={500}"),
    );
  });

  it("D26-05 scrolls chat search hits", () => {
    expect(read("components/chat-screen/chat-search.tsx")).toContain(
      "FlatList",
    );
  });

  it("D26-06/27 clamp reply preview and in-bubble quotes", () => {
    expect(read("components/chat-screen/chat-composer-area.tsx")).toContain(
      "numberOfLines={2}",
    );
    expect(read("components/chat-screen/chat-thread.tsx")).toContain(
      "numberOfLines={3}",
    );
  });

  it("D26-07 localizes unread accessibility values", () => {
    expect(conversationAccessibility("Maya", 1).value).toBe("1 unread message");
    expect(conversationAccessibility("Maya", 3).value).toBe(
      "3 unread messages",
    );
    expect(read("lib/batch2-message-accessibility.ts")).toContain(
      "${unreadCount} unread messages",
    );
  });

  it("D26-08/09/10 drop double safe-area ownership under AppShell", () => {
    expect(read("components/signed-out-welcome.tsx")).toContain(
      "useSafeAreaInsets",
    );
    expect(read("components/email-recovery-form.tsx")).toContain(
      "paddingTop: 20",
    );
    expect(read("components/email-recovery-form.tsx")).not.toContain(
      "insets.top",
    );
    expect(read("components/email-auth-form.tsx")).not.toContain(
      "insets.top + 12",
    );
  });

  it("D26-11 separates password and logout request state", () => {
    const security = read("app/account/security.tsx");
    expect(security).toContain("passwordRequest");
    expect(security).toContain("logoutRequest");
    expect(security).toContain("request={passwordRequest}");
  });

  it("D26-12 wires graduation load-error retry", () => {
    const graduation = read("app/account/graduation.tsx");
    expect(graduation).toContain("status.refetch()");
    expect(graduation).toContain('action="Try again"');
  });

  it("D26-13 reduces tab-route content bottom inset", () => {
    expect(read("lib/auth-layout.ts")).toContain(
      "appShellContentBottomPadding",
    );
    expect(read("components/app-shell.tsx")).toContain(
      "appShellContentBottomPadding",
    );
  });

  it("D26-14 pins the comments composer below the sheet scroller", () => {
    const comments = read("components/post-card/post-card-comments-modal.tsx");
    expect(comments.indexOf("</ScrollView>")).toBeLessThan(
      comments.indexOf('accessibilityLabel="Comment text"'),
    );
  });

  it("D26-33 aligns stories chrome with the stage ink token", () => {
    expect(read("app/stories/[authorId].tsx")).toContain(
      "backgroundColor: C.ink",
    );
    expect(read("app/stories/[authorId].tsx")).not.toContain("#171A18");
  });

  it("D26-15/20/21 keep discover headers and create media frames reflowable", () => {
    expect(read("app/(tabs)/discover.tsx")).toContain("minWidth: 0");
    expect(read("components/create/create-media-section.tsx")).toContain(
      "aspectRatio: 1.38",
    );
    expect(read("components/recorded-video-preview.tsx")).toContain(
      "aspectRatio: 1.38",
    );
  });

  it("D26-23/25/28/32 recover schedule, connections, appeals, and push errors", () => {
    expect(read("components/live/scheduled-streams-panel.tsx")).toContain(
      "<Loading",
    );
    expect(read("app/connections/[id].tsx")).toContain("loading={");
    expect(read("app/updates/[id].tsx")).toContain('tone="error"');
    expect(read("components/push-permission-card.tsx")).toContain(
      "StatusMessage",
    );
  });

  it("keeps chat composer pinned outside the thread", () => {
    const chat = chatScreenSource();
    expect(chat).toContain("<ChatComposerArea");
  });

  it("D26-16 wraps post captions inside a clipped card", () => {
    expect(read("components/post-card/post-card-action-bar.tsx")).toContain(
      "identityTextStyle",
    );
    expect(read("hooks/post-card/shared.ts")).toContain(
      'overflowWrap: "anywhere"',
    );
  });

  it("D26-17 shows a colour and initial when a circle cover fails", () => {
    for (const path of [
      "components/circle-card.tsx",
      "components/circle-screen/circle-cover.tsx",
    ]) {
      const source = read(path);
      expect(source, path).toContain("unavailableLabel");
      expect(source, path).toContain("fallback={");
    }
  });

  it("D26-22 sizes the profile cover with an aspect ratio", () => {
    const profile = read("components/profile-screen.tsx");
    expect(profile).toContain("aspectRatio: 2.4");
    expect(profile).not.toContain("height: 150");
  });

  it("D26-24 lets message times shrink past a 44-point column", () => {
    const messages = read("app/(tabs)/messages.tsx");
    expect(messages).toContain("minWidth: 44");
    expect(messages).toContain("maxWidth: 72");
    expect(messages).toContain('ellipsizeMode="tail"');
  });

  it("D26-26 wraps live chat and uses the action colour for mute", () => {
    const row = read("components/live/live-chat-message-row.tsx");
    expect(row).toContain('overflowWrap: "anywhere"');
    expect(row).toContain("color: C.action");
    expect(row).not.toContain("color: C.coral");
    expect(read("components/live/scheduled-streams-panel.tsx")).toContain(
      'tone="error"',
    );
  });

  it("D26-29 keeps the moderation note at the 16px form size", () => {
    const styles = read("components/moderation-workspace-styles.ts");
    const note = styles.slice(styles.indexOf("noteInput:"));
    expect(note.slice(0, note.indexOf("},"))).toContain("fontSize: 16");
  });

  it("D26-30 paints the login overlay with the shared scrim", () => {
    expect(
      read("components/circles-provider/circles-login-modal.tsx"),
    ).toContain("backgroundColor: SCRIM");
    expect(read("lib/circles-theme.ts")).toContain("export const SCRIM");
  });

  it("D26-31 gives confirmed and graduation a way back", () => {
    expect(read("app/account/confirmed.tsx")).toContain("Back to profile");
    expect(read("app/account/graduation.tsx")).toContain("Back to profile");
    expect(read("lib/app-navigation-state.ts")).toContain('"/account"');
  });

  it("D26-34 clamps story authors and scrolls event fields into view", () => {
    expect(read("components/stories-viewer-styles.ts")).toContain(
      "minWidth: 0",
    );
    expect(read("components/stories-viewer-playback.tsx")).toContain(
      "numberOfLines={1}",
    );
    expect(read("components/circle-screen/circle-events-tab.tsx")).toContain(
      "scrollFocusedFieldIntoView",
    );
  });
});

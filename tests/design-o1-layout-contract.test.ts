import { describe, expect, it } from "vitest";
import {
  appShellLayout,
  APP_SHELL_MAX_WIDTH,
  APP_SHELL_RAIL_WIDTH,
} from "../lib/app-shell-layout";
import { resolveAppNavigationSection } from "../lib/app-navigation-state";
import { TYPE, SPACE } from "../lib/ui-scales";
import { postCardSource } from "./helpers/post-card-source";
import { sourceWithDataHooks } from "./helpers/with-data-hooks";
import { readLocalizedSource } from "./helpers/localized-source";

const source = (path: string) =>
  readLocalizedSource(new URL(`../${path}`, import.meta.url), "utf8");
const shell = sourceWithDataHooks("components/app-shell.tsx");
const post = postCardSource();

describe("o1 shared layout source contracts (not native rendering)", () => {
  it.each([
    "/account/security",
    "/account/security/",
    "/account/security?tab=email",
    "account/security#password",
  ])("keeps Profile context for %s", (path) => {
    expect(resolveAppNavigationSection(path)).toBe("profile");
  });
  it.each(["/account/reset", "/account/confirmed", "/account/security-notes"])(
    "does not expand account mapping to %s",
    (path) => {
      expect(resolveAppNavigationSection(path)).toBeNull();
    },
  );
  it("centralizes the frame and rail widths without a height-based navigation switch", () => {
    expect(APP_SHELL_MAX_WIDTH).toBe(1270);
    expect(APP_SHELL_RAIL_WIDTH).toBe(226);
    expect(appShellLayout(1024, { top: 24, left: 0, right: 0 }).wide).toBe(
      true,
    );
    expect(shell).toMatch(/<ScrollView\s+testID="app-shell-wide-rail"/);
    expect(shell).toMatch(/contentContainerStyle=\{\{\s+flexGrow: 1/);
    expect(shell).toContain("showsVerticalScrollIndicator");
    expect(shell).toContain("minHeight: 0");
  });
  it("uses compact branding, narrower gaps and a single-row narrow header that truncates", () => {
    expect(shell).toContain("layout.availableWidth <= 360");
    expect(shell).toContain("<Wordmark compact={compactBrand} />");
    // Wide headers may still wrap; narrow ones are one nav-bar row with a truncating title.
    expect(shell).toContain('flexWrap: wide ? "wrap" : "nowrap"');
    expect(shell).toMatch(
      /testID="app-shell-header-title"[\s\S]*?numberOfLines=\{1\}/,
    );
    expect(shell).not.toContain("allowFontScaling={false}");
  });
  it("keeps author identities bounded and fully named, with top-aligned controls", () => {
    expect(post).toContain('overflowWrap: "anywhere"');
    expect(post).toContain('testID="post-card-author-name"');
    expect(post).toContain(
      "accessibilityLabel={`Open ${post.author.name}'s profile`}",
    );
    expect(post).toContain('alignItems: "flex-start"');
    expect(post).toContain(
      'style={{ alignSelf: "flex-start", flexShrink: 0 }}',
    );
    expect(post).toContain("minWidth: 0");
  });
  it("preserves the embedded opt-in and unchanged 20-point feed gap", () => {
    expect(post).toContain("embedded = false");
    expect(post).toContain("marginBottom: embedded ? 0 : SPACE[20]");
    expect(SPACE[20]).toBe(20);
  });
  it("gives comment time its own subordinate metadata role", () => {
    expect(post).toMatch(/testID="comment-timestamp"\s+variant="meta"/);
    expect(post).toMatch(/fontWeight: "400",\s+flexShrink: 0/);
    expect(TYPE.meta).toMatchObject({
      fontSize: 12,
      lineHeight: 18,
      fontWeight: "400",
    });
    expect(post).not.toContain("· {ago(comment.createdAt)}");
  });
  it("keeps the flexible comment field shrinkable with the original borderless fill", () => {
    const input = post.slice(post.indexOf('accessibilityLabel="Comment text"'));
    expect(input).toContain("minWidth: 0");
    expect(input).toContain("backgroundColor: C.bg");
    expect(input).toContain("borderWidth: 1");
    expect(input).toContain("borderColor: C.controlBorder");
    expect(input).toContain("...TYPE.body");
  });
  it("moves sidebar actions below the full-width identity rather than shrinking targets", () => {
    expect(shell).toContain('testID="sidebar-circle-row"');
    expect(shell).toContain('width: "100%"');
    expect(shell).toContain('alignSelf: "flex-end"');
    expect(shell).toContain('variant="bodyStrong"');
  });
  it("keeps the original colour scheme in every owned visual file", () => {
    for (const path of [
      "components/activity-badge.tsx",
      "components/platform-maintenance-notice.tsx",
      "app/(tabs)/_layout.tsx",
    ]) {
      expect(source(path), path).not.toMatch(/#[0-9a-f]{3,8}\b/i);
    }
    expect(shell).toContain('<Logo size={17} color="#A8ADA1" />');
    // The © line uses the secondary text token (6.97:1) rather than the old 2.31:1 literal.
    expect(shell).not.toContain("#A3A79C");
    expect(shell).toContain(
      '<T variant="meta" style={{ color: C.secondary }}>',
    );
    expect(shell).toContain("backgroundColor: C.sage");
    expect(shell).toContain('borderColor: "#DCDDDA"');
    expect(shell).toContain("backgroundColor: C.paper");
    expect(shell).toContain('borderColor: "#BAC6B3"');
    expect(sourceWithDataHooks("components/activity-badge.tsx")).toContain(
      "color: C.actionText",
    );
    const media = source("components/media-image.tsx");
    expect(media).toContain('backgroundColor: "#E8E9E2"');
    expect(media).toContain('backgroundColor: "#D4D8CE"');
    expect(media).toContain('borderColor: "#4D5948"');
    for (const path of [
      "components/post-card/post-card-menu-modal.tsx",
      "components/circles-provider/secure-sign-out-recovery-modal.tsx",
    ]) {
      expect(source(path), path).toContain('backgroundColor: "#19201B88"');
      expect(source(path), path).not.toMatch(/rgba\(0,0,0/);
    }
    expect(
      source("components/circles-provider/circles-login-modal.tsx"),
    ).toContain("backgroundColor: SCRIM");
    expect(source("lib/circles-theme.ts")).toContain('"#19201B88"');
  });
});

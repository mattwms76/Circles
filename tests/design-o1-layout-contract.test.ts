import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  appShellLayout,
  APP_SHELL_MAX_WIDTH,
  APP_SHELL_RAIL_WIDTH,
} from "../lib/app-shell-layout";
import { resolveAppNavigationSection } from "../lib/app-navigation-state";
import { TYPE, SPACE } from "../lib/ui-scales";

const source = (path: string) =>
  readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const shell = source("components/app-shell.tsx");
const post = source("components/post-card.tsx");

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
  it("uses compact branding, narrower gaps and an enlarged-text wrapping fallback", () => {
    expect(shell).toContain("layout.availableWidth <= 360");
    expect(shell).toContain("<Wordmark compact={compactBrand} />");
    expect(shell).toContain('flexWrap: "wrap"');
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
  it("uses a semantic control boundary for the flexible comment field", () => {
    const input = post.slice(post.indexOf('accessibilityLabel="Comment text"'));
    expect(input).toContain("minWidth: 0");
    expect(input).toContain("borderColor: C.controlBorder");
    expect(input).toContain("...TYPE.body");
  });
  it("moves sidebar actions below the full-width identity rather than shrinking targets", () => {
    expect(shell).toContain('testID="sidebar-circle-row"');
    expect(shell).toContain('width: "100%"');
    expect(shell).toContain('alignSelf: "flex-end"');
    expect(shell).toContain('variant="bodyStrong"');
  });
  it("removes legacy palette literals from every owned visual file", () => {
    for (const path of [
      "components/app-shell.tsx",
      "components/post-card.tsx",
      "components/media-image.tsx",
      "components/activity-badge.tsx",
      "components/platform-maintenance-notice.tsx",
      "app/(tabs)/_layout.tsx",
      "hooks/circles-context.tsx",
    ]) {
      expect(source(path), path).not.toMatch(/#[0-9a-f]{3,8}\b/i);
    }
    expect(shell).toContain(
      '<T variant="meta" style={{ color: C.secondary }}>',
    );
    expect(source("components/activity-badge.tsx")).toContain(
      "color: C.actionText",
    );
    expect(source("components/media-image.tsx")).toContain(
      "borderColor: C.controlBorder",
    );
  });
});

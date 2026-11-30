import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { circleScreenSource } from "./helpers/circle-source";
import { sourceWithDataHooks } from "./helpers/with-data-hooks";

const circle = circleScreenSource();
const home = sourceWithDataHooks("components/circle-home-panel.tsx");
const profile = sourceWithDataHooks("components/profile-screen.tsx");
const profileEditor = readFileSync("components/profile-edit-modal.tsx", "utf8");

describe("o3 Circle/profile responsive source contracts", () => {
  it("stacks form labels and counts at 360 and enlarged text without shrinking copy", () => {
    expect(home).toContain("width <= 360 || fontScale >= 1.2");
    expect(home).toContain(
      'flexDirection: stackFieldCounts ? "column" : "row"',
    );
    expect(home).toContain('testID="circle-rules-label-count"');
    expect(home).toContain('textAlign: stackFieldCounts ? "left" : "right"');
    expect(home).toContain("{ruleMetrics.ruleCount}/{CIRCLE_HOME_RULES_MAX}");
    expect(home).toContain("borderColor: C.controlBorder");
  });

  it("delegates all pinned/editor PostCard spacing to the parent and keeps ordinary feeds unchanged", () => {
    const cards = home.match(/<PostCard[^>]+\/>/g) ?? [];
    expect(cards).toHaveLength(3);
    expect(cards.every((card) => card.includes("embedded"))).toBe(true);
    expect(circle).toContain("<PostCard key={post.id} post={post} />");
    expect(profile).toContain("<PostCard key={post.id} post={post} />");
  });

  it("uses a 2:1 phone cover and explicit reversible description disclosure", () => {
    expect(circle).toContain("const coverAspectRatio = phone ? 2 : 3");
    expect(circle).toContain('variant={phone ? "title" : "display"}');
    expect(circle).toContain("Read about this circle");
    expect(circle).toContain("Show less about this circle");
    expect(circle).toContain(
      "accessibilityState={{ expanded: descriptionExpanded }}",
    );
    expect(circle).toContain("setDescriptionExpanded((expanded) => !expanded)");
    expect(circle).toContain("!descriptionExpanded");
    expect(circle).toContain("group.description");
  });

  it("wraps every section destination without a hidden horizontal navigation strip", () => {
    expect(circle).toContain('testID="circle-sections"');
    expect(circle).toContain('flexWrap: "wrap"');
    expect(circle).not.toContain('accessibilityHint="Swipe sideways');
    expect(circle).not.toContain("<ScrollView");
    for (const label of ["Home", "Feed", "Members", "About", "Manage"])
      expect(circle).toContain(`"${label}"`);
  });

  it("anchors the avatar independently and puts identity before scoped management tools", () => {
    const hero = profile.indexOf('testID="profile-hero"');
    const identity = profile.indexOf('testID="profile-identity"');
    const actions = profile.indexOf("<OwnProfileActions", hero);
    expect(hero).toBeLessThan(identity);
    expect(identity).toBeLessThan(actions);
    expect(profile.slice(hero, identity)).toContain("marginTop: -37");
    expect(profile.slice(hero, identity)).not.toContain("<OwnProfileActions");
    expect(profile).toContain('testID="profile-account-settings"');
    expect(profile).toContain('width: compactOwnProfileActions ? "100%" : 200');
    expect(profile).toContain("editorOwnership.isCurrent(submittedEditor)");
  });

  it("keeps the profile editor content-sized, scrollable and keyboard-aware", () => {
    expect(profile).toContain(
      'import { ProfileEditModal } from "./profile-edit-modal"',
    );
    expect(profile).toContain("<ProfileEditModal");
    const start = profileEditor.indexOf('testID="profile-editor-scroll"');
    const editor = profileEditor.slice(
      start,
      profileEditor.indexOf("<Input", start),
    );
    expect(editor).toContain('maxHeight: "100%"');
    expect(editor).toContain("flexGrow: 0");
    expect(editor).toContain("flexShrink: 1");
    expect(editor).toContain("minHeight: 0");
    expect(editor).toContain('keyboardShouldPersistTaps="handled"');
    expect(profileEditor).toContain("<KeyboardAvoidingView");
  });

  it("keeps the original cover chip and modal scrim colours", () => {
    expect(home).not.toMatch(/#[0-9a-fA-F]{3,8}/);
    expect(circle.match(/#[0-9a-fA-F]{3,8}\b/g)).toEqual(["#FFFFFFE8"]);
    expect((profile + profileEditor).match(/#[0-9a-fA-F]{3,8}\b/g)).toEqual([
      "#19201B88",
    ]);
    expect(profile + profileEditor).not.toMatch(/rgba\(/);
    expect(home).not.toContain("borderColor: C.border");
  });
});

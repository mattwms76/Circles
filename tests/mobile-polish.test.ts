import path from "node:path";
import { describe, expect, it } from "vitest";
import { needsShellBackControl } from "../lib/app-navigation-state";
import { readLocalizedSource } from "./helpers/localized-source";

/**
 * Three mobile rough edges found in the phone preview: a navigation control stranded inside a
 * scrolling filter rail, a bare grey rectangle standing in for a missing circle cover, and
 * Messages having no exit. Each is pinned here so it cannot regress.
 */
const root = path.resolve(import.meta.dirname, "..");
const read = (rel: string) => readLocalizedSource(path.join(root, rel), "utf8");

describe("every feed control stays visible", () => {
  const home = read("app/(tabs)/index.tsx");

  it("wraps the four controls instead of hiding them in a scroll rail", () => {
    const groupStart = home.indexOf('accessibilityLabel="Feed filters"');
    expect(groupStart).toBeGreaterThan(-1);
    const group = home.slice(groupStart, groupStart + 2200);
    // All four controls live in the group, including the Live navigation action.
    expect(group).toContain('title="For you"');
    expect(group).toContain('title="Following"');
    expect(group).toContain('title="Your circles"');
    expect(group).toContain('router.push("/live")');
    // And the group wraps rather than scrolling, so nothing is cut off at 390px.
    expect(home).toContain('flexWrap: "wrap"');
  });

  it("no longer needs a horizontal scroll for a fixed set of four", () => {
    expect(home).not.toContain('accessibilityHint="Swipe sideways');
  });
});

describe("a circle without a cover gets a deliberate placeholder", () => {
  const card = read("components/circle-card.tsx");

  it("does not render an Image with an empty uri", () => {
    // The old code always mounted Image, so an empty circle.image painted a grey block.
    expect(card).toContain("circle.image && !coverFailed ? (");
  });

  it("shows the circle's own colour and initial instead", () => {
    expect(card).toContain("circle.color || C.soft");
    expect(card).toContain("<CircleInitialCover");
    const placeholder = read("components/circle-initial-cover.tsx");
    expect(placeholder).toContain("backgroundColor: fill");
    expect(placeholder).toContain(".toUpperCase()");
    expect(placeholder).toContain(
      "fillNeedsDarkInk(fill) ? C.ink : C.onInk",
    );
  });

  it("gates the circle detail cover the same way", () => {
    const cover = read("components/circle-screen/circle-cover.tsx");
    expect(cover).toContain("group.image && !coverFailed ? (");
    expect(cover).toContain("<CircleInitialCover");
    expect(cover).toContain("onError={() => setCoverFailed(Boolean(1))}");
  });
});

describe("Messages always has a way out on a narrow layout", () => {
  it("needs a back control, because the tab bar is hidden there by design", () => {
    expect(needsShellBackControl("/messages")).toBe(true);
  });

  it("renders the control from the shell header", () => {
    const shell = read("components/app-shell.tsx");
    expect(shell).toContain("showShellBack &&");
    expect(shell).toContain('label="Go back"');
  });
});

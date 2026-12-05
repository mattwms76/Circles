import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { keepHyphenatedWordsTogether } from "../lib/text-wrapping";
import { TYPE } from "../lib/ui-scales";
import { sourceWithDataHooks } from "./helpers/with-data-hooks";
import { readLocalizedSource } from "./helpers/localized-source";

const root = join(__dirname, "..");
const read = (path: string) => readLocalizedSource(join(root, path), "utf8");

describe("design verification follow-up fixes", () => {
  it("pins the raw HTML TURN relay note to a pixel line height", () => {
    const source = read("components/live-media.web.tsx");
    const noteEnd = source.indexOf(
      "Some networks need a TURN relay for reliable video.",
    );
    expect(noteEnd).toBeGreaterThan(0);
    const noteStyle = source.slice(
      source.lastIndexOf("<div", noteEnd),
      noteEnd,
    );
    const spread = noteStyle.indexOf("...TYPE.meta");
    const override = noteStyle.indexOf(
      "lineHeight: `${TYPE.meta.lineHeight}px`",
    );
    expect(spread).toBeGreaterThan(0);
    // The pixel override must follow the spread so it wins.
    expect(override).toBeGreaterThan(spread);
    expect(TYPE.meta.lineHeight).toBe(18);
  });

  it("never spreads a numeric type token onto a raw HTML element without a pixel line height", () => {
    const source = read("components/live-media.web.tsx");
    const rawElementStyles = [
      ...source.matchAll(/<(div|span|p|label)\s+style=\{\{([\s\S]*?)\}\}/g),
    ].map((match) => match[2]);
    for (const style of rawElementStyles) {
      if (!/\.\.\.TYPE\./.test(style)) continue;
      expect(style).toMatch(/lineHeight:\s*`\$\{TYPE\.[a-z]+\.lineHeight\}px`/);
    }
  });

  it("keeps hyphenated heading words together", () => {
    const joined = keepHyphenatedWordsTogether("Add email sign-in");
    expect(joined).toBe("Add email sign\u2060-\u2060in");
    // Visible text is unchanged once the invisible joiners are removed.
    expect(joined.replace(/\u2060/g, "")).toBe("Add email sign-in");
    expect(keepHyphenatedWordsTogether("Reset your password")).toBe(
      "Reset your password",
    );
    // Free-standing dashes are not treated as hyphenated words.
    expect(keepHyphenatedWordsTogether("a - b")).toBe("a - b");
  });

  it("applies the hyphen helper to the email dialog heading", () => {
    const source = read("components/email-auth-form.tsx");
    expect(source).toContain(
      "{keepHyphenatedWordsTogether(dialogTitle(mode, formMode))}",
    );
  });

  it("keeps terminal completion separate from the actionable signed-out invitation", () => {
    const source = sourceWithDataHooks("app/(tabs)/index.tsx");
    expect(source).toContain('d4Copy("feedEnd")');
    expect(source).toContain('authState === "guest"');
    expect(source).toContain('title={d4Copy("guestInvitation")}');
    expect(source).toContain(
      'requireAuth(() => router.push("/create?mode=post"))',
    );
  });
});

import { globSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * A pressable with no accessibility affordance is unreachable to a screen reader and, on a
 * pointer, an unexplained target. The audit's file-level count suggested a large gap; a proper
 * per-element check found none, so this pins the result rather than re-litigating it.
 *
 * Two affordances are accepted: an explicit role/label, or `accessible={false}` for a decorative
 * duplicate whose real control is labelled elsewhere.
 */
const root = path.resolve(import.meta.dirname, "..");

function sourceFiles(): string[] {
  const found: string[] = [];
  for (const dir of ["app", "components"]) {
    for (const file of globSync(`${dir}/**/*.tsx`, { cwd: root })) {
      found.push(file);
    }
  }
  return found;
}

describe("every interactive element is announced", () => {
  it("gives every raw Pressable a role, a label, or an explicit decorative opt-out", () => {
    const offenders: string[] = [];
    for (const file of sourceFiles()) {
      const source = readFileSync(path.join(root, file), "utf8");
      const matches = [...source.matchAll(/<Pressable\b/g)];
      for (const match of matches) {
        const window = source.slice(match.index, match.index + 600);
        const announced =
          window.includes("accessibilityRole") ||
          window.includes("accessibilityLabel") ||
          window.includes("accessible={false}");
        if (!announced) {
          const line = source.slice(0, match.index).split("\n").length;
          offenders.push(`${file}:${line}`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });

  it("keeps the shared primitives announcing themselves automatically", () => {
    const ui = readFileSync(
      path.join(root, "components/circles-ui.tsx"),
      "utf8",
    );
    // Button derives a label from its title; IconButton requires an explicit label
    // so callers cannot ship a bare icon glyph name as the accessible name.
    expect(ui).toContain("accessibilityLabel={accessibilityLabel ?? title}");
    expect(ui).toContain("accessibilityLabel={label}");
  });
});

import { globSync, readFileSync } from "node:fs";
import path from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";

/**
 * Element-level screen-reader guard for app/ and components/. Unlike the
 * text-window check in accessibility-coverage.test.ts this parses each file and
 * inspects the actual JSX attributes and descendants, so an icon-only control
 * cannot pass merely because a neighbouring element carries a label.
 *
 * This is source-level proof only; it does not replace VoiceOver/TalkBack checks.
 */
const root = path.resolve(import.meta.dirname, "..");

const PRESSABLES = new Set([
  "Pressable",
  "TouchableOpacity",
  "TouchableHighlight",
  "TouchableWithoutFeedback",
]);
// Text-bearing components whose content becomes the accessible name when a
// pressable has no explicit label.
const TEXT_TAGS = /^(T|Text|Heading|Body|Label|Caption|Kicker|\w+Text)$/;

type Element = ts.JsxElement | ts.JsxSelfClosingElement;
type Parsed = { file: string; sf: ts.SourceFile };

function parsedSources(): Parsed[] {
  return ["app", "components"]
    .flatMap((dir) => globSync(`${dir}/**/*.tsx`, { cwd: root }))
    .sort()
    .map((file) => ({
      file,
      sf: ts.createSourceFile(
        file,
        readFileSync(path.join(root, file), "utf8"),
        ts.ScriptTarget.Latest,
        true,
        ts.ScriptKind.TSX,
      ),
    }));
}

function opening(node: Element) {
  return ts.isJsxElement(node) ? node.openingElement : node;
}

function tagName(node: Element, sf: ts.SourceFile) {
  return opening(node).tagName.getText(sf);
}

function attribute(node: Element, sf: ts.SourceFile, name: string) {
  return opening(node).attributes.properties.find(
    (prop): prop is ts.JsxAttribute =>
      ts.isJsxAttribute(prop) && prop.name.getText(sf) === name,
  );
}

function isFalseAttribute(
  attr: ts.JsxAttribute | undefined,
  sf: ts.SourceFile,
) {
  return attr?.initializer?.getText(sf) === "{false}";
}

function isEmptyAttribute(
  attr: ts.JsxAttribute | undefined,
  sf: ts.SourceFile,
) {
  const value = attr?.initializer?.getText(sf);
  return value === '""' || value === '{""}' || value === "{undefined}";
}

function hasSpread(node: Element) {
  return opening(node).attributes.properties.some(ts.isJsxSpreadAttribute);
}

function hasTextDescendant(node: Element, sf: ts.SourceFile) {
  if (!ts.isJsxElement(node)) return false;
  let found = false;
  const walk = (child: ts.Node) => {
    if (found) return;
    if (ts.isJsxText(child) && child.getText(sf).trim()) found = true;
    else if (
      (ts.isJsxElement(child) || ts.isJsxSelfClosingElement(child)) &&
      TEXT_TAGS.test(tagName(child, sf))
    )
      found = true;
    else ts.forEachChild(child, walk);
  };
  node.children.forEach(walk);
  return found;
}

function elements({ sf }: Parsed, predicate: (name: string) => boolean) {
  const found: Element[] = [];
  const visit = (node: ts.Node) => {
    if (
      (ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node)) &&
      predicate(tagName(node, sf))
    )
      found.push(node);
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return found;
}

function where({ file, sf }: Parsed, node: Element) {
  return `${file}:${sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1}`;
}

const sources = parsedSources();

describe("screen-reader guard for interactive and media elements", () => {
  it("parses the expected surface", () => {
    const pressables = sources.flatMap((source) =>
      elements(source, (name) => PRESSABLES.has(name)),
    );
    // Guard against a glob/parser regression silently passing every rule.
    expect(pressables.length).toBeGreaterThan(40);
  });

  it("gives every raw pressable a role or label unless it is an explicit decorative duplicate", () => {
    const offenders: string[] = [];
    for (const source of sources) {
      for (const node of elements(source, (name) => PRESSABLES.has(name))) {
        const { sf } = source;
        if (isFalseAttribute(attribute(node, sf, "accessible"), sf)) continue;
        const named =
          !!attribute(node, sf, "accessibilityRole") ||
          !!attribute(node, sf, "accessibilityLabel") ||
          hasSpread(node);
        if (!named) offenders.push(where(source, node));
      }
    }
    expect(offenders).toEqual([]);
  });

  it("requires an explicit accessibilityLabel on icon-only pressables", () => {
    const offenders: string[] = [];
    for (const source of sources) {
      for (const node of elements(source, (name) => PRESSABLES.has(name))) {
        const { sf } = source;
        if (isFalseAttribute(attribute(node, sf, "accessible"), sf)) continue;
        if (hasTextDescendant(node, sf)) continue;
        const label = attribute(node, sf, "accessibilityLabel");
        if (!label || isEmptyAttribute(label, sf))
          offenders.push(where(source, node));
      }
    }
    expect(offenders).toEqual([]);
  });

  it("announces the disabled state of every pressable that can be disabled", () => {
    const offenders: string[] = [];
    for (const source of sources) {
      for (const node of elements(source, (name) => PRESSABLES.has(name))) {
        const { sf } = source;
        if (isFalseAttribute(attribute(node, sf, "accessible"), sf)) continue;
        if (!attribute(node, sf, "disabled")) continue;
        // controlAccessibilityProps(...) arrives as a spread; explicit state also counts.
        if (attribute(node, sf, "accessibilityState") || hasSpread(node))
          continue;
        offenders.push(where(source, node));
      }
    }
    expect(offenders).toEqual([]);
  });

  it("gives every IconButton a non-empty label", () => {
    const offenders: string[] = [];
    for (const source of sources) {
      for (const node of elements(source, (name) => name === "IconButton")) {
        const label = attribute(node, source.sf, "label");
        if (!label || isEmptyAttribute(label, source.sf))
          offenders.push(where(source, node));
      }
    }
    expect(offenders).toEqual([]);
    const ui = readFileSync(
      path.join(root, "components/circles-ui.tsx"),
      "utf8",
    );
    // The shared control no longer falls back to an icon glyph name.
    expect(ui).toContain("accessibilityLabel={label}");
    expect(ui).not.toContain("accessibilityLabel={label || icon}");
    expect(ui).toMatch(/\n\s+label: string;\n\s+disabled\?: boolean;/);
  });

  it("names every Image or marks it decorative", () => {
    const offenders: string[] = [];
    for (const source of sources) {
      for (const node of elements(
        source,
        (name) => name === "Image" || name === "ExpoImage",
      )) {
        const { sf } = source;
        const labelled =
          !!attribute(node, sf, "accessibilityLabel") ||
          !!attribute(node, sf, "alt") ||
          !!attribute(node, sf, "accessible") ||
          hasSpread(node);
        if (!labelled) offenders.push(where(source, node));
      }
    }
    expect(offenders).toEqual([]);
  });

  it("keeps inline pressable dimensions at or above 44 points unless hitSlop extends them", () => {
    const offenders: string[] = [];
    for (const source of sources) {
      for (const node of elements(source, (name) => PRESSABLES.has(name))) {
        const { sf } = source;
        if (attribute(node, sf, "hitSlop")) continue;
        const style = attribute(node, sf, "style")?.getText(sf) ?? "";
        for (const match of style.matchAll(
          /\b(width|height|minWidth|minHeight):\s*(\d+)\b/g,
        )) {
          const value = Number(match[2]);
          if (value > 0 && value < 44)
            offenders.push(`${where(source, node)} ${match[1]}=${value}`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });

  it("keeps the error-boundary retry at a 44-point minimum height", () => {
    const source = readFileSync(
      path.join(root, "components/error-boundary.tsx"),
      "utf8",
    );
    expect(source).toMatch(/button: \{\n\s+marginTop: 8,\n\s+minHeight: 44,/);
  });
});

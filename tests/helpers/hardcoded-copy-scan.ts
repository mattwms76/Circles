import { readFileSync } from "node:fs";
import ts from "typescript";

/**
 * Finds user-visible English written directly in JSX: text children, string
 * props that carry copy (accessibilityLabel, placeholder, title, …) and string
 * literals rendered from JSX expressions. Copy belongs in lib/i18n/catalog/en
 * and reaches the screen through t().
 */

/** Props whose string value is never shown or read to members. */
const NON_COPY_PROPS = new Set(
  "variant icon accessibilityRole testID name tone contentFit keyboardShouldPersistTaps accessibilityLiveRegion ellipsizeMode color role returnKeyType keyboardDismissMode importantForAccessibility textContentType autoComplete animationType pointerEvents autoCapitalize targetType mode keyboardType textAlignVertical strokeWidth size r cy cx viewBox videoQuality style presentation key inputMode cachePolicy aria-haspopup href nativeID type behavior resizeMode source edges className kind objectFit fill recyclingKey".split(
    " ",
  ),
);

/** Props that always carry member-facing copy, whatever the text looks like. */
const COPY_PROPS = new Set([
  "accessibilityLabel",
  "accessibilityHint",
  "placeholder",
  "title",
  "label",
  "aria-label",
]);

/** Object keys whose string values are copy when built inline in JSX. */
const COPY_KEYS = new Set(
  "title label message detail description body heading text hint placeholder accessibilityLabel accessibilityHint subtitle action actionLabel confirmLabel cancelLabel retryLabel emptyText caption kicker eyebrow tabBarAccessibilityLabel headerTitle visibleText cta summary".split(
    " ",
  ),
);

/** Non-translatable tokens: separators, punctuation and the brand name. */
export const ALLOWED_TOKENS = new Set([
  "Circles",
  "·",
  "•",
  "—",
  "–",
  "/",
  "|",
  "×",
  "…",
]);

export type HardcodedCopy = { file: string; line: number; text: string };

function isAllowed(text: string): boolean {
  const s = text.trim();
  if (!/[A-Za-z]/.test(s)) return true; // numbers, symbols, whitespace
  if (s.length === 1) return true;
  const withoutTokens = [...ALLOWED_TOKENS].reduce(
    (rest, token) => rest.split(token).join(" "),
    s,
  );
  return !/[A-Za-z]/.test(withoutTokens);
}

function isProse(text: string, alwaysCopy: boolean): boolean {
  const s = text.trim();
  if (isAllowed(s)) return false;
  if (alwaysCopy) return true;
  if (/^[a-z0-9_\-./:#@[\]()]+$/.test(s)) return false; // ids, routes, tokens
  return /\s/.test(s) || /^[A-Z]/.test(s) || /[.…?!’]/.test(s);
}

function literalText(node: ts.Node): string | null {
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node))
    return node.text;
  if (ts.isTemplateExpression(node))
    return [node.head.text, ...node.templateSpans.map((s) => s.literal.text)]
      .join(" ")
      .trim();
  return null;
}

/** Whether a literal flows to the rendered value (not a comparison, key, or call argument). */
function inValuePosition(literal: ts.Node, stop: ts.Node): boolean {
  let node = literal;
  while (node.parent && node.parent !== stop) {
    const parent = node.parent;
    if (
      ts.isParenthesizedExpression(parent) ||
      ts.isAsExpression(parent) ||
      ts.isSatisfiesExpression(parent) ||
      ts.isObjectLiteralExpression(parent) ||
      ts.isArrayLiteralExpression(parent)
    ) {
      // pass through
    } else if (ts.isConditionalExpression(parent)) {
      if (parent.condition === node) return false;
    } else if (ts.isBinaryExpression(parent)) {
      const op = parent.operatorToken.kind;
      if (
        op !== ts.SyntaxKind.QuestionQuestionToken &&
        op !== ts.SyntaxKind.BarBarToken &&
        op !== ts.SyntaxKind.AmpersandAmpersandToken &&
        op !== ts.SyntaxKind.PlusToken
      )
        return false;
      if (op === ts.SyntaxKind.AmpersandAmpersandToken && parent.left === node)
        return false;
    } else if (ts.isPropertyAssignment(parent)) {
      if (parent.name === node) return false;
      if (!COPY_KEYS.has(parent.name.getText().replace(/["']/g, "")))
        return false;
    } else return false;
    node = parent;
  }
  return true;
}

function decodeEntities(text: string): string {
  return text
    .replace(/&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&")
    .replace(/&nbsp;/g, " ")
    .replace(/&[a-z]+;/g, "·");
}

export function findHardcodedCopy(file: string): HardcodedCopy[] {
  return findHardcodedCopyInSource(file, readFileSync(file, "utf8"));
}

export function findHardcodedCopyInSource(
  file: string,
  source: string,
): HardcodedCopy[] {
  const sf = ts.createSourceFile(
    file,
    source,
    ts.ScriptTarget.Latest,
    true,
    file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  const found: HardcodedCopy[] = [];
  const report = (node: ts.Node, text: string) =>
    found.push({
      file,
      line: sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1,
      text: text.trim().replace(/\s+/g, " "),
    });

  const scanExpression = (expression: ts.Node, stop: ts.Node) => {
    const walk = (node: ts.Node): void => {
      if (
        ts.isJsxElement(node) ||
        ts.isJsxSelfClosingElement(node) ||
        ts.isJsxFragment(node)
      )
        return visit(node);
      const text = literalText(node);
      if (text !== null) {
        if (isProse(text, false) && inValuePosition(node, stop))
          report(node, text);
        if (!ts.isTemplateExpression(node)) return;
      }
      ts.forEachChild(node, walk);
    };
    walk(expression);
  };

  const visit = (node: ts.Node): void => {
    if (ts.isJsxText(node)) {
      const text = decodeEntities(node.text);
      if (!isAllowed(text)) report(node, text);
      return;
    }
    if (ts.isJsxAttribute(node) && node.initializer) {
      const name = node.name.getText(sf);
      if (NON_COPY_PROPS.has(name)) return;
      const init = node.initializer;
      if (ts.isStringLiteral(init)) {
        if (isProse(decodeEntities(init.text), COPY_PROPS.has(name)))
          report(init, init.text);
        return;
      }
      if (ts.isJsxExpression(init) && init.expression) {
        const text = literalText(init.expression);
        if (text !== null && COPY_PROPS.has(name) && !isAllowed(text)) {
          report(init.expression, text);
          return;
        }
        scanExpression(init.expression, init);
      }
      return;
    }
    if (ts.isJsxExpression(node) && node.expression) {
      if (
        node.parent &&
        (ts.isJsxElement(node.parent) || ts.isJsxFragment(node.parent))
      ) {
        scanExpression(node.expression, node);
        return;
      }
    }
    ts.forEachChild(node, visit);
  };

  visit(sf);
  return found;
}

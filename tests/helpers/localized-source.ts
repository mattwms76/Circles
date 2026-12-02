import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

import { en } from "../../lib/i18n/catalog/en";

/**
 * Copy contracts read the English wording at the place it is rendered. Since
 * user-visible strings moved to the catalog (lib/i18n/catalog/en), source reads
 * go through this helper, which substitutes each `t("namespace.key", params)`
 * call with the catalog's English text in the form the copy would take inline:
 * JSX text for children, a string attribute for props, and a string or
 * template literal elsewhere. Params map back to `{expression}` / `${expression}`.
 *
 * Unknown keys are left untouched so the catalog-key test reports them.
 */
const root = path.resolve(import.meta.dirname, "../..");

type Catalog = Record<string, Record<string, string | Record<string, string>>>;

function englishFor(key: string): string | undefined {
  const dot = key.indexOf(".");
  const message = (en as unknown as Catalog)[key.slice(0, dot)]?.[
    key.slice(dot + 1)
  ];
  if (message === undefined) return undefined;
  return typeof message === "string" ? message : message.other;
}

function paramExpressions(
  call: ts.CallExpression,
  sf: ts.SourceFile,
): Map<string, string> {
  const params = new Map<string, string>();
  const object = call.arguments[1];
  if (!object || !ts.isObjectLiteralExpression(object)) return params;
  for (const property of object.properties) {
    if (ts.isShorthandPropertyAssignment(property)) {
      params.set(property.name.text, property.name.text);
    } else if (ts.isPropertyAssignment(property)) {
      // Nested t() calls inside params are inlined too.
      params.set(
        property.name.getText(sf).replace(/^["']|["']$/g, ""),
        inlineMessages(property.initializer.getText(sf), "param.ts"),
      );
    }
  }
  return params;
}

function fill(
  message: string,
  params: Map<string, string>,
  wrap: (expression: string) => string,
  escape: (text: string) => string,
): string {
  return message
    .split(/(\{\w+\})/)
    .map((part) => {
      const variable = /^\{(\w+)\}$/.exec(part)?.[1];
      if (variable && params.has(variable)) return wrap(params.get(variable)!);
      return escape(part);
    })
    .join("");
}

export function inlineMessages(
  source: string,
  fileName = "source.tsx",
): string {
  const sf = ts.createSourceFile(
    fileName,
    source,
    ts.ScriptTarget.Latest,
    true,
    fileName.endsWith(".ts") ? ts.ScriptKind.TS : ts.ScriptKind.TSX,
  );
  const edits: { start: number; end: number; text: string }[] = [];
  const visit = (node: ts.Node) => {
    if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === "t" &&
      node.arguments[0] &&
      ts.isStringLiteral(node.arguments[0])
    ) {
      const message = englishFor(node.arguments[0].text);
      if (message !== undefined) {
        const params = paramExpressions(node, sf);
        const parent = node.parent;
        if (
          ts.isJsxExpression(parent) &&
          (ts.isJsxElement(parent.parent) || ts.isJsxFragment(parent.parent))
        ) {
          // The extraction kept surrounding spaces as {" "} siblings; fold them
          // back into the text so the inline copy reads as it was written.
          const siblings = parent.parent.children;
          const index = siblings.indexOf(parent as ts.JsxChild);
          const isSpace = (child: ts.JsxChild | undefined) =>
            child !== undefined &&
            ts.isJsxExpression(child) &&
            child.expression !== undefined &&
            ts.isStringLiteral(child.expression) &&
            child.expression.text === " ";
          const before = isSpace(siblings[index - 1])
            ? siblings[index - 1]
            : undefined;
          const after = isSpace(siblings[index + 1])
            ? siblings[index + 1]
            : undefined;
          edits.push({
            start: (before ?? parent).getStart(sf),
            end: (after ?? parent).end,
            text:
              (before ? " " : "") +
              fill(
                message,
                params,
                (e) => `{${e}}`,
                (s) => s,
              ) +
              (after ? " " : ""),
          });
        } else if (
          ts.isJsxExpression(parent) &&
          ts.isJsxAttribute(parent.parent) &&
          params.size === 0
        ) {
          edits.push({
            start: parent.getStart(sf),
            end: parent.end,
            text: JSON.stringify(message),
          });
        } else if (params.size === 0) {
          edits.push({
            start: node.getStart(sf),
            end: node.end,
            text: JSON.stringify(message),
          });
        } else {
          const body = fill(
            message,
            params,
            (e) => `\${${e}}`,
            (s) => s.replace(/[`\\]/g, "\\$&").replace(/\$\{/g, "\\${"),
          );
          edits.push({
            start: node.getStart(sf),
            end: node.end,
            text: `\`${body}\``,
          });
        }
        return;
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  let result = source;
  for (const edit of edits.sort((a, b) => b.start - a.start)) {
    result = result.slice(0, edit.start) + edit.text + result.slice(edit.end);
  }
  return result;
}

/**
 * Reads a repository source file with its catalog messages inlined as English.
 * Accepts the same path forms as readFileSync (relative to the repository root,
 * absolute, or a file URL); files other than .ts/.tsx are returned unchanged.
 */
export function readLocalizedSource(
  file: string | URL,
  _encoding: BufferEncoding = "utf8",
): string {
  const asPath = file instanceof URL ? fileURLToPath(file) : file;
  const absolute = path.isAbsolute(asPath) ? asPath : path.join(root, asPath);
  const source = readFileSync(absolute, "utf8");
  return /\.tsx?$/.test(absolute) ? inlineMessages(source, absolute) : source;
}

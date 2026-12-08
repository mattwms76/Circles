import { globSync, readFileSync } from "node:fs";
import ts from "typescript";
import { describe, expect, it } from "vitest";

import { en } from "../lib/i18n/catalog/en";
import { LOCALES } from "../lib/i18n/locales";
import { pseudoLocalize, pseudoLocalizeCatalog } from "../lib/i18n/pseudo";
import type { Message, PluralForms } from "../lib/i18n/types";

/**
 * Every t("namespace.key", params) call must name a key in the English catalog
 * and pass exactly the interpolation variables that message uses, so a typo or
 * a renamed placeholder cannot silently render "{name}" or the raw key.
 */
const SOURCE_FILES = globSync("{app,components,hooks,lib}/**/*.{ts,tsx}")
  .filter((file) => !file.startsWith("lib/i18n/"))
  .sort();

type Catalog = Record<string, Record<string, Message>>;
const catalog = en as unknown as Catalog;

function messageFor(key: string): Message | undefined {
  const dot = key.indexOf(".");
  if (dot < 0) return undefined;
  return catalog[key.slice(0, dot)]?.[key.slice(dot + 1)];
}

function placeholders(text: string): string[] {
  return [...text.matchAll(/\{(\w+)\}/g)].map((match) => match[1]);
}

function variablesOf(message: Message): string[] {
  if (typeof message === "string") return [...new Set(placeholders(message))];
  const forms = Object.values(message as PluralForms).flatMap(placeholders);
  return [...new Set([...forms, "count"])];
}

type Call = {
  where: string;
  key: string;
  params: string[] | null; // null when not an object literal
};

function translationCalls(file: string): Call[] {
  const source = readFileSync(file, "utf8");
  const sf = ts.createSourceFile(
    file,
    source,
    ts.ScriptTarget.Latest,
    true,
    file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  const calls: Call[] = [];
  const visit = (node: ts.Node) => {
    if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === "t" &&
      node.arguments.length > 0 &&
      ts.isStringLiteralLike(node.arguments[0])
    ) {
      const [keyArg, paramsArg] = node.arguments;
      let params: string[] | null = [];
      if (paramsArg) {
        params = ts.isObjectLiteralExpression(paramsArg)
          ? paramsArg.properties.map((property) =>
              property.name ? property.name.getText(sf) : "…spread",
            )
          : null;
      }
      calls.push({
        where: `${file}:${sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1}`,
        key: (keyArg as ts.StringLiteral).text,
        params,
      });
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return calls;
}

const CALLS = SOURCE_FILES.flatMap(translationCalls);
const DYNAMIC_NAMESPACES = new Set(["counts", "safeErrors"]);

describe("English catalog", () => {
  it("is used by the app", () => {
    expect(CALLS.length).toBeGreaterThan(1000);
  });

  it("defines every key passed to t()", () => {
    const missing = CALLS.filter(
      (call) => messageFor(call.key) === undefined,
    ).map((call) => `${call.where} ${call.key}`);
    expect(missing).toEqual([]);
  });

  it("receives exactly the interpolation variables each message uses", () => {
    const mismatched = CALLS.flatMap((call) => {
      const message = messageFor(call.key);
      if (!message || call.params === null) return [];
      const expected = variablesOf(message).sort();
      const actual = [...call.params].sort();
      return expected.join(",") === actual.join(",")
        ? []
        : [`${call.where} ${call.key}: expected {${expected}} got {${actual}}`];
    });
    expect(mismatched).toEqual([]);
  });

  it("uses flat namespace.key messages with an `other` form for plurals", () => {
    const invalid: string[] = [];
    for (const [namespace, messages] of Object.entries(catalog)) {
      for (const [name, message] of Object.entries(messages)) {
        if (typeof message === "string") continue;
        if (
          typeof message !== "object" ||
          typeof (message as PluralForms).other !== "string" ||
          Object.values(message).some((form) => typeof form !== "string")
        )
          invalid.push(`${namespace}.${name}`);
      }
    }
    expect(invalid).toEqual([]);
  });

  it("does not keep unused messages", () => {
    // lib/i18n/labels.ts resolves stored values through quoted-key tables.
    // Server push/digest localisation uses the same catalog via quoted keys.
    const sources = [
      ...SOURCE_FILES,
      "lib/i18n/labels.ts",
      ...globSync("server/**/*.ts").sort(),
    ]
      .map((file) => readFileSync(file, "utf8"))
      .join("\n");
    const usedKeys = new Set(CALLS.map((call) => call.key));
    const unused = Object.entries(catalog)
      // Looked up by computed key: lib/count-copy.ts and localizeKnownMessage().
      .filter(([namespace]) => !DYNAMIC_NAMESPACES.has(namespace))
      .flatMap(([namespace, messages]) =>
        Object.keys(messages)
          .map((name) => `${namespace}.${name}`)
          // Keys resolved from lookup tables are referenced by their quoted key.
          .filter((key) => !usedKeys.has(key) && !sources.includes(`"${key}"`)),
      );
    expect(unused).toEqual([]);
  });
});

describe("safe client error copy", () => {
  it("can localize every fixed recording error that may reach a notice", () => {
    const source = readFileSync("lib/post-publish-error.ts", "utf8");
    const list = source.match(
      /SAFE_LOCAL_RECORDING_ERRORS = new Set\(\[([\s\S]*?)\]\)/,
    );
    expect(list).not.toBeNull();
    const safe = [...list![1].matchAll(/"([^"]+)"/g)].map((match) => match[1]);
    const known = new Set(Object.values(en.safeErrors));
    expect(safe.length).toBeGreaterThan(5);
    expect(safe.filter((message) => !known.has(message as never))).toEqual([]);
  });
});

describe("translated catalogs", () => {
  it("only translate English keys and keep each message's variables", () => {
    const problems: string[] = [];
    for (const [locale, definition] of Object.entries(LOCALES)) {
      if (locale === "en") continue;
      for (const [namespace, messages] of Object.entries(
        definition.catalog as Catalog,
      )) {
        for (const [name, message] of Object.entries(messages ?? {})) {
          const source = catalog[namespace]?.[name];
          if (source === undefined) {
            problems.push(`${locale}: ${namespace}.${name} is not in English`);
            continue;
          }
          if (typeof source !== typeof message) {
            problems.push(
              `${locale}: ${namespace}.${name} changes plural shape`,
            );
            continue;
          }
          const expected = variablesOf(source).sort().join(",");
          const forms =
            typeof message === "string" ? [message] : Object.values(message);
          for (const form of forms) {
            const unknown = placeholders(form).filter(
              (variable) => !expected.split(",").includes(variable),
            );
            if (unknown.length)
              problems.push(
                `${locale}: ${namespace}.${name} uses unknown {${unknown}}`,
              );
          }
        }
      }
    }
    expect(problems).toEqual([]);
  });
});

describe("pseudo-locale", () => {
  it("accents and lengthens text but keeps placeholders", () => {
    const result = pseudoLocalize("Invite {name} to {circle}");
    expect(result).not.toContain("Invite");
    expect(result).toContain("{name}");
    expect(result).toContain("{circle}");
    expect(result.length).toBeGreaterThan("Invite {name} to {circle}".length);
  });

  it("covers every English message with the same variables", () => {
    const pseudo = pseudoLocalizeCatalog(en) as Catalog;
    const problems: string[] = [];
    for (const [namespace, messages] of Object.entries(catalog)) {
      for (const [name, message] of Object.entries(messages)) {
        const translated = pseudo[namespace]?.[name];
        if (translated === undefined) {
          problems.push(`${namespace}.${name} missing`);
          continue;
        }
        if (
          variablesOf(translated).sort().join(",") !==
          variablesOf(message).sort().join(",")
        )
          problems.push(`${namespace}.${name} variables changed`);
      }
    }
    expect(problems).toEqual([]);
  });
});

import type { Message, TranslatedCatalog } from "./types";

export type CoverageCatalog = Readonly<
  Record<string, Readonly<Record<string, Message>> | undefined>
>;
const PLURAL_FORMS = new Set(["zero", "one", "two", "few", "many", "other"]);

function variables(text: string): string {
  return [...new Set([...text.matchAll(/\{(\w+)\}/g)].map((match) => match[1]))]
    .sort()
    .join(",");
}

/** Structural admission, not a substitute for a direct semantic translation review. */
export function catalogCoverageProblems(
  source: CoverageCatalog,
  translated: TranslatedCatalog | CoverageCatalog,
  namespaces: readonly string[] = Object.keys(source),
): string[] {
  const target = translated as CoverageCatalog;
  const problems: string[] = [];
  for (const namespace of namespaces) {
    for (const [key, message] of Object.entries(source[namespace] ?? {})) {
      const path = `${namespace}.${key}`;
      const value = target[namespace]?.[key];
      if (value === undefined) {
        problems.push(`${path}: missing`);
        continue;
      }
      if (typeof value !== typeof message || value === null) {
        problems.push(`${path}: shape`);
        continue;
      }
      if (typeof message === "string" && typeof value === "string") {
        if (!value.trim() || /(?:TODO|TRANSLATE_ME|\uFFFD)/.test(value))
          problems.push(`${path}: unfinished`);
        if (variables(value) !== variables(message))
          problems.push(`${path}: variables`);
      } else if (typeof message === "object" && typeof value === "object") {
        const expectedVariables = [
          ...new Set(
            Object.values(message).flatMap((form) =>
              variables(form).split(",").filter(Boolean),
            ),
          ),
        ]
          .sort()
          .join(",");
        for (const required of Object.keys(message)) {
          if (typeof value[required as keyof typeof value] !== "string")
            problems.push(`${path}.${required}: missing form`);
        }
        for (const [form, text] of Object.entries(value)) {
          if (
            !PLURAL_FORMS.has(form) ||
            typeof text !== "string" ||
            !text.trim()
          ) {
            problems.push(`${path}.${form}: invalid form`);
            continue;
          }
          // Each form must retain its corresponding source variables; new CLDR forms
          // follow `other`. Bare nouns intentionally take count only at the call site.
          const reference =
            message[form as keyof typeof message] ?? message.other;
          if (
            variables(text) !== variables(reference) ||
            /(?:TODO|TRANSLATE_ME|\uFFFD)/.test(text)
          )
            problems.push(`${path}.${form}: variables or unfinished`);
        }
        const actualVariables = [
          ...new Set(
            Object.values(value).flatMap((form) =>
              variables(form).split(",").filter(Boolean),
            ),
          ),
        ]
          .sort()
          .join(",");
        if (expectedVariables !== actualVariables)
          problems.push(`${path}: plural variables`);
      }
    }
  }
  return problems;
}

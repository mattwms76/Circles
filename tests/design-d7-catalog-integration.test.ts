import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { en } from "../lib/i18n/catalog/en";
import { es } from "../lib/i18n/catalog/es";
import { setLocale } from "../lib/i18n";
import { d1Copy, DESIGN_D1_MESSAGES } from "../lib/design-d1-copy";
import {
  designD2Copy,
  designD2English,
  designD2Spanish,
} from "../lib/design-d2-copy";
import { d3Copy, DESIGN_D3_MESSAGES } from "../lib/design-d3-copy";
import { d4Copy, DESIGN_D4_MESSAGES } from "../lib/design-d4-copy";
import { d6Copy, DESIGN_D6_MESSAGES } from "../lib/design-d6-copy";

type Catalog = Record<string, Record<string, string>>;
type Adapter = (key: never, values?: Record<string, string | number>) => string;
const values: Record<string, string | number> = {
  name: "Alex",
  handle: "alex-two",
  id: 9502,
  identity: "Member #9122",
  seconds: 3,
  count: 501,
  max: 500,
  excess: 1,
};
const replace = (message: string) =>
  message.replace(/\{(\w+)\}/g, (placeholder, name: string) =>
    String(values[name] ?? placeholder),
  );
const adapters: {
  phase: string;
  file: string;
  copy: Adapter;
  pairs: Record<string, readonly [string, string]>;
}[] = [
  {
    phase: "D1",
    file: "lib/design-d1-copy.ts",
    copy: d1Copy,
    pairs: DESIGN_D1_MESSAGES,
  },
  {
    phase: "D2",
    file: "lib/design-d2-copy.ts",
    copy: designD2Copy,
    pairs: Object.fromEntries(
      Object.entries(designD2English).map(([key, english]) => [
        key,
        [english, designD2Spanish[key as keyof typeof designD2Spanish]],
      ]),
    ),
  },
  {
    phase: "D3",
    file: "lib/design-d3-copy.ts",
    copy: d3Copy,
    pairs: DESIGN_D3_MESSAGES,
  },
  {
    phase: "D4",
    file: "lib/design-d4-copy.ts",
    copy: d4Copy,
    pairs: DESIGN_D4_MESSAGES,
  },
  {
    phase: "D6",
    file: "lib/design-d6-copy.ts",
    copy: d6Copy,
    pairs: DESIGN_D6_MESSAGES,
  },
];
afterEach(() => setLocale("en"));
describe("D7 single-registry bilingual catalog assembly", () => {
  for (const adapter of adapters) {
    it(`${adapter.phase} resolves every helper through an exact bilingual shared key`, () => {
      const source = readFileSync(
        path.resolve(import.meta.dirname, "..", adapter.file),
        "utf8",
      );
      expect(source).not.toContain("getLocale()");
      for (const [key, pair] of Object.entries(adapter.pairs)) {
        const match = new RegExp(
          `case "${key}":\\s*return t\\("([^\\"]+)"`,
        ).exec(source);
        expect(match, `${adapter.phase}.${key} shared adapter`).not.toBeNull();
        const [namespace, catalogKey] = match![1].split(".");
        for (const [index, locale, catalog] of [
          [0, "en", en],
          [1, "es", es],
        ] as const) {
          expect((catalog as unknown as Catalog)[namespace][catalogKey]).toBe(
            pair[index],
          );
          setLocale(locale);
          expect(adapter.copy(key as never, values)).toBe(replace(pair[index]));
        }
      }
    });
  }
  it("uses the same normalized numeric count in both appeal locales", () => {
    setLocale("en");
    expect(d6Copy("appealLimit", values)).toContain("501/500");
    setLocale("es");
    expect(d6Copy("appealLimit", values)).toContain("501/500");
  });
});

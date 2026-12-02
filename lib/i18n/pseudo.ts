import type {
  Message,
  Namespace,
  PluralForms,
  TranslatedCatalog,
} from "./types";

const ACCENTS: Record<string, string> = {
  a: "á",
  b: "ƀ",
  c: "ç",
  d: "ð",
  e: "é",
  f: "ƒ",
  g: "ĝ",
  h: "ĥ",
  i: "í",
  j: "ĵ",
  k: "ķ",
  l: "ļ",
  m: "ɱ",
  n: "ñ",
  o: "ó",
  p: "þ",
  q: "ǫ",
  r: "ŕ",
  s: "š",
  t: "ţ",
  u: "ú",
  v: "ṽ",
  w: "ŵ",
  x: "ẋ",
  y: "ý",
  z: "ž",
  A: "Á",
  B: "Ɓ",
  C: "Ç",
  D: "Ð",
  E: "É",
  F: "Ƒ",
  G: "Ĝ",
  H: "Ĥ",
  I: "Í",
  J: "Ĵ",
  K: "Ķ",
  L: "Ļ",
  M: "Ṁ",
  N: "Ñ",
  O: "Ó",
  P: "Þ",
  Q: "Ǫ",
  R: "Ŕ",
  S: "Š",
  T: "Ţ",
  U: "Ú",
  V: "Ṽ",
  W: "Ŵ",
  X: "Ẋ",
  Y: "Ý",
  Z: "Ž",
};

/**
 * Accents every letter, keeps `{placeholders}` intact, lengthens the text by
 * about 35% (typical of German or Finnish) and brackets it, so untranslated
 * strings stand out and clipped text loses its closing bracket.
 */
export function pseudoLocalize(text: string): string {
  const accented = text
    .split(/(\{\w+\})/)
    .map((part) =>
      /^\{\w+\}$/.test(part)
        ? part
        : part.replace(/[A-Za-z]/g, (char) => ACCENTS[char] ?? char),
    )
    .join("");
  const letters = text.replace(/\{\w+\}/g, "").replace(/\s/g, "").length;
  const padding = "~".repeat(Math.max(1, Math.ceil(letters * 0.35)));
  return `[${accented} ${padding}]`;
}

function pseudoMessage(message: Message): Message {
  if (typeof message === "string") return pseudoLocalize(message);
  const forms: Record<string, string> = {};
  for (const [category, form] of Object.entries(message)) {
    forms[category] = pseudoLocalize(form as string);
  }
  return forms as PluralForms;
}

export function pseudoLocalizeCatalog(
  source: Readonly<Record<string, Namespace>>,
): TranslatedCatalog {
  const result: Record<string, Record<string, Message>> = {};
  for (const [namespace, messages] of Object.entries(source)) {
    result[namespace] = {};
    for (const [key, message] of Object.entries(messages)) {
      result[namespace][key] = pseudoMessage(message);
    }
  }
  return result as TranslatedCatalog;
}

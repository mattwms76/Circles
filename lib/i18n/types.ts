import type { en } from "./catalog/en";

/** CLDR plural categories a message may provide; `other` is always required. */
export type PluralForms = {
  zero?: string;
  one?: string;
  two?: string;
  few?: string;
  many?: string;
  other: string;
};

/** A catalog leaf: a plain message or a set of plural forms selected by `count`. */
export type Message = string | PluralForms;

/** One feature namespace: flat message keys, never nested further. */
export type Namespace = Readonly<Record<string, Message>>;

/** English is the source catalog; its shape defines every valid key. */
export type SourceCatalog = typeof en;

type NamespaceName = keyof SourceCatalog & string;

/** Every valid `namespace.key` pair in the English catalog. */
export type MessageKey = {
  [N in NamespaceName]: `${N}.${keyof SourceCatalog[N] & string}`;
}[NamespaceName];

export type MessageOf<K extends string> = K extends `${infer N}.${infer M}`
  ? N extends NamespaceName
    ? M extends keyof SourceCatalog[N]
      ? SourceCatalog[N][M]
      : never
    : never
  : never;

type PlaceholdersIn<S> = S extends `${string}{${infer V}}${infer Rest}`
  ? V | PlaceholdersIn<Rest>
  : never;

/** Interpolation variables a message needs; plural messages always need `count`. */
export type VariablesOf<M> = M extends string
  ? PlaceholdersIn<M>
  : M extends PluralForms
    ? PlaceholdersIn<M[keyof M]> | "count"
    : never;

export type MessageParams<K extends MessageKey> = {
  [V in VariablesOf<MessageOf<K>>]: V extends "count"
    ? number
    : string | number;
};

/** Arguments after the key: required params when the message has variables. */
export type MessageArgs<K extends MessageKey> = [
  VariablesOf<MessageOf<K>>,
] extends [never]
  ? []
  : [params: MessageParams<K>];

/**
 * A translated catalog. Every namespace and key is optional (missing keys fall
 * back to English) but no key may exist that English does not define, and a
 * plural message must stay a plural message.
 */
export type TranslatedCatalog = {
  [N in NamespaceName]?: {
    [M in keyof SourceCatalog[N]]?: SourceCatalog[N][M] extends string
      ? string
      : PluralForms;
  };
};

/** Keys whose message takes no variables; usable from lookup tables (`Record<string, PlainMessageKey>`). */
export type PlainMessageKey = {
  [K in MessageKey]: [VariablesOf<MessageOf<K>>] extends [never] ? K : never;
}[MessageKey];

import { readdirSync } from "node:fs";
import { readLocalizedSource } from "./localized-source";

/**
 * app/chat/[id].tsx is a thin shell: state lives in hooks/chat-screen/* (composed by
 * use-chat-screen.ts) and markup in components/chat-screen/*. Source-text contract tests that
 * read the one big route file read this concatenation (state first) instead.
 */
const HOOKS = [
  "use-chat-base.ts",
  "use-chat-data.ts",
  "use-chat-authority.ts",
  "use-chat-effects.ts",
  "use-chat-delivery.ts",
  "use-chat-actions.ts",
  "use-chat-screen.ts",
];

export function chatScreenSource(): string {
  const components = readdirSync("components/chat-screen").sort();
  components.sort(
    (a, b) =>
      Number(b === "chat-screen-view.tsx") -
      Number(a === "chat-screen-view.tsx"),
  );
  return [
    ...HOOKS.map((name) => `hooks/chat-screen/${name}`),
    ...components.map((name) => `components/chat-screen/${name}`),
    "app/chat/[id].tsx",
  ]
    .map((path) => readLocalizedSource(path))
    .join("\n");
}

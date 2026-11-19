import type { ReactElement } from "react";
import TestRenderer, {
  act,
  type ReactTestInstance,
  type ReactTestRenderer,
} from "react-test-renderer";

/**
 * Behaviour-test helpers for screens: real React hooks, host components mocked
 * as plain strings, assertions on the rendered tree and on the callbacks it
 * wires up. Used to pin a component's observable behaviour before refactoring.
 */
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

export async function renderTree(element: ReactElement) {
  let renderer!: ReactTestRenderer;
  await act(async () => {
    renderer = TestRenderer.create(element);
  });
  return renderer;
}

export async function rerender(
  renderer: ReactTestRenderer,
  element: ReactElement,
) {
  await act(async () => {
    renderer.update(element);
  });
}

export async function flush() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

export function textOf(node: ReactTestInstance | string | number): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  return node.children.map(textOf).join("");
}

export function allText(renderer: ReactTestRenderer): string {
  return textOf(renderer.root);
}

export function byType(
  renderer: ReactTestRenderer,
  type: string,
  predicate: (node: ReactTestInstance) => boolean = () => true,
): ReactTestInstance[] {
  return renderer.root.findAll(
    (node) =>
      typeof node.type === "string" && node.type === type && predicate(node),
  );
}

export function byProp(
  renderer: ReactTestRenderer,
  prop: string,
  value: unknown,
): ReactTestInstance[] {
  return renderer.root.findAll(
    (node) => typeof node.type === "string" && node.props[prop] === value,
  );
}

export async function press(node: ReactTestInstance, ...args: unknown[]) {
  const handler = node.props.onPress as
    | ((...a: unknown[]) => unknown)
    | undefined;
  if (!handler) throw new Error("Node has no onPress handler.");
  await act(async () => {
    await handler(...args);
  });
}

export async function type(node: ReactTestInstance, value: string) {
  const handler = node.props.onChangeText as
    | ((v: string) => unknown)
    | undefined;
  if (!handler) throw new Error("Node has no onChangeText handler.");
  await act(async () => {
    handler(value);
  });
}

type JsonNode =
  | string
  | {
      type: string;
      props: Record<string, unknown>;
      children: JsonNode[] | null;
    };

// Adjacent text children are merged: `Add{" "}photo` and `Add photo` render the
// same text, and formatters are free to choose between them.
function mergeText(node: JsonNode): JsonNode {
  if (typeof node === "string") return node;
  if (!node.children) return node;
  const children: JsonNode[] = [];
  for (const child of node.children.map(mergeText)) {
    const previous = children[children.length - 1];
    if (typeof child === "string" && typeof previous === "string") {
      children[children.length - 1] = previous + child;
    } else children.push(child);
  }
  return { ...node, children };
}

/** Stable serialisation of the host tree for characterisation snapshots. */
export function snapshotTree(renderer: ReactTestRenderer): string {
  const tree = renderer.toJSON() as JsonNode | JsonNode[] | null;
  const normalised = Array.isArray(tree)
    ? tree.map(mergeText)
    : tree
      ? mergeText(tree)
      : tree;
  const plain = (_key: string, value: unknown) =>
    typeof value === "function" ? "[fn]" : value;
  // React elements passed as props (e.g. fallback content) are summarised when walking them
  // would be circular; otherwise they serialise as plain data.
  const summarised = (key: string, value: unknown) => {
    if (value && typeof value === "object" && "$$typeof" in value) {
      const element = value as unknown as { type: unknown; props: unknown };
      return {
        element:
          typeof element.type === "string" ? element.type : "[component]",
        props: element.props,
      };
    }
    return plain(key, value);
  };
  try {
    return JSON.stringify(normalised, plain, 1);
  } catch {
    return JSON.stringify(normalised, summarised, 1);
  }
}

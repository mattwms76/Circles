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

/** Stable serialisation of the host tree for characterisation snapshots. */
export function snapshotTree(renderer: ReactTestRenderer): string {
  return JSON.stringify(
    renderer.toJSON(),
    (_key, value) => (typeof value === "function" ? "[fn]" : value),
    1,
  );
}

import { cloneElement, isValidElement, type ReactNode } from "react";

/**
 * Screens are thin shells over state hooks and presentational view components. Tests that call a
 * screen as a plain function (with hooks stubbed) expand function components so assertions see the
 * host tree the same way as before the split.
 */
export function expandComponents(
  node: ReactNode,
  keep: readonly string[] = [],
): ReactNode {
  if (Array.isArray(node))
    return node.map((child) => expandComponents(child, keep));
  if (!isValidElement<Record<string, unknown>>(node)) return node;
  if (typeof node.type === "function" && !keep.includes(node.type.name)) {
    const component = node.type as (props: unknown) => ReactNode;
    return expandComponents(component(node.props), keep);
  }
  const children = node.props.children as ReactNode;
  if (children === undefined) return node;
  return cloneElement(node, undefined, expandComponents(children, keep));
}

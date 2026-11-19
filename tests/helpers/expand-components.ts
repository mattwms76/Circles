import { cloneElement, isValidElement, type ReactNode } from "react";

/**
 * Screens are thin shells over state hooks and presentational view components. Tests that call a
 * screen as a plain function (with hooks stubbed) expand function components so assertions see the
 * host tree the same way as before the split.
 */
export function expandComponents(node: ReactNode): ReactNode {
  if (Array.isArray(node)) return node.map(expandComponents);
  if (!isValidElement<Record<string, unknown>>(node)) return node;
  if (typeof node.type === "function") {
    const component = node.type as (props: unknown) => ReactNode;
    return expandComponents(component(node.props));
  }
  const children = node.props.children as ReactNode;
  if (children === undefined) return node;
  return cloneElement(node, undefined, expandComponents(children));
}

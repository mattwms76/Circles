import {
  createContext,
  createElement,
  useContext,
  type ReactNode,
} from "react";

/**
 * True when the AppShell header is rendering the back control for this route
 * (narrow layouts on pushed screens). AppShell provides it to its content so
 * screens can drop their own in-page back links and leave exactly one way back.
 * Outside an AppShell (and on wide layouts) it is false, so in-page back stays.
 */
export const ShellBackControlContext = createContext(false);

export function useShellOwnsBackControl(): boolean {
  return useContext(ShellBackControlContext);
}

/**
 * Renders an in-page back control only when the shell header is not already showing one.
 * Uses the context consumer (not a hook) so screens called as plain functions still work.
 */
export function InPageBackControl({ children }: { children: ReactNode }) {
  return createElement(ShellBackControlContext.Consumer, {
    children: (owned: boolean) => (owned ? null : children),
  });
}

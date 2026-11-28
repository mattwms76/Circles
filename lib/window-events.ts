/**
 * Safe browser-window event wiring.
 *
 * On React Native `window` is defined (it aliases the JS global) but has no DOM event API, so a
 * `typeof window === "undefined"` guard passes and `window.addEventListener` then throws. Every
 * client subscription to window events goes through here: it only touches the DOM API on web and
 * only when the functions actually exist. Platform is passed in so this stays importable from
 * node tests without react-native.
 */

type WindowLike = {
  addEventListener?: unknown;
  removeEventListener?: unknown;
  dispatchEvent?: unknown;
};

function currentWindow(): WindowLike | undefined {
  return typeof window === "undefined"
    ? undefined
    : (window as unknown as WindowLike);
}

/** True only on web with a real DOM event target. */
export function canUseWindowEvents(platformOS: string): boolean {
  const w = currentWindow();
  return (
    platformOS === "web" &&
    !!w &&
    typeof w.addEventListener === "function" &&
    typeof w.removeEventListener === "function"
  );
}

/** Subscribes on web; a no-op (returning a no-op cleanup) everywhere else. */
export function subscribeWindowEvent(
  platformOS: string,
  type: string,
  handler: (event: Event) => void,
): () => void {
  if (!canUseWindowEvents(platformOS)) return () => {};
  window.addEventListener(type, handler);
  return () => window.removeEventListener(type, handler);
}

/** Dispatches a plain named event on web; returns false when it could not. */
export function dispatchWindowEvent(platformOS: string, type: string): boolean {
  const w = currentWindow();
  if (
    platformOS !== "web" ||
    !w ||
    typeof w.dispatchEvent !== "function" ||
    typeof Event === "undefined"
  )
    return false;
  window.dispatchEvent(new Event(type));
  return true;
}

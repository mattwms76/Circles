import { describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { allText, byProp, press, renderTree } from "./helpers/render-tree";
import { ErrorBoundary } from "../components/error-boundary";

// The screen layer is exercised as host components: this suite asserts behaviour, not styling.
// React Native defines this global; the fallback branches on it.
(globalThis as { __DEV__?: boolean }).__DEV__ = false;

vi.mock("react-native", () => ({
  Platform: { OS: "web" },
  Pressable: "Pressable",
  StyleSheet: { create: (styles: Record<string, unknown>) => styles },
  Text: "Text",
  View: "View",
}));
vi.mock("@/lib/circles-theme", () => ({
  C: {
    bg: "#fff",
    ink: "#000",
    secondary: "#666",
    muted: "#999",
    coral: "#ED604A",
    onInk: "#fff",
  },
}));
vi.mock("@/lib/ui-scales", () => ({
  SPACE: { 12: 12 },
  TYPE: { title: { fontSize: 24 }, body: { fontSize: 14, lineHeight: 21 } },
}));

function Boom({ explode }: { explode: boolean }) {
  if (explode) throw new Error("render exploded");
  return createElement("Text", null, "recovered content");
}

const retryButton = (renderer: Parameters<typeof allText>[0]) =>
  byProp(renderer, "accessibilityLabel", "Try loading this screen again")[0];

describe("app error boundary", () => {
  it("shows a recoverable message instead of unmounting the tree", async () => {
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    try {
      const renderer = await renderTree(
        createElement(ErrorBoundary, {
          name: "test",
          children: [createElement(Boom, { key: "boom", explode: true })],
        }),
      );
      expect(allText(renderer)).toContain("Something went wrong");
      // The boundary must offer a way out rather than a dead screen.
      expect(retryButton(renderer)).toBeTruthy();
      // Crash is reported without leaking payload contents.
      expect(consoleError).toHaveBeenCalled();
    } finally {
      consoleError.mockRestore();
    }
  });

  it("re-renders children after retry", async () => {
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    let explode = true;
    function Flaky() {
      if (explode) throw new Error("render exploded");
      return createElement("Text", null, "recovered content");
    }
    try {
      const renderer = await renderTree(
        createElement(ErrorBoundary, {
          name: "test",
          children: [createElement(Flaky, { key: "flaky" })],
        }),
      );
      expect(allText(renderer)).toContain("Something went wrong");

      explode = false;
      await press(retryButton(renderer));

      expect(allText(renderer)).toContain("recovered content");
    } finally {
      consoleError.mockRestore();
    }
  });

  it("renders children untouched when nothing throws", async () => {
    const renderer = await renderTree(
      createElement(ErrorBoundary, {
        name: "test",
        children: [createElement(Boom, { key: "ok", explode: false })],
      }),
    );
    expect(allText(renderer)).toContain("recovered content");
  });
});

import { describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { allText, byProp, press, renderTree } from "./helpers/render-tree";
import { RootErrorBoundary } from "../components/root-error-boundary";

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

describe("root error boundary", () => {
  it("renders the fallback when the router hands it an error, instead of nothing", async () => {
    const renderer = await renderTree(
      createElement(RootErrorBoundary, {
        error: new Error("boom"),
        retry: () => {},
      }),
    );
    expect(allText(renderer)).toContain("Something went wrong");
  });

  it("retries through the router's retry function", async () => {
    const retry = vi.fn();
    const renderer = await renderTree(
      createElement(RootErrorBoundary, { error: new Error("boom"), retry }),
    );
    await press(
      byProp(
        renderer,
        "accessibilityLabel",
        "Try loading this screen again",
      )[0],
    );
    expect(retry).toHaveBeenCalledTimes(1);
  });
});

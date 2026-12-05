import React from "react";
import { createRequire } from "node:module";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import {
  destinationAccessibilityProps,
  destinationPressHandler,
  resolveAppNavigationSection,
} from "../lib/app-navigation-state";

const runtime = vi.hoisted(() => ({
  platform: "web",
  navigate: vi.fn(),
  requireAuth: vi.fn(),
  push: vi.fn(),
}));
vi.mock("react-native", async () => {
  const require = createRequire(import.meta.url);
  const web = require("react-native-web");
  return {
    Pressable: web.Pressable,
    View: web.View,
    Platform: {
      get OS() {
        return runtime.platform;
      },
    },
    useWindowDimensions: () => ({ width: 390, fontScale: 1 }),
  };
});
vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
vi.mock("expo-router", () => ({
  Tabs: Object.assign("Tabs", { Screen: "Screen" }),
  useRouter: () => ({ push: runtime.push }),
}));
vi.mock("@/components/circles-ui", () => ({
  C: {
    bg: "#F9F8F5",
    border: "#E8E9E2",
    action: "#A53728",
    secondary: "#4D5948",
  },
  Icon: () => null,
  T: ({ children }: { children: React.ReactNode }) =>
    React.createElement("span", {}, children),
}));
vi.mock("@/hooks/circles-context", () => ({
  useCircles: () => ({ requireAuth: runtime.requireAuth }),
}));
vi.mock(
  "@/lib/app-shell-layout",
  async () => import("../lib/app-shell-layout"),
);
vi.mock(
  "@/lib/tab-presentation",
  async () => import("../lib/tab-presentation"),
);
const { TabBar } = await import("../app/(tabs)/_layout");
const routes = ["index", "discover", "circles", "messages", "profile"].map(
  (name) => ({ name, key: `${name}-route` }),
);

describe("D1 destination semantics (actual RN Web SSR, not browser/native interaction)", () => {
  it("serializes four real href anchors and one current web destination, while Create stays a button", () => {
    runtime.platform = "web";
    const html = renderToStaticMarkup(
      <TabBar state={{ index: 1, routes }} navigateToTab={runtime.navigate} />,
    );
    expect(html.match(/<a\b/g)).toHaveLength(4);
    for (const href of ["/", "/discover", "/circles", "/profile"])
      expect(html).toContain(`href="${href}"`);
    expect(html.match(/aria-current="page"/g)).toHaveLength(1);
    expect(html).not.toContain('href="/create"');
    expect(html).toContain('role="button"');
    expect(html).not.toContain('role="tab"');
  });
  it("does not serialize hrefs on native tabs and retains native selected-tab semantics", () => {
    runtime.platform = "ios";
    const html = renderToStaticMarkup(
      <TabBar state={{ index: 0, routes }} navigateToTab={runtime.navigate} />,
    );
    expect(html.match(/role="tab"/g)).toHaveLength(4);
    expect(html).not.toContain("href=");
    expect(html).toContain('aria-selected="true"');
  });
  it.each(["ctrlKey", "metaKey", "altKey", "shiftKey"])(
    "leaves %s link activation to the browser",
    (modifier) => {
      const navigate = vi.fn(),
        preventDefault = vi.fn();
      destinationPressHandler(
        "web",
        navigate,
      )({ nativeEvent: { [modifier]: true }, preventDefault });
      expect(navigate).not.toHaveBeenCalled();
      expect(preventDefault).not.toHaveBeenCalled();
    },
  );
  it("intercepts only plain primary activation, preserving middle-click and canceled events", () => {
    const navigate = vi.fn(),
      preventDefault = vi.fn();
    const handler = destinationPressHandler("web", navigate);
    handler({ nativeEvent: { button: 1 }, preventDefault });
    handler({ defaultPrevented: true, preventDefault });
    expect(navigate).not.toHaveBeenCalled();
    handler({ nativeEvent: { button: 0 }, preventDefault });
    expect(navigate).toHaveBeenCalledOnce();
    expect(preventDefault).toHaveBeenCalledOnce();
    expect(destinationAccessibilityProps("ios", "/discover")).toEqual({
      accessibilityRole: "button",
    });
  });
  it.each([
    "/account/security",
    "/account/erasure",
    "/account/reset",
    "/account/confirmed",
  ])("retains Profile context for %s", (path) => {
    expect(resolveAppNavigationSection(path, 9101)).toBe("profile");
  });
});

import {
  Children,
  isValidElement,
  type ReactElement,
  type ReactNode,
} from "react";
import type { BottomTabBarProps } from "expo-router/tabs";
import { describe, expect, it, vi } from "vitest";

// Screens call useLocale() to re-render on a language change; this harness calls
// them as plain functions, so read the active locale without a React dispatcher.
vi.mock("../lib/i18n/use-locale", async () => ({
  useLocale: (await import("../lib/i18n")).getLocale,
}));

function tabBarProps(state: BottomTabBarProps["state"]): BottomTabBarProps {
  return {
    state,
    descriptors: {},
    emitter: { emit: vi.fn() },
    navigateToTab: vi.fn(),
    insets: runtime.insets,
  };
}

const runtime = vi.hoisted(() => ({
  dimensions: { width: 390, fontScale: 1 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
}));

vi.mock("react-native", () => ({
  Platform: { OS: "ios" },
  Pressable: "Pressable",
  View: "View",
  useWindowDimensions: () => runtime.dimensions,
}));
vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => runtime.insets,
}));
vi.mock("expo-router", () => ({
  Tabs: Object.assign("Tabs", { Screen: "Tabs.Screen" }),
  useRouter: () => ({ push: vi.fn() }),
}));
vi.mock("@/components/circles-ui", () => ({
  C: {
    action: "#A53728",
    bg: "#F9F8F5",
    border: "#E8E9E2",
    secondary: "#4D5948",
  },
  Icon: "Icon",
  T: "T",
}));
vi.mock("@/hooks/circles-context", () => ({
  useCircles: () => ({ requireAuth: vi.fn() }),
}));
vi.mock(
  "@/lib/app-shell-layout",
  async () => import("../lib/app-shell-layout"),
);
vi.mock(
  "@/lib/tab-presentation",
  async () => import("../lib/tab-presentation"),
);

const { default: TabLayout, TabBar } = await import("../app/(tabs)/_layout");

const routes = ["index", "discover", "circles", "messages", "profile"].map(
  (name) => ({ key: `${name}-route`, name }),
);

describe("CBA-13 hidden Messages bottom-tab policy", () => {
  it("hides the narrow custom bar for active Messages in the actual five-route state", () => {
    const bar = TabBar(tabBarProps({ index: 3, routes }));

    expect(routes).toHaveLength(5);
    expect(routes[3]).toMatchObject({ name: "messages" });
    expect(bar).toBeNull();
  });
});

type El = ReactElement<Record<string, unknown>>;
function collect(node: ReactNode, match: (el: El) => boolean): El[] {
  const found: El[] = [];
  for (const child of Children.toArray(node)) {
    if (!isValidElement<Record<string, unknown>>(child)) continue;
    if (match(child)) found.push(child);
    found.push(...collect(child.props.children as ReactNode, match));
  }
  return found;
}

describe("bottom tab bar presentation", () => {
  const render = (index: number) =>
    TabBar(tabBarProps({ index, routes })) as El;

  it("offers exactly Home, Discover, Circles and You; Messages is not a tab", () => {
    const tabs = collect(
      render(0),
      (el) => el.props.accessibilityRole === "tab",
    );
    expect(tabs.map((tab) => tab.props.accessibilityLabel)).toEqual([
      "Home",
      "Discover",
      "Circles",
      "Profile",
    ]);
  });

  it("navigates with the selected route key", () => {
    const navigateToTab = vi.fn();
    const tabs = collect(
      TabBar({
        ...tabBarProps({ index: 0, routes }),
        navigateToTab,
      }) as El,
      (el) => el.props.accessibilityRole === "tab",
    );

    (tabs[1]?.props.onPress as (() => void) | undefined)?.();

    expect(navigateToTab).toHaveBeenCalledWith("discover-route");
  });

  it("uses the compliant action colour for the selected tab and the secondary token for the rest, icons and labels alike", () => {
    const tabs = collect(
      render(1),
      (el) => el.props.accessibilityRole === "tab",
    );
    const colours = tabs.map((tab) => {
      const icon = collect(tab, (el) => el.type === "Icon")[0];
      const label = collect(tab, (el) => el.type === "T")[0];
      return [
        icon.props.color,
        (label?.props.style as { color: string } | undefined)?.color,
      ];
    });
    expect(colours).toEqual([
      ["#4D5948", "#4D5948"],
      ["#A53728", "#A53728"],
      ["#4D5948", "#4D5948"],
      ["#4D5948", "#4D5948"],
    ]);
  });

  it("keeps Messages out of the tab navigator's links", () => {
    const layout = TabLayout() as El;
    const screens = collect(layout, (el) => el.type === "Tabs.Screen");
    const messages = screens.find((el) => el.props.name === "messages");
    expect(messages?.props.options).toMatchObject({ href: null });
    expect(
      screens
        .filter((el) => el.props.name !== "messages")
        .map((el) => el.props.name),
    ).toEqual(["index", "discover", "circles", "profile"]);
  });
});

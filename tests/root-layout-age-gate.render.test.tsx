import { beforeEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { act } from "react-test-renderer";
import { allText, renderTree, rerender } from "./helpers/render-tree";

const fixture = vi.hoisted(() => ({
  authState: "checking",
  user: null as { id: number; name: string | null } | null,
  pathname: "/onboarding",
  ageStatus: {
    isLoading: true,
    isError: false,
    error: null as Error | null,
    data: null as { state: string; band?: string } | null,
    refetch: vi.fn(),
  },
  stackMounts: 0,
  stackUnmounts: 0,
  dobInput: null as {
    value: string;
    onChangeText: (value: string) => void;
    inputMode?: string;
  } | null,
  continueDisabled: null as boolean | null,
}));

vi.mock("@/global.css", () => ({}));
vi.mock("expo-router", async () => {
  const React = await import("react");
  function Stack({
    children,
    screenLayout,
  }: {
    children?: React.ReactNode;
    screenLayout?: (props: { children: React.ReactNode }) => React.ReactNode;
  }) {
    React.useEffect(() => {
      fixture.stackMounts += 1;
      return () => {
        fixture.stackUnmounts += 1;
      };
    }, []);
    const route = React.createElement(
      "RouteScreen",
      null,
      "Protected route content",
    );
    return screenLayout ? screenLayout({ children: route }) : children;
  }
  function Screen() {
    return null;
  }
  Stack.Screen = Screen;
  return {
    router: { canDismiss: () => false, replace: vi.fn(), dismissAll: vi.fn() },
    usePathname: () => fixture.pathname,
    Stack,
  };
});
vi.mock("expo-status-bar", () => ({ StatusBar: () => null }));
vi.mock("react-native-gesture-handler", async () => {
  const React = await import("react");
  return {
    GestureHandlerRootView: ({ children }: { children: React.ReactNode }) =>
      React.createElement(React.Fragment, null, children),
  };
});
vi.mock("react-native-reanimated", () => ({}));
vi.mock("react-native", () => ({
  Platform: { OS: "web" },
  ScrollView: "ScrollView",
  View: "View",
}));
vi.mock("@/lib/_core/nativewind-pressable", () => ({}));
vi.mock("@/lib/theme-provider", async () => {
  const React = await import("react");
  return {
    ThemeProvider: ({ children }: { children: React.ReactNode }) =>
      React.createElement(React.Fragment, null, children),
  };
});
vi.mock("react-native-safe-area-context", async () => {
  const React = await import("react");
  const passthrough = ({ children }: { children: React.ReactNode }) =>
    React.createElement(React.Fragment, null, children);
  return {
    SafeAreaFrameContext: React.createContext(null),
    SafeAreaInsetsContext: React.createContext(null),
    SafeAreaProvider: passthrough,
    initialWindowMetrics: null,
  };
});
vi.mock("@/lib/trpc", async () => {
  const React = await import("react");
  return {
    createTRPCClient: () => ({}),
    trpc: {
      Provider: ({ children }: { children: React.ReactNode }) =>
        React.createElement(React.Fragment, null, children),
    },
  };
});
vi.mock("@tanstack/react-query", async () => {
  const React = await import("react");
  return {
    QueryClient: class QueryClient {},
    QueryClientProvider: ({ children }: { children: React.ReactNode }) =>
      React.createElement(React.Fragment, null, children),
  };
});
vi.mock("@/hooks/circles-context", async () => {
  const React = await import("react");
  return {
    CirclesProvider: ({ children }: { children: React.ReactNode }) =>
      React.createElement(React.Fragment, null, children),
    useCircles: () => ({
      user: fixture.user,
      authState: fixture.authState,
      showLogin: vi.fn(),
    }),
  };
});
vi.mock("@/hooks/live-avatar-context", async () => {
  const React = await import("react");
  return {
    LiveAvatarProvider: ({ children }: { children: React.ReactNode }) =>
      React.createElement(React.Fragment, null, children),
  };
});
vi.mock("@/components/onboarding-navigation", () => ({
  OnboardingNavigation: () => null,
}));
vi.mock("@/components/source-revalidation", () => ({
  SourceRevalidation: () => null,
}));
vi.mock("@/components/platform-maintenance-notice", async () => {
  const React = await import("react");
  return {
    PlatformMaintenanceNotice: ({ children }: { children: React.ReactNode }) =>
      React.createElement(React.Fragment, null, children),
  };
});
vi.mock("@/components/search-shortcut", () => ({ SearchShortcut: () => null }));
vi.mock("@/components/error-boundary", async () => {
  const React = await import("react");
  return {
    ErrorBoundary: ({ children }: { children: React.ReactNode }) =>
      React.createElement(React.Fragment, null, children),
  };
});
vi.mock("@/components/root-error-boundary", () => ({
  RootErrorBoundary: () => null,
}));
vi.mock("@/components/circles-ui", async () => {
  const React = await import("react");
  const text = ({ children }: { children?: React.ReactNode }) =>
    React.createElement("Text", null, children);
  return {
    Button: ({ title, disabled }: { title: string; disabled?: boolean }) => {
      if (title === "Continue") fixture.continueDisabled = !!disabled;
      return React.createElement("Button", null, title);
    },
    C: { bg: "#fff", secondary: "#666", warning: "#c00" },
    Heading: text,
    Input: (props: {
      value: string;
      onChangeText: (value: string) => void;
      inputMode?: string;
    }) => {
      fixture.dobInput = props;
      return React.createElement("Input", { value: props.value });
    },
    Loading: () =>
      React.createElement("Text", null, "Bringing your world together…"),
    T: text,
  };
});
vi.mock("@/components/account-data-controls", () => ({
  AccountDataControls: () => null,
}));
vi.mock("@/hooks/server/use-age-gate-data", () => ({
  useAgeGateData: () => ({ status: fixture.ageStatus }),
}));
vi.mock("@/hooks/server/use-age-step-screen-data", () => ({
  useAgeStepScreenData: () => ({
    confirm: { mutate: vi.fn(), isPending: false },
  }),
}));

const { default: RootLayout } = await import("../app/_layout");

beforeEach(() => {
  fixture.authState = "checking";
  fixture.user = null;
  fixture.pathname = "/onboarding";
  fixture.ageStatus = {
    isLoading: true,
    isError: false,
    error: null,
    data: null,
    refetch: vi.fn(),
  };
  fixture.stackMounts = 0;
  fixture.stackUnmounts = 0;
  fixture.dobInput = null;
  fixture.continueDisabled = null;
});

describe("root age gate navigator lifecycle", () => {
  it("keeps the Stack mounted while age status loads and shows the required DOB step", async () => {
    const renderer = await renderTree(createElement(RootLayout));
    expect(fixture.stackMounts).toBe(1);

    fixture.authState = "authenticated";
    fixture.user = { id: 5, name: "Matt" };
    await rerender(renderer, createElement(RootLayout));
    expect(allText(renderer)).toContain("Bringing your world together");

    fixture.ageStatus = {
      isLoading: false,
      isError: false,
      error: null,
      data: { state: "required" },
      refetch: vi.fn(),
    };
    await rerender(renderer, createElement(RootLayout));
    expect(allText(renderer)).toContain("What's your date of birth?");
    expect(allText(renderer)).not.toContain("Protected route content");
    expect(fixture.stackMounts).toBe(1);
    expect(fixture.stackUnmounts).toBe(0);

    fixture.ageStatus = {
      isLoading: false,
      isError: false,
      error: null,
      data: { state: "accepted", band: "adult" },
      refetch: vi.fn(),
    };
    await rerender(renderer, createElement(RootLayout));
    expect(allText(renderer)).toContain("Protected route content");
    expect(fixture.stackMounts).toBe(1);
    expect(fixture.stackUnmounts).toBe(0);
  });

  it("lets a number-pad user type a date of birth without a hyphen key", async () => {
    fixture.authState = "authenticated";
    fixture.user = { id: 5, name: "Matt" };
    fixture.ageStatus = {
      isLoading: false,
      isError: false,
      error: null,
      data: { state: "required" },
      refetch: vi.fn(),
    };
    await renderTree(createElement(RootLayout));
    expect(fixture.dobInput?.inputMode).toBe("numeric");
    expect(fixture.continueDisabled).toBe(true);

    for (const digit of "20080521") {
      const input = fixture.dobInput!;
      await act(async () => {
        input.onChangeText(input.value + digit);
      });
    }

    expect(fixture.dobInput?.value).toBe("2008-05-21");
    expect(fixture.continueDisabled).toBe(false);
  });
});

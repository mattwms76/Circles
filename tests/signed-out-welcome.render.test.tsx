import { beforeEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { allText, byProp, press, renderTree } from "./helpers/render-tree";

const screen = vi.hoisted(() => ({ width: 393 }));

vi.mock("react-native", () => ({
  ScrollView: "ScrollView",
  View: "View",
  useWindowDimensions: () => ({ width: screen.width, height: 852 }),
}));

vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 12, bottom: 20, left: 0, right: 0 }),
}));

vi.mock("../components/circles-ui", async () => {
  const React = await import("react");
  return {
    Button: ({
      title,
      accessibilityLabel,
      onPress,
      secondary,
    }: {
      title: string;
      accessibilityLabel?: string;
      onPress: () => void;
      secondary?: boolean;
    }) =>
      React.createElement(
        "Pressable",
        { accessibilityLabel: accessibilityLabel ?? title, onPress, secondary },
        React.createElement("Text", null, title),
      ),
    C: {
      action: "#A53728",
      bg: "#F9F8F5",
      coral: "#ED604A",
      muted: "#4D5948",
      paper: "#FFFFFF",
      sage: "#E9EEE5",
      secondary: "#4D5948",
      soft: "#FFF0EB",
    },
    Heading: ({ children, ...rest }: { children?: React.ReactNode }) =>
      React.createElement(
        "Text",
        { ...rest, accessibilityRole: "header" },
        children,
      ),
    Icon: "Icon",
    s: { card: {}, row: {} },
    T: ({ children, ...rest }: { children?: React.ReactNode }) =>
      React.createElement("Text", rest, children),
    Wordmark: () => React.createElement("Wordmark"),
  };
});

const { SignedOutWelcome, welcomePrivacyCopy } =
  await import("../components/signed-out-welcome");

beforeEach(() => {
  screen.width = 393;
});

describe("signed-out welcome", () => {
  it("brands the gate and explains what a circle is", async () => {
    const renderer = await renderTree(
      createElement(SignedOutWelcome, { onSignIn: vi.fn() }),
    );
    expect(renderer.root.findAllByType("Wordmark" as never)).toHaveLength(1);
    const text = allText(renderer);
    expect(text).toContain("LESS SCROLLING. MORE BELONGING.");
    expect(text).toContain("A circle is a small group");
    expect(text).toContain("THIS WEEK’S PROMPT");
    expect(text).toContain(welcomePrivacyCopy());

    const headers = byProp(renderer, "accessibilityRole", "header");
    expect(headers).toHaveLength(1);
    expect(headers[0].props["level"]).toBe(1);
  });

  it("opens sign-in from both the primary and the join actions", async () => {
    const onSignIn = vi.fn();
    const renderer = await renderTree(
      createElement(SignedOutWelcome, { onSignIn }),
    );
    const signIn = byProp(renderer, "accessibilityLabel", "Sign in")[0];
    expect(signIn.props.secondary).toBeFalsy();
    await press(signIn);
    await press(
      byProp(
        renderer,
        "accessibilityLabel",
        "Join Circles, create your account",
      )[0],
    );
    expect(onSignIn).toHaveBeenCalledTimes(2);
  });

  it("announces the example circle as one illustrative image, not live content", async () => {
    const renderer = await renderTree(
      createElement(SignedOutWelcome, { onSignIn: vi.fn() }),
    );
    const example = byProp(renderer, "accessibilityRole", "image").find(
      (node) =>
        String(node.props.accessibilityLabel).startsWith("Example circle"),
    );
    expect(example?.props.accessible).toBe(true);
  });

  it("places copy and the example side by side on desktop and stacks them on phones", async () => {
    const layoutDirection = async (width: number) => {
      screen.width = width;
      const renderer = await renderTree(
        createElement(SignedOutWelcome, { onSignIn: vi.fn() }),
      );
      const scroll = renderer.root.findByType("ScrollView" as never);
      const layout = scroll.children[0];
      if (typeof layout === "string") throw new Error("Missing layout");
      return (layout.props.style as { flexDirection: string }).flexDirection;
    };
    expect(await layoutDirection(1440)).toBe("row");
    expect(await layoutDirection(393)).toBe("column");
    expect(await layoutDirection(320)).toBe("column");
  });
});

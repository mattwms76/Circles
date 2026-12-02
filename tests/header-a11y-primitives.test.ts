import { describe, expect, it, vi } from "vitest";
import { readLocalizedSource } from "./helpers/localized-source";
vi.mock("react-native", () => ({
  Platform: { OS: "web" },
  Appearance: { getColorScheme: () => "light" },
  ActivityIndicator: "ActivityIndicator",
  Pressable: "Pressable",
  Text: "Text",
  TextInput: "TextInput",
  View: "View",
  StyleSheet: {
    create: <T>(value: T) => value,
    flatten: (value: unknown) => value,
  },
}));
vi.mock("@/components/media-image", () => ({ Image: "Image" }));
vi.mock("@expo/vector-icons", () => ({ Ionicons: "Ionicons" }));
vi.mock("react-native-svg", () => ({ default: "Svg", Circle: "SvgCircle" }));
vi.mock("@/components/live-avatar-ring", () => ({
  LiveAvatarRing: "LiveAvatarRing",
}));
vi.mock(
  "@/lib/ui-accessibility",
  async () => import("../lib/ui-accessibility"),
);
const { Avatar, Icon } = await import("../components/circles-ui");
const { ShellBackControlContext, useShellOwnsBackControl } =
  await import("../hooks/use-shell-back-control");

describe("decorative icon glyphs stay out of accessible names", () => {
  it("hides the icon-font glyph from every assistive technology", () => {
    const icon = Icon({ name: "search" });
    expect(icon.props["aria-hidden"]).toBe(true);
    expect(icon.props.accessible).toBe(false);
    expect(icon.props.importantForAccessibility).toBe("no-hide-descendants");
    expect(icon.props.accessibilityElementsHidden).toBe(true);
  });
});

describe("Avatar is either named or hidden, never an unlabelled image", () => {
  it("is decorative by default because the name is adjacent", () => {
    const avatar = Avatar({ name: "Ana" });
    expect(avatar.props.accessible).toBe(false);
    expect(avatar.props.accessibilityLabel).toBeUndefined();
    expect(avatar.props["aria-hidden"]).toBe(true);
    expect(avatar.props.importantForAccessibility).toBe("no-hide-descendants");
  });
  it("is one named image when labelled", () => {
    const avatar = Avatar({ name: "Ana", labelled: true });
    expect(avatar.props.accessible).toBe(true);
    expect(avatar.props.accessibilityRole).toBe("image");
    expect(avatar.props.accessibilityLabel).toBe("Ana");
    expect(avatar.props["aria-hidden"]).toBeUndefined();
  });
  it("prefers an explicit label", () => {
    const avatar = Avatar({ name: "Ana", accessibilityLabel: "Ana, live" });
    expect(avatar.props.accessibilityLabel).toBe("Ana, live");
  });
});

describe("exactly one back control on narrow pushed screens", () => {
  const read = (path: string) => readLocalizedSource(path, "utf8");
  it.each([
    "components/chat-screen/chat-header.tsx",
    "components/circle-screen/circle-top-bar.tsx",
    "components/profile-screen.tsx",
    "app/updates/preferences.tsx",
    "components/moderation-workspace/moderation-header.tsx",
  ])("%s defers its in-page back to the shell", (file) => {
    const source = read(file);
    expect(source).toContain("<InPageBackControl>");
  });
  it("drops the duplicate bottom Back to Updates button", () => {
    const source = read("app/updates/preferences.tsx");
    expect(source.match(/Back to Updates/g)).toHaveLength(1);
    expect(source).not.toMatch(/<Button\b/);
  });
});

describe("shell back ownership is scoped to AppShell content", () => {
  it("defaults to false so screens outside a narrow shell keep their own back", () => {
    expect(ShellBackControlContext).toBeDefined();
    expect(typeof useShellOwnsBackControl).toBe("function");
    expect(
      (ShellBackControlContext as unknown as { _currentValue: boolean })
        ._currentValue,
    ).toBe(false);
  });
  it("AppShell provides the narrow pushed-route decision to its content", () => {
    const source = readLocalizedSource("components/app-shell.tsx", "utf8");
    expect(source).toContain(
      "<ShellBackControlContext.Provider value={showShellBack}>",
    );
    expect(source).toContain(
      "const showShellBack = !wide && needsShellBackControl(path);",
    );
  });
});

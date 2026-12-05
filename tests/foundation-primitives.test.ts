import { describe, expect, it, vi } from "vitest";
function flatten(value: unknown): Record<string, unknown> {
  return Array.isArray(value)
    ? Object.assign({}, ...value.map(flatten))
    : value && typeof value === "object"
      ? (value as Record<string, unknown>)
      : {};
}
// Plain-function prop inspection has no React dispatcher. Stateful focus behavior
// is tested separately with mounted real hooks and actual RN Web browser controls.
vi.mock("react", async (original) => {
  const actual = await original<typeof import("react")>();
  return {
    ...actual,
    useState: <T>(initial: T | (() => T)) => [
      typeof initial === "function" ? (initial as () => T)() : initial,
      vi.fn(),
    ],
  };
});

vi.mock("react-native", () => ({
  Platform: { OS: "ios" },
  Appearance: { getColorScheme: () => "light" },
  ActivityIndicator: "ActivityIndicator",
  Pressable: "Pressable",
  Text: "Text",
  TextInput: "TextInput",
  View: "View",
  StyleSheet: { create: <T>(value: T) => value, flatten },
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
const { T, TYPE, Heading, Wordmark, Button, Avatar } =
  await import("../components/circles-ui");
describe("actual shared primitive props (mocked native primitives, not device evidence)", () => {
  it.each([
    [12, 18],
    [13, 20],
    [14, 21],
    [16, 24],
    [18, 25],
    [20, 28],
    [24, 33],
  ])("derives T %ipx leading as %ipx", (fontSize, lineHeight) => {
    const text = T({ style: { fontSize }, children: "Wrapped copy" });
    expect(flatten(text.props.style)).toMatchObject({ fontSize, lineHeight });
  });
  it("applies a TYPE role before explicit style and keeps accessible floors", () => {
    expect(flatten(T({ variant: "caption" }).props.style)).toMatchObject(
      TYPE.caption,
    );
    expect(
      flatten(T({ style: { fontSize: 7, lineHeight: 10 } }).props.style),
    ).toMatchObject({ fontSize: 12, lineHeight: 17 });
    expect(
      flatten(
        T({ variant: "cardTitle", style: { fontWeight: "800" } }).props.style,
      ),
    ).toMatchObject({ fontSize: 18, lineHeight: 25, fontWeight: "800" });
    expect(
      Heading({ variant: "sectionTitle", level: 2, children: "Section" }).props,
    ).toMatchObject({
      variant: "sectionTitle",
      accessibilityRole: "header",
      "aria-level": 2,
    });
  });
  it("retains default branding and provides the exact compact geometry", () => {
    const normal = Wordmark();
    const compact = Wordmark({ compact: true });
    expect(flatten(normal.props.style).gap).toBe(8);
    expect(normal.props.children[0].props.size).toBe(35);
    expect(compact.props.children[0].props.size).toBe(28);
    expect(flatten(compact.props.style).gap).toBe(6);
    expect(compact.props.children[1].props.style).toMatchObject({
      fontSize: 24,
      lineHeight: 33,
    });
    expect(
      compact.props.children[1].props.children[1].props.style,
    ).toMatchObject({ fontSize: 26, lineHeight: 36 });
  });
  it("centres a fully wrapped Button title without clamping or shrinking its touch floor", () => {
    const title =
      "Verify existing Circles account with a deliberately long complete label";
    const button = Button({ title, onPress: vi.fn() });
    const text = button.props.children.props.children[2];
    expect(text.props.children).toBe(title);
    expect(text.props.style).toMatchObject({
      textAlign: "center",
      flexShrink: 1,
    });
    expect(text.props.numberOfLines).toBeUndefined();
    expect(flatten(button.props.style({ pressed: false })).minHeight).toBe(48);
  });
  it("keeps exact avatar frame dimensions while forwarding live identity and real image size", () => {
    const avatar = Avatar({
      name: "Ari",
      size: 30,
      ring: true,
      live: true,
      accessibilityLabel: "Ari, Live now",
    });
    expect(avatar.props.accessibilityLabel).toBe("Ari, Live now");
    expect(avatar.props.accessible).toBe(true);
    expect(avatar.props.style).toMatchObject({ width: 38, height: 38 });
    expect(avatar.props.children[1].props.avatarSize).toBe(30);
  });
});

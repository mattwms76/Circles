import { isValidElement, type ReactElement, type ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
const runtime = vi.hoisted(() => ({
  width: 1280,
  insets: { top: 24, left: 47, right: 13, bottom: 34 },
  maintenance: true,
}));
vi.mock("react-native", () => ({
  View: "View",
  useWindowDimensions: () => ({ width: runtime.width }),
}));
vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => runtime.insets,
  SafeAreaInsetsContext: { Provider: "InsetsProvider" },
}));
vi.mock("@/lib/trpc", () => ({
  trpc: {
    platform: {
      status: {
        useQuery: () => ({
          data: {
            integration: "active",
            feature_readiness: true,
            settings: { maintenanceMode: runtime.maintenance },
          },
          isError: false,
        }),
      },
    },
  },
}));
vi.mock("@/components/circles-ui", () => ({
  C: { soft: "soft", border: "border", secondary: "secondary" },
  T: "T",
}));
const { PlatformMaintenanceNotice } =
  await import("../components/platform-maintenance-notice");
type Node = ReactElement<{
  children?: ReactNode;
  testID?: string;
  style?: unknown;
  value?: unknown;
}>;
function nodes(value: ReactNode): Node[] {
  if (Array.isArray(value)) return value.flatMap(nodes);
  if (!isValidElement<Node["props"]>(value)) return [];
  return [value, ...nodes(value.props.children)];
}
function find(value: ReactNode, id: string) {
  const node = nodes(value).find((n) => n.props.testID === id);
  if (!node) throw new Error(`Missing ${id}`);
  return node;
}
const flatten = (value: unknown): Record<string, unknown> =>
  Array.isArray(value)
    ? Object.assign({}, ...value.map(flatten))
    : value && typeof value === "object"
      ? (value as Record<string, unknown>)
      : {};
beforeEach(() => {
  runtime.width = 1280;
  runtime.insets = { top: 24, left: 47, right: 13, bottom: 34 };
  runtime.maintenance = true;
});
describe("maintenance synthetic inset props (source-only, not notch/device proof)", () => {
  it.each([
    [320, 16],
    [390, 20],
    [1280, 32],
    [1600, 32],
  ])("uses the centered header gutter at %i", (width, gutter) => {
    runtime.width = width;
    runtime.insets = { top: 0, left: 0, right: 0, bottom: 0 };
    const frame = PlatformMaintenanceNotice({ children: "route" });
    expect(
      flatten(find(frame, "platform-maintenance-copy").props.style),
    ).toMatchObject({
      maxWidth: 1270,
      alignSelf: "center",
      paddingHorizontal: gutter,
    });
  });
  it("owns the top exactly once and each surface's asymmetric lateral edges once", () => {
    const frame = PlatformMaintenanceNotice({ children: "route" });
    expect(
      flatten(find(frame, "platform-maintenance-frame").props.style),
    ).toMatchObject({ paddingTop: 24 });
    expect(
      flatten(find(frame, "platform-maintenance-frame").props.style),
    ).not.toHaveProperty("paddingLeft");
    expect(
      flatten(find(frame, "platform-maintenance-banner").props.style),
    ).toMatchObject({ paddingLeft: 47, paddingRight: 13, paddingVertical: 10 });
    const provider = nodes(frame).find((n) => n.type === "InsetsProvider");
    expect(provider?.props.value).toEqual({
      top: 0,
      left: 47,
      right: 13,
      bottom: 34,
    });
    expect(provider?.props.children).toBe("route");
  });
  it("keeps the same route/provider position when maintenance changes and restores insets", () => {
    const active = PlatformMaintenanceNotice({
      children: "current-live-session",
    });
    runtime.maintenance = false;
    const inactive = PlatformMaintenanceNotice({
      children: "current-live-session",
    });
    expect(active?.type).toBe(inactive?.type);
    expect(active?.props.children[1].type).toBe(
      inactive?.props.children[1].type,
    );
    expect(inactive?.props.children[1].props.value).toEqual(runtime.insets);
    expect(inactive?.props.children[1].props.children).toBe(
      "current-live-session",
    );
  });
});

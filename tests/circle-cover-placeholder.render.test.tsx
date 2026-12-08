import { describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { CircleCard } from "../components/circle-card";

// The card is a screen-layer component; host components are strings so the markup is inspectable.
vi.mock("react-native", () => ({
  Pressable: "Pressable",
  StyleSheet: { create: (s: Record<string, unknown>) => s },
  Text: "Text",
  useWindowDimensions: () => ({ width: 390, height: 844, fontScale: 1 }),
  View: "View",
}));
vi.mock("expo-router", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/hooks/circles-context", () => ({
  useCircles: () => ({ user: null, requireAuth: (fn?: () => void) => fn?.() }),
}));
vi.mock("@/components/media-image", () => ({
  Image: ({ source }: { source?: { uri?: string } }) =>
    createElement("img", { src: source?.uri ?? "" }),
}));
vi.mock("@/components/circles-ui", () => ({
  Avatar: "Avatar",
  Button: "Button",
  C: {
    muted: "#999",
    secondary: "#666",
    soft: "#F1F2EB",
    ink: "#242825",
    onInk: "#fff",
    coral: "#ED604A",
  },
  Icon: "Icon",
  s: new Proxy({}, { get: (_t, k) => k }),
  T: ({
    children,
    style,
  }: {
    children?: unknown;
    style?:
      Record<string, unknown> | (Record<string, unknown> | false | null)[];
  }) => {
    const flat = Array.isArray(style)
      ? Object.assign({}, ...style.filter(Boolean))
      : style;
    return createElement(
      "Text",
      flat?.color ? { style: { color: flat.color } } : null,
      children as never,
    );
  },
}));
vi.mock("../hooks/server/use-circle-card-instance-data", () => ({
  useCircleCardInstanceData: () => ({
    join: { isPending: false, mutate: vi.fn() },
    pendingJoinScope: null,
    joinError: null,
    notify: vi.fn(),
  }),
}));

const base = {
  id: 7,
  name: "Weekend Runners",
  description: "Easy pace, long coffee.",
  category: "Sport",
  image: "",
  color: "#3E6B4F",
  memberCount: 12,
  ownerId: 1,
  privacy: "public" as const,
};

describe("circle cover placeholder", () => {
  it("renders the circle colour and initial when there is no cover", () => {
    const html = renderToStaticMarkup(
      createElement(CircleCard, { circle: base }),
    );
    // No empty image element.
    expect(html).not.toContain("<img");
    // The deliberate placeholder is present.
    expect(html).toContain("background-color:#3E6B4F");
    expect(html).toContain(">W<");
  });

  it("uses dark ink on a light cover-less fill", () => {
    const html = renderToStaticMarkup(
      createElement(CircleCard, {
        circle: { ...base, color: "#FFF0EB" },
      }),
    );
    expect(html).toContain("color:#242825");
    expect(html).not.toContain("color:#fff");
  });

  it("still renders a real cover image when one is set", () => {
    const html = renderToStaticMarkup(
      createElement(CircleCard, {
        circle: { ...base, image: "https://example.test/cover.jpg" },
      }),
    );
    expect(html).toContain("https://example.test/cover.jpg");
    expect(html).not.toContain("background-color:#3E6B4F");
  });
});

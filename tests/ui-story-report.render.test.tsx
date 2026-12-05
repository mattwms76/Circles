import { createElement } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  byType,
  byProp,
  renderTree,
  press,
  rerender,
  flush,
} from "./helpers/render-tree";
import { REPORT_REASONS } from "../shared/safety-reasons";
import type { StoriesAuthorPage } from "../shared/stories";
const fixture = vi.hoisted(() => ({
  current: true,
  report: vi.fn(async () => undefined),
  navigate: vi.fn(),
  close: vi.fn(),
  watch: vi.fn(),
  del: vi.fn(),
}));
vi.mock("react-native", () => ({
  View: "View",
  Text: "Text",
  ScrollView: "ScrollView",
  Pressable: "Pressable",
  ActivityIndicator: "ActivityIndicator",
  Platform: { OS: "web" },
  Alert: { alert: vi.fn() },
  AppState: {
    currentState: "active",
    addEventListener: () => ({ remove: vi.fn() }),
  },
  StyleSheet: { create: (v: unknown) => v },
}));
vi.mock("expo-router", () => ({
  useNavigation: () => ({ addListener: () => vi.fn() }),
}));
vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0 }),
}));
vi.mock("@/components/user-avatar", () => ({ UserAvatar: "UserAvatar" }));
vi.mock("@/components/media-image", () => ({ Image: "Image" }));
vi.mock("../components/stories-viewer-video", () => ({
  StoryVideoMedia: "StoryVideoMedia",
}));
vi.mock("@/components/circles-ui", () => ({
  Button: "Button",
  T: "T",
  C: { muted: "#444" },
}));
vi.mock("@/components/safety-actions", () => ({ confirmAction: vi.fn() }));
vi.mock("@/components/action-menu", () => ({ ActionMenu: "ActionMenu" }));
vi.mock("@/hooks/circles-context", () => ({
  useCircles: () => ({ user: { id: 7 } }),
}));
vi.mock("@/lib/trpc", () => ({ trpc: {} }));
const { StoryPlayback } = await import("../components/stories-viewer-playback");
const page: StoriesAuthorPage = {
  viewerId: 7,
  author: { id: 8, name: "Story author", handle: "story", avatar: null },
  serverTime: "2026-12-01T12:00:00.000Z",
  items: [
    {
      id: 41,
      authorId: 8,
      circleId: null,
      text: "Story",
      media: null,
      mediaType: "text",
      watched: true,
      createdAt: "2026-12-01T11:00:00.000Z",
      expiresAt: "2026-12-02T11:00:00.000Z",
    },
  ],
};
const props = () => ({
  story: page.items[0],
  page,
  active: page.items,
  clock: {
    serverMs: Date.parse(page.serverTime),
    monotonicMs: performance.now(),
  },
  viewerId: 7,
  canPrevious: false,
  canPreviousAuthor: false,
  canNextAuthor: false,
  railError: false,
  onRetryRail: vi.fn(),
  onNavigate: fixture.navigate,
  onClose: fixture.close,
  onWatch: fixture.watch,
  onDelete: fixture.del,
  onReport: fixture.report,
  isCurrent: () => fixture.current,
});
beforeEach(() => {
  vi.clearAllMocks();
  fixture.current = true;
  fixture.report.mockResolvedValue(undefined);
});
describe("Story viewer reporting", () => {
  it("reports the currently mounted authorized Story with a shared selected reason and pauses navigation while choosing", async () => {
    const tree = await renderTree(createElement(StoryPlayback, props()));
    await press(byProp(tree, "accessibilityLabel", "Report this story")[0]);
    expect(fixture.report).not.toHaveBeenCalled();
    expect(
      byProp(tree, "accessibilityLabel", "Next story")[0].props.disabled,
    ).toBe(true);
    for (const reason of REPORT_REASONS)
      expect(
        byType(tree, "Button", (n) => n.props.title === reason),
      ).toHaveLength(1);
    await press(
      byType(tree, "Button", (n) => n.props.title === REPORT_REASONS[1])[0],
    );
    expect(fixture.report).toHaveBeenCalledWith(41, REPORT_REASONS[1]);
    expect(
      byProp(tree, "accessibilityLabel", "Report this story")[0].props.disabled,
    ).toBe(true);
    await rerender(tree, createElement("Gone"));
  });
  it("Cancel never writes and author playback keeps Delete rather than Report", async () => {
    const tree = await renderTree(createElement(StoryPlayback, props()));
    await press(byProp(tree, "accessibilityLabel", "Report this story")[0]);
    await press(byType(tree, "Button", (n) => n.props.title === "Cancel")[0]);
    expect(fixture.report).not.toHaveBeenCalled();
    expect(
      byProp(tree, "accessibilityLabel", "Next story")[0].props.disabled,
    ).toBe(false);
    await rerender(
      tree,
      createElement(StoryPlayback, { ...props(), viewerId: 8 }),
    );
    expect(
      byProp(tree, "accessibilityLabel", "Report this story"),
    ).toHaveLength(0);
    expect(
      byProp(tree, "accessibilityLabel", "Delete your story"),
    ).toHaveLength(1);
    await rerender(tree, createElement("Gone"));
  });
  it("keeps failed report choices for retry and suppresses late completion after scope loss", async () => {
    fixture.report.mockRejectedValueOnce(new Error("synthetic network"));
    const tree = await renderTree(createElement(StoryPlayback, props()));
    await press(byProp(tree, "accessibilityLabel", "Report this story")[0]);
    await press(
      byType(tree, "Button", (n) => n.props.title === REPORT_REASONS[0])[0],
    );
    expect(
      byType(tree, "Button", (n) => n.props.title === REPORT_REASONS[0]),
    ).toHaveLength(1);
    let settle!: () => void;
    fixture.report.mockImplementation(
      () =>
        new Promise((resolve) => {
          settle = () => resolve(undefined);
        }),
    );
    byType(
      tree,
      "Button",
      (n) => n.props.title === REPORT_REASONS[0],
    )[0].props.onPress();
    await flush();
    fixture.current = false;
    await rerender(tree, createElement("Gone"));
    settle();
    await flush();
    expect(fixture.navigate).not.toHaveBeenCalled();
    expect(fixture.close).not.toHaveBeenCalled();
  });
});

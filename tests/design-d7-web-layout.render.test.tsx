import { createElement, type ComponentProps } from "react";
import TestRenderer, { act, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createTranscriptAnchor } from "../lib/transcript-anchor";
import "./helpers/render-tree";

vi.mock("react-native", () => ({
  Platform: { OS: "web" },
  View: "View",
  ScrollView: "ScrollView",
  Pressable: "Pressable",
}));
vi.mock("../components/media-image", () => ({ Image: "Image" }));
vi.mock("../components/user-avatar", () => ({ UserAvatar: "UserAvatar" }));
vi.mock("../hooks/server/use-content-manager-authority", () => ({
  useContentManagerAuthority: () => false,
}));
vi.mock("../components/report-controls", () => ({
  ContentActionsMenu: "Menu",
}));
vi.mock("../components/action-menu", () => ({ MoreButton: "MoreButton" }));
vi.mock("../components/chat-media-parts", () => ({
  ChatVideo: "Video",
  webLongTextWrap: {},
}));
vi.mock("../components/status-message", () => ({
  StatusMessage: "StatusMessage",
}));
vi.mock("../components/circles-ui", () => ({
  ago: () => "now",
  C: {},
  Empty: "Empty",
  Icon: "Icon",
  T: "T",
  s: { row: {}, eyebrow: {} },
}));
const { ChatThread } = await import("../components/chat-screen/chat-thread");
let tree: ReactTestRenderer | null = null;
afterEach(async () => {
  if (tree) await act(async () => tree!.unmount());
  tree = null;
});

describe("D7 queued RN Web row layout reconciliation (actual component, synthetic DOM/host geometry; not browser/native proof)", () => {
  it.each([true, false])(
    "uses current measured row geometry when available=%s and preserves native fallback",
    async (geometryAvailable) => {
      const anchor = createTranscriptAnchor();
      const layouts = new Map([
        [100, { y: 0, height: 100 }],
        [101, { y: 120, height: 100 }],
      ]);
      const node = {
        scrollTop: 0,
        getBoundingClientRect: () => ({ top: 0, bottom: 100, height: 100 }),
      };
      const view = {
        getScrollableNode: () => (geometryAvailable ? node : undefined),
        getInnerViewNode: () => undefined,
        scrollToEnd: vi.fn(),
        scrollTo: vi.fn(({ y }: { y: number }) => {
          node.scrollTop = y;
        }),
      };
      const rows = [100, 101].map((id) => ({
        id,
        author: { id: 9121, name: "Synthetic" },
        text: `Message ${id}`,
        createdAt: "2026-12-05T10:00:00Z",
        media: null,
        read: false,
      }));
      const props = {
        user: { id: 9101 },
        authorizedConversation: { id: 9301, kind: "direct", name: "Synthetic" },
        chatMediaWidth: 160,
        hasOlderPageError: false,
        isFetchingEarlierMessages: false,
        loadEarlierMessages: vi.fn(),
        loadedMessages: rows,
        messages: { data: { pages: [{ items: rows }] }, refetch: vi.fn() },
        scroll: { current: view },
        transcriptAnchor: { current: anchor },
      } as unknown as ComponentProps<typeof ChatThread>;
      await act(async () => {
        tree = TestRenderer.create(createElement(ChatThread, props), {
          createNodeMock: (element) =>
            element.type === "ScrollView" ? view : null,
        });
      });
      const messages = tree!.root.findAll(
        (element) =>
          typeof element.type === "function" &&
          element.type.name === "ChatMessage",
      );
      const attachHostRows = () => {
        for (const message of messages) {
          const { message: data, messageRef } = message.props as {
            message: { id: number };
            messageRef: (node: unknown) => void;
          };
          messageRef({
            getBoundingClientRect: () => {
              const layout = layouts.get(data.id)!;
              const top = layout.y - node.scrollTop;
              return {
                top,
                bottom: top + layout.height,
                height: layout.height,
              };
            },
          });
        }
      };
      attachHostRows();
      await act(async () => {
        anchor.onViewportLayout(100, view);
        anchor.onContentSizeChange(500, 1, view);
        anchor.onMessageLayout(100, 0, 100, view);
        anchor.onMessageLayout(101, 120, 100, view);
        node.scrollTop = 160;
        anchor.onScroll(160, 100, { id: 101, y: 120, height: 100 });
      });
      // Plain-string test hosts have null refs after the away-state rerender;
      // restore the same explicit geometry doubles, as actual DOM refs do.
      attachHostRows();
      layouts.set(100, { y: 0, height: 180 });
      layouts.set(101, { y: 200, height: 100 });
      const first = messages[0].props as { onLayout: (event: unknown) => void };
      const second = messages[1].props as {
        onLayout: (event: unknown) => void;
      };
      await act(async () => {
        first.onLayout({ nativeEvent: { layout: { y: 0, height: 140 } } });
        // A queued payload is stale on web; native/unmeasured fallback receives its current payload.
        second.onLayout({
          nativeEvent: {
            layout: { y: geometryAvailable ? 160 : 200, height: 100 },
          },
        });
      });
      expect(node.scrollTop).toBe(240);
      expect(layouts.get(101)!.y - node.scrollTop).toBe(-40);
      expect(anchor.position().away).toBe(true);
    },
  );
});

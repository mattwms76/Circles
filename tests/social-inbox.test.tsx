import {
  Children,
  isValidElement,
  type ReactElement,
  type ReactNode,
} from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Conversation } from "../shared/social";
import type { InboxCursor, InboxPage } from "../shared/inbox-pagination";
import MessagesScreen from "../app/(tabs)/messages";

// Screens call useLocale() to re-render on a language change; this harness calls
// them as plain functions, so read the active locale without a React dispatcher.
vi.mock("../lib/i18n/use-locale", async () => ({
  useLocale: (await import("../lib/i18n")).getLocale,
}));

const state = vi.hoisted(() => ({ values: [] as unknown[], index: 0 }));
const scene = vi.hoisted(() => ({
  user: { id: 7 } as { id: number } | null,
  authState: "authenticated",
  data: { items: [], nextCursor: null } as InboxPage,
  error: null as Error | null,
  input: null as unknown,
  options: null as unknown,
  push: vi.fn(),
  refetch: vi.fn(),
}));
vi.mock("@/components/message-requests", () => ({
  MessageRequests: () => null,
}));
vi.mock("react", async (original) => ({
  ...(await original<typeof import("react")>()),
  useState<T>(initial: T) {
    const index = state.index++;
    if (!(index in state.values)) state.values[index] = initial;
    return [
      state.values[index],
      (next: T) => {
        state.values[index] = next;
      },
    ];
  },
}));
vi.mock("react-native", () => ({
  Pressable: "Pressable",
  TextInput: "TextInput",
  View: "View",
}));
vi.mock("expo-router", () => ({ useRouter: () => ({ push: scene.push }) }));
vi.mock("@/lib/trpc", () => ({
  trpc: {
    social: {
      conversationsPage: {
        useQuery(input: unknown, options: unknown) {
          scene.input = input;
          scene.options = options;
          return {
            data: scene.data,
            error: scene.error,
            isLoading: false,
            refetch: scene.refetch,
          };
        },
      },
    },
  },
}));
vi.mock("@/hooks/circles-context", () => ({
  useCircles: () => ({
    user: scene.user,
    authState: scene.authState,
    refresh: vi.fn(),
    showLogin: vi.fn(),
  }),
}));
vi.mock("@/components/app-shell", () => ({ AppShell: "AppShell" }));
vi.mock("@/components/status-message", () => ({
  StatusMessage: "StatusMessage",
}));
vi.mock(
  "@/lib/batch2-message-accessibility",
  async () => await import("../lib/batch2-message-accessibility"),
);
vi.mock(
  "@/lib/messaging-state",
  async () => await import("../lib/messaging-state"),
);
vi.mock("@/components/circles-ui", () => ({
  Heading: "Heading",
  ago: () => "now",
  Avatar: "Avatar",
  Empty: "Empty",
  Icon: "Icon",
  IconButton: "IconButton",
  Loading: "Loading",
  Pill: "Pill",
  T: "T",
  C: {},
  s: { row: {}, between: {}, eyebrow: {}, title: {} },
}));
function render() {
  state.index = 0;
  return MessagesScreen();
}
function find(
  node: ReactNode,
  type: string,
): ReactElement<Record<string, unknown>>[] {
  const result: ReactElement<Record<string, unknown>>[] = [];
  Children.forEach(node, (child) => {
    if (!isValidElement<Record<string, unknown>>(child)) return;
    if (child.type === type) result.push(child);
    result.push(...find(child.props.children as ReactNode, type));
  });
  return result;
}
function click(node: ReactNode, type: string, title: string) {
  const control = find(node, type).find(
    (element) =>
      element.props.title === title || element.props.action === title,
  );
  expect(control, `Expected ${title} continuation control`).toBeDefined();
  (control!.props.onPress as (() => void) | undefined)?.();
  (control!.props.onAction as (() => void) | undefined)?.();
}
const cursor: InboxCursor = {
  snapshot: "10:20:12,15",
  messageCeiling: 100,
  conversationCeiling: 30,
  activityId: 70,
  id: 20,
  scope: "a".repeat(64),
};
function row(id: number): Conversation {
  return {
    id,
    name: `Thread ${id}`,
    kind: "direct",
    circleId: null,
    avatar: "",
    lastMessage: "Hello",
    unread: 0,
    updatedAt: "2026-01-01T00:00:00Z",
  };
}
beforeEach(() => {
  state.values = [];
  state.index = 0;
  scene.user = { id: 7 };
  scene.authState = "authenticated";
  scene.error = null;
  scene.data = { items: [row(30)], nextCursor: cursor };
  scene.push.mockReset();
});
describe("remediation11 mounted inbox contract (synthetic React hook host)", () => {
  it("loads older pages explicitly and polls only the visible newest page", () => {
    const newest = render();
    expect(scene.input).toMatchObject({ viewerScope: 7, limit: 20 });
    expect(scene.options).toMatchObject({
      enabled: true,
      refetchInterval: 3000,
    });
    click(newest, "Pill", "Older conversations");
    scene.data = { items: [row(19)], nextCursor: { ...cursor, id: 10 } };
    const older = render();
    expect(scene.input).toMatchObject({ cursor });
    expect(scene.options).toMatchObject({ refetchInterval: false });
    expect(find(older, "Pressable")).toHaveLength(1);
    (find(older, "Pressable")[0].props.onPress as () => void)();
    expect(scene.push).toHaveBeenCalledWith("/chat/19");
    click(older, "Pill", "Previous page");
    render();
    expect(scene.input).toMatchObject({ cursor: undefined });
    expect(scene.options).toMatchObject({ refetchInterval: 3000 });
  });
  it("new filter, search or actor invalidates the old continuation without borrowing its history", () => {
    click(render(), "Pill", "Older conversations");
    const older = render();
    click(older, "Pill", "Circles");
    render();
    expect(scene.input).toMatchObject({ cursor: undefined, kind: "circle" });
    click(render(), "Pill", "Older conversations");
    const beforeSearch = render();
    (
      find(beforeSearch, "TextInput")[0].props.onChangeText as (
        value: string,
      ) => void
    )("search");
    render();
    expect(scene.input).toMatchObject({ cursor: undefined, search: "search" });
    click(render(), "Pill", "Older conversations");
    scene.user = { id: 8 };
    render();
    expect(scene.input).toMatchObject({ viewerScope: 8, cursor: undefined });
  });
  it("empty historical pages retain continuation and do not declare the whole inbox empty", () => {
    click(render(), "Pill", "Older conversations");
    scene.data = { items: [], nextCursor: { ...cursor, id: 10 } };
    const empty = render();
    expect(find(empty, "Empty")[0].props.title).toBe(
      "No accessible conversations on this page.",
    );
    expect(
      find(empty, "Pill").some(
        (control) => control.props.title === "Older conversations",
      ),
    ).toBe(true);
    click(empty, "Empty", "Newest conversations");
    render();
    expect(scene.input).toMatchObject({ cursor: undefined });
  });
  it("authority/query failure and guest transition hide retained rows and continuation actions", () => {
    scene.error = Object.assign(new Error("FORBIDDEN"), {
      code: "FORBIDDEN",
    });
    const denied = render();
    expect(find(denied, "Pressable")).toHaveLength(0);
    expect(
      find(denied, "Pill").some(
        (control) => control.props.title === "Older conversations",
      ),
    ).toBe(false);
    scene.error = null;
    scene.authState = "guest";
    scene.user = null;
    const guest = render();
    expect(scene.options).toMatchObject({ enabled: false });
    expect(find(guest, "Pressable")).toHaveLength(0);
  });
});

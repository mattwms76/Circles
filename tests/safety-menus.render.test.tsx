import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import TestRenderer, {
  act,
  type ReactTestInstance,
  type ReactTestRenderer,
} from "react-test-renderer";
import { allText, byType, flush, press } from "./helpers/render-tree";

// Behaviour of the quiet safety menus that replaced the always-visible Report/Delete pills and
// the Mute/Block/Report row: the "⋯" trigger opens one accessible menu, its items depend on
// whose content it is, Report still asks for a reason, Block and Delete are still confirmed,
// and on the web the menu is keyboard operable and hands focus back to its trigger.

const fixture = vi.hoisted(() => ({
  notify: vi.fn(),
  reportMutate: vi.fn(),
  deleteMessage: vi.fn(async (_input: unknown) => ({ ok: true })),
  deleteComment: vi.fn(async (_input: unknown) => ({ ok: true })),
  block: vi.fn(async (_input: unknown) => ({ ok: true })),
  mute: vi.fn(async (_input: unknown) => ({ ok: true })),
  unmute: vi.fn(async (_input: unknown) => ({ ok: true })),
  muted: [] as { userId: number }[],
  confirm: vi.fn((_message: string) => true),
}));

vi.mock("react-native", () => ({
  Alert: { alert: vi.fn() },
  Modal: "Modal",
  Platform: { OS: "web" },
  Pressable: "Pressable",
  ScrollView: "ScrollView",
  View: "View",
  useWindowDimensions: () => ({ width: 393, height: 852 }),
}));
vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));
vi.mock("@/hooks/circles-context", () => ({
  useCircles: () => ({
    user: { id: 6, name: "Matt" },
    notify: fixture.notify,
    requireAuth: (action: () => void) => action(),
  }),
}));
vi.mock("@/components/circles-ui", () => ({
  Button: "Button",
  C: {
    action: "#A53728",
    border: "#E8E9E2",
    ink: "#242825",
    muted: "#4D5948",
    paper: "#FFFFFF",
    sage: "#E9EEE5",
    secondary: "#4D5948",
  },
  Icon: "Icon",
  T: "T",
}));
vi.mock("@/hooks/server/use-report-button-data", () => ({
  useReportButtonData: () => ({
    report: { mutate: fixture.reportMutate, isPending: false },
  }),
}));
vi.mock("@/hooks/server/use-content-actions-data", () => ({
  useContentActionsData: () => ({
    del: { mutateAsync: fixture.deleteComment, isPending: false },
    delMessage: { mutateAsync: fixture.deleteMessage, isPending: false },
  }),
}));
vi.mock("@/hooks/server/use-safety-actions-data", () => ({
  useSafetyActionsData: () => ({
    utils: {
      invalidate: async () => undefined,
      social: {
        mutedUsers: { invalidate: async () => undefined },
        feedPage: { invalidate: async () => undefined },
      },
    },
    muted: { data: fixture.muted },
    block: { mutateAsync: fixture.block },
    mute: { mutateAsync: fixture.mute },
    unmute: { mutateAsync: fixture.unmute },
  }),
}));
vi.mock("@/hooks/server/use-blocked-and-muted-people-data", () => ({
  useBlockedAndMutedPeopleData: () => ({}),
}));

const { PersonSafetyMenu } = await import("@/components/person-safety-menu");
const { ContentActionsMenu } = await import("@/components/report-controls");
const { ActionMenu } = await import("@/components/action-menu");

type FakeNode = { focus: ReturnType<typeof vi.fn> };

/** A stand-in for the DOM node React Native Web gives the menu and its trigger. */
function fakeDom(itemCount: number) {
  const doc = { activeElement: null as unknown };
  const items: FakeNode[] = Array.from({ length: itemCount }, () => {
    const node: FakeNode = {
      focus: vi.fn(() => {
        doc.activeElement = node;
      }),
    };
    return node;
  });
  const menu = {
    ownerDocument: doc,
    querySelectorAll: (selector: string) =>
      selector.includes("menuitem") ? items : items.slice(0, 1),
  };
  const trigger: FakeNode = {
    focus: vi.fn(() => {
      doc.activeElement = trigger;
    }),
  };
  return { doc, items, menu, trigger };
}

async function render(element: React.ReactElement, dom = fakeDom(4)) {
  let renderer!: ReactTestRenderer;
  await act(async () => {
    renderer = TestRenderer.create(element, {
      createNodeMock: (element) => {
        const node = element as unknown as {
          type: unknown;
          props: { accessibilityLabel?: unknown; role?: unknown };
        };
        const label = String(node.props.accessibilityLabel ?? "");
        if (label.startsWith("More actions") || label === "Message actions")
          return dom.trigger;
        return node.props.role === "menu" || node.type === "View"
          ? dom.menu
          : null;
      },
    });
  });
  return renderer;
}

const modal = (r: ReactTestRenderer) => byType(r, "Modal")[0]!;
const menuItems = (r: ReactTestRenderer) =>
  byType(r, "Pressable", (n) => n.props.role === "menuitem");
const labels = (nodes: ReactTestInstance[]) =>
  nodes.map((n) => n.props.accessibilityLabel as string);
const trigger = (r: ReactTestRenderer) =>
  byType(r, "Pressable", (n) => n.props["aria-haspopup"] === "menu")[0]!;

async function wait(ms = 0) {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  fixture.muted = [];
  fixture.confirm.mockImplementation(() => true);
  (globalThis as { window?: unknown }).window = { confirm: fixture.confirm };
});
afterEach(() => {
  delete (globalThis as { window?: unknown }).window;
});

describe("person safety menu (chat header and profile)", () => {
  it("is one quiet trigger that announces a menu and opens it", async () => {
    const r = await render(
      createElement(PersonSafetyMenu, { targetUserId: 9, targetName: "Ada" }),
    );
    const button = trigger(r);
    expect(button.props.accessibilityLabel).toBe("More actions for Ada");
    expect(button.props["aria-expanded"]).toBe(false);
    expect(button.props.hitSlop).toBeGreaterThanOrEqual(8);
    expect(modal(r).props.visible).toBe(false);
    // No safety control is rendered as a standing button outside the menu.
    expect(byType(r, "Button")).toHaveLength(0);

    await press(button);
    expect(modal(r).props.visible).toBe(true);
    expect(trigger(r).props["aria-expanded"]).toBe(true);
    expect(
      byType(r, "View", (n) => n.props.role === "menu")[0]!.props["aria-label"],
    ).toBe("Ada");
    // Mute first, Report next, destructive Block last (before Cancel), never side by side.
    expect(labels(menuItems(r))).toEqual([
      "Mute Ada",
      "Report Ada",
      "Block Ada",
      "Cancel",
    ]);
    const icons = menuItems(r).map(
      (item) => item.findAllByType("Icon" as never)[0]!.props.color,
    );
    expect(icons[2]).toBe("#A53728");
    expect(icons[0]).not.toBe("#A53728");
  });

  it("offers Unmute when the person is already muted", async () => {
    fixture.muted = [{ userId: 9 }];
    const r = await render(
      createElement(PersonSafetyMenu, { targetUserId: 9, targetName: "Ada" }),
    );
    await press(trigger(r));
    expect(labels(menuItems(r))[0]).toBe("Unmute Ada");
  });

  it("still confirms Block before acting, after the menu has closed", async () => {
    const onChanged = vi.fn();
    const r = await render(
      createElement(PersonSafetyMenu, {
        targetUserId: 9,
        targetName: "Ada",
        onChanged,
      }),
    );
    await press(trigger(r));
    fixture.confirm.mockImplementationOnce(() => false);
    await press(menuItems(r)[2]!);
    expect(modal(r).props.visible).toBe(false);
    await wait();
    expect(fixture.confirm).toHaveBeenCalledWith(
      expect.stringMatching(/^Block Ada\?/),
    );
    expect(fixture.block).not.toHaveBeenCalled();

    await press(trigger(r));
    await press(menuItems(r)[2]!);
    await wait();
    await flush();
    expect(fixture.block).toHaveBeenCalledWith({ userId: 9 });
    expect(onChanged).toHaveBeenCalledWith("blocked");
  });

  it("requires a reason before reporting the person", async () => {
    const r = await render(
      createElement(PersonSafetyMenu, { targetUserId: 9, targetName: "Ada" }),
    );
    await press(trigger(r));
    await press(menuItems(r)[1]!);
    expect(modal(r).props.visible).toBe(true);
    expect(allText(r)).toContain("Why are you reporting this?");
    expect(fixture.reportMutate).not.toHaveBeenCalled();
    const reasons = byType(r, "Button");
    expect(reasons.length).toBeGreaterThan(2);
    await press(reasons[0]!);
    const [input, callbacks] = fixture.reportMutate.mock.calls[0]!;
    expect(input).toMatchObject({ targetType: "user", targetId: 9 });
    expect(typeof input.reason).toBe("string");
    await act(async () => callbacks.onSuccess());
    expect(modal(r).props.visible).toBe(false);
    expect(fixture.notify).toHaveBeenCalledWith(
      expect.stringMatching(/^Report received/),
      "success",
    );
  });

  it("closes on Escape (onRequestClose) and returns focus to the trigger", async () => {
    const dom = fakeDom(4);
    const r = await render(
      createElement(PersonSafetyMenu, { targetUserId: 9, targetName: "Ada" }),
      dom,
    );
    await press(trigger(r));
    await wait();
    // Focus moves into the menu on open.
    expect(dom.items[0]!.focus).toHaveBeenCalled();
    await act(async () => modal(r).props.onRequestClose());
    expect(modal(r).props.visible).toBe(false);
    expect(dom.trigger.focus).toHaveBeenCalled();
  });
});

describe("message actions menu", () => {
  const open = (own: boolean, onClose = vi.fn()) =>
    createElement(ContentActionsMenu, {
      targetType: "message",
      targetId: 41,
      own,
      visible: true,
      onClose,
      title: own ? "Your message" : "Message from Ada",
    });

  it("offers only Report for someone else's message, with a required reason", async () => {
    const r = await render(open(false));
    expect(labels(menuItems(r))).toEqual(["Report this message", "Cancel"]);
    await press(menuItems(r)[0]!);
    expect(allText(r)).toContain("Why are you reporting this?");
    await press(byType(r, "Button")[0]!);
    expect(fixture.reportMutate.mock.calls[0]![0]).toMatchObject({
      targetType: "message",
      targetId: 41,
    });
  });

  it("offers only Delete for your own message and confirms before deleting", async () => {
    const onClose = vi.fn();
    const r = await render(open(true, onClose));
    expect(labels(menuItems(r))).toEqual(["Delete my message", "Cancel"]);
    fixture.confirm.mockImplementationOnce(() => false);
    await press(menuItems(r)[0]!);
    expect(onClose).toHaveBeenCalled();
    await wait();
    expect(fixture.confirm).toHaveBeenCalledWith(
      expect.stringMatching(/^Delete this message\?/),
    );
    expect(fixture.deleteMessage).not.toHaveBeenCalled();
    await press(menuItems(r)[0]!);
    await wait();
    await flush();
    expect(fixture.deleteMessage).toHaveBeenCalledWith({
      messageId: 41,
      viewerScope: 6,
    });
  });
});

describe("action menu keyboard support on the web", () => {
  it("moves between items with the arrow, Home and End keys", async () => {
    const dom = fakeDom(3);
    const r = await render(
      createElement(ActionMenu, {
        visible: true,
        onClose: vi.fn(),
        title: "Menu",
        items: ["One", "Two"].map((label) => ({
          key: label,
          label,
          icon: "flag-outline" as const,
          onSelect: vi.fn(),
        })),
      }),
      dom,
    );
    await wait();
    expect(dom.doc.activeElement).toBe(dom.items[0]);
    const menu = byType(r, "View", (n) => n.props.role === "menu")[0]!;
    const key = (k: string) =>
      act(async () =>
        menu.props.onKeyDown({
          key: k,
          currentTarget: dom.menu,
          preventDefault: vi.fn(),
        }),
      );
    await key("ArrowDown");
    expect(dom.doc.activeElement).toBe(dom.items[1]);
    await key("ArrowUp");
    expect(dom.doc.activeElement).toBe(dom.items[0]);
    await key("ArrowUp");
    expect(dom.doc.activeElement).toBe(dom.items[2]);
    await key("Home");
    expect(dom.doc.activeElement).toBe(dom.items[0]);
    await key("End");
    expect(dom.doc.activeElement).toBe(dom.items[2]);
  });
});

vi.mock("../lib/credential-admission", () => ({
  credentialAdmission: {
    getSnapshot: () => ({ generation: 1, hydrated: true, admitted: true }),
    subscribe: () => () => undefined,
    isGenerationAdmitted: () => true,
  },
}));

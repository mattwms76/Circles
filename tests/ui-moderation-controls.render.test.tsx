import { createElement } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  byType,
  renderTree,
  rerender,
  press,
  flush,
} from "./helpers/render-tree";
import { REPORT_REASONS } from "../shared/safety-reasons";

const fixture = vi.hoisted(() => ({
  user: { id: 7 } as { id: number } | null,
  generation: 1,
  admitted: true,
  confirm: vi.fn(async () => true),
  report: vi.fn(),
  del: vi.fn(async () => undefined),
  delMessage: vi.fn(async () => undefined),
  notify: vi.fn(),
  removed: vi.fn(),
  home: {
    data: { circleId: 3, viewerId: 7, canManage: true },
    isFetchedAfterMount: true,
    isError: false,
    isFetching: false,
  },
  homeInput: null as unknown,
}));
vi.mock("react-native", () => ({ View: "View", Platform: { OS: "web" } }));
vi.mock("@/components/circles-ui", () => ({
  Button: "Button",
  T: "T",
  C: { muted: "#444" },
}));
vi.mock("@/components/safety-actions", () => ({
  confirmAction: (...args: unknown[]) => fixture.confirm(...(args as [])),
}));
vi.mock("@/components/action-menu", () => ({ ActionMenu: "ActionMenu" }));
vi.mock("@/hooks/circles-context", () => ({
  useCircles: () => ({
    user: fixture.user,
    notify: fixture.notify,
    requireAuth: (fn: () => void) => fn(),
  }),
}));
vi.mock("../lib/credential-admission", () => ({
  credentialAdmission: {
    getSnapshot: () => ({
      admitted: fixture.admitted,
      generation: fixture.generation,
    }),
    isGenerationAdmitted: (g: number) =>
      fixture.admitted && g === fixture.generation,
  },
}));
vi.mock("@/lib/trpc", () => ({
  trpc: {
    safety: {
      report: {
        useMutation: () => ({ isPending: false, mutate: fixture.report }),
      },
    },
    social: {
      deleteComment: {
        useMutation: () => ({ isPending: false, mutateAsync: fixture.del }),
      },
      deleteMessage: {
        useMutation: () => ({
          isPending: false,
          mutateAsync: fixture.delMessage,
        }),
      },
    },
    circleHome: {
      get: {
        useQuery: (input: unknown) => {
          fixture.homeInput = input;
          return fixture.home;
        },
      },
    },
  },
}));
const { ContentActions, ContentActionsMenu, ReportButton } =
  await import("../components/report-controls");
const { useContentManagerAuthority } =
  await import("../hooks/server/use-content-manager-authority");
const button = (tree: Awaited<ReturnType<typeof renderTree>>, title: string) =>
  byType(tree, "Button", (node) => node.props.title === title)[0];
function ManagerSignal() {
  const canManage = useContentManagerAuthority({
    circleId: 3,
    viewerId: fixture.user?.id ?? null,
    enabled: true,
  });
  return createElement("Signal", { canManage });
}
beforeEach(() => {
  vi.clearAllMocks();
  fixture.user = { id: 7 };
  fixture.generation = 1;
  fixture.admitted = true;
  fixture.confirm.mockResolvedValue(true);
  fixture.del.mockResolvedValue(undefined);
  fixture.delMessage.mockResolvedValue(undefined);
  fixture.home = {
    data: { circleId: 3, viewerId: 7, canManage: true },
    isFetchedAfterMount: true,
    isError: false,
    isFetching: false,
  };
});
describe("shared reasons and actor-fenced moderator controls", () => {
  it("shows every shared reason, does not submit on open/cancel, and submits only the picked reason", async () => {
    const tree = await renderTree(
      createElement(ReportButton, {
        targetType: "comment",
        targetId: 11,
        targetLabel: "this comment",
      }),
    );
    await press(button(tree, "Report"));
    for (const reason of REPORT_REASONS)
      expect(button(tree, reason)).toBeDefined();
    expect(fixture.report).not.toHaveBeenCalled();
    await press(button(tree, "Cancel"));
    expect(fixture.report).not.toHaveBeenCalled();
    await press(button(tree, "Report"));
    await press(button(tree, REPORT_REASONS[2]));
    expect(fixture.report.mock.calls[0][0]).toEqual({
      targetType: "comment",
      targetId: 11,
      reason: REPORT_REASONS[2],
      viewerScope: 7,
    });
  });
  it.each(["comment", "message"] as const)(
    "preserves author Delete and manager Remove for %s",
    async (targetType) => {
      const own = await renderTree(
        createElement(ContentActions, {
          targetType,
          targetId: 11,
          own: true,
          canManage: true,
        }),
      );
      expect(button(own, "Delete")).toBeDefined();
      expect(button(own, "Remove")).toBeUndefined();
      const manager = await renderTree(
        createElement(ContentActions, {
          targetType,
          targetId: 12,
          own: false,
          canManage: true,
          onRemoved: fixture.removed,
        }),
      );
      expect(button(manager, "Report")).toBeDefined();
      await press(button(manager, "Remove"));
      expect(fixture.confirm).toHaveBeenCalled();
      expect(
        targetType === "comment" ? fixture.del : fixture.delMessage,
      ).toHaveBeenCalled();
      expect(fixture.removed).toHaveBeenCalledOnce();
    },
  );
  it("offers Report only to ordinary members and confirms/cancels manager removal without a write", async () => {
    const tree = await renderTree(
      createElement(ContentActions, {
        targetType: "comment",
        targetId: 11,
        own: false,
      }),
    );
    expect(button(tree, "Remove")).toBeUndefined();
    expect(button(tree, "Report")).toBeDefined();
    fixture.confirm.mockResolvedValue(false);
    await rerender(
      tree,
      createElement(ContentActions, {
        targetType: "comment",
        targetId: 11,
        own: false,
        canManage: true,
      }),
    );
    await press(button(tree, "Remove"));
    expect(fixture.del).not.toHaveBeenCalled();
  });
  it.each(["account", "role", "credential", "unmount"])(
    "cannot dispatch a confirmation held across %s change",
    async (mode) => {
      let confirm!: (ok: boolean) => void;
      fixture.confirm.mockImplementation(
        () =>
          new Promise((resolve) => {
            confirm = resolve;
          }),
      );
      const props = {
        targetType: "comment" as const,
        targetId: 11,
        own: false,
        canManage: true,
        onRemoved: fixture.removed,
      };
      const tree = await renderTree(createElement(ContentActions, props));
      button(tree, "Remove").props.onPress();
      await flush();
      if (mode === "account") fixture.user = { id: 8 };
      if (mode === "credential") fixture.generation++;
      await rerender(
        tree,
        mode === "unmount"
          ? createElement("Gone")
          : createElement(ContentActions, {
              ...props,
              canManage: mode !== "role",
            }),
      );
      confirm(true);
      await flush();
      expect(fixture.del).not.toHaveBeenCalled();
      expect(fixture.removed).not.toHaveBeenCalled();
    },
  );
  it("suppresses late mutation completion feedback/refetch for a replacement actor", async () => {
    let finish!: () => void;
    fixture.del.mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = () => resolve(undefined);
        }),
    );
    const props = {
      targetType: "comment" as const,
      targetId: 11,
      own: false,
      canManage: true,
      onRemoved: fixture.removed,
    };
    const tree = await renderTree(createElement(ContentActions, props));
    button(tree, "Remove").props.onPress();
    await flush();
    fixture.user = { id: 8 };
    await rerender(tree, createElement(ContentActions, props));
    finish();
    await flush();
    expect(fixture.removed).not.toHaveBeenCalled();
    expect(fixture.notify).not.toHaveBeenCalled();
  });
  it("shows menu Remove and Report for manager messages, and Delete only for own messages", async () => {
    const props = {
      targetType: "message" as const,
      targetId: 1,
      own: false,
      canManage: true,
      visible: true,
      onClose: vi.fn(),
      title: "Message",
    };
    const tree = await renderTree(createElement(ContentActionsMenu, props));
    expect(
      byType(tree, "ActionMenu")[0].props.items.map(
        (item: { key: string }) => item.key,
      ),
    ).toEqual(["remove", "report"]);
    await rerender(
      tree,
      createElement(ContentActionsMenu, { ...props, own: true }),
    );
    expect(
      byType(tree, "ActionMenu")[0].props.items.map(
        (item: { key: string }) => item.key,
      ),
    ).toEqual(["delete"]);
  });
  it.each(["stale", "error", "fetching", "actor", "circle", "denied"])(
    "does not display manager authority from a %s Home projection",
    async (mode) => {
      if (mode === "stale") fixture.home.isFetchedAfterMount = false;
      if (mode === "error") fixture.home.isError = true;
      if (mode === "fetching") fixture.home.isFetching = true;
      if (mode === "actor") fixture.home.data.viewerId = 8;
      if (mode === "circle") fixture.home.data.circleId = 4;
      if (mode === "denied") fixture.home.data.canManage = false;
      const tree = await renderTree(createElement(ManagerSignal));
      expect(byType(tree, "Signal")[0].props.canManage).toBe(false);
      expect(fixture.homeInput).toEqual({ circleId: 3, viewerScope: 7 });
    },
  );
  it("uses only a fresh matching manager signal", async () => {
    const tree = await renderTree(createElement(ManagerSignal));
    expect(byType(tree, "Signal")[0].props.canManage).toBe(true);
  });
});

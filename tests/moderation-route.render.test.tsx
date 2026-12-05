import { beforeEach, describe, expect, it, vi } from "vitest";
import { createElement, useEffect, useRef } from "react";
import { byType, renderTree, rerender } from "./helpers/render-tree";

const fixture = vi.hoisted(() => ({
  params: { circleId: "42" } as {
    circleId?: string | string[];
    caseId?: string | string[];
  },
  authState: "authenticated",
  user: { id: 7 } as { id: number } | null,
  canGoBack: true,
  router: {
    replace: vi.fn(),
    back: vi.fn(),
    canGoBack: () => true,
  },
  refresh: vi.fn(),
  showLogin: vi.fn(),
  mounts: [] as string[],
}));

vi.mock("expo-router", () => ({
  useLocalSearchParams: () => fixture.params,
  useRouter: () => ({
    ...fixture.router,
    canGoBack: () => fixture.canGoBack,
  }),
}));
vi.mock("@/components/moderation-workspace", () => ({
  ModerationWorkspace: (props: { circleId: number; viewerId: number }) => {
    // Mount-only effect: it fires again only if React remounts the component (key change).
    const initial = useRef(props);
    useEffect(() => {
      fixture.mounts.push(
        `${initial.current.circleId}:${initial.current.viewerId}`,
      );
    }, []);
    return createElement("ModerationWorkspace", props);
  },
}));
vi.mock("@/components/app-shell", () => ({ AppShell: "AppShell" }));
vi.mock("@/components/circles-ui", () => ({
  Empty: "Empty",
  Loading: "Loading",
}));
vi.mock("@/hooks/circles-context", () => ({
  useCircles: () => ({
    authState: fixture.authState,
    user: fixture.user,
    refresh: fixture.refresh,
    showLogin: fixture.showLogin,
  }),
}));

const { default: ModerationReportsScreen } =
  await import("../app/moderation/[circleId]");

const render = () => renderTree(createElement(ModerationReportsScreen));

beforeEach(() => {
  fixture.params = { circleId: "42" };
  fixture.authState = "authenticated";
  fixture.user = { id: 7 };
  fixture.canGoBack = true;
  fixture.router.replace.mockReset();
  fixture.router.back.mockReset();
  fixture.refresh.mockReset();
  fixture.showLogin.mockReset();
  fixture.mounts = [];
});

describe("moderation reports route", () => {
  it("opens the selected case from reviewer activity, and remounts for a new case", async () => {
    fixture.params.caseId = "5";
    const tree = await render();
    expect(byType(tree, "ModerationWorkspace")[0].props.initialCaseId).toBe(5);
    fixture.params.caseId = "6";
    await rerender(tree, createElement(ModerationReportsScreen));
    expect(byType(tree, "ModerationWorkspace")[0].props.initialCaseId).toBe(6);
    expect(fixture.mounts).toHaveLength(2);
  });
  it.each([undefined, "abc", "0", "-3", ["1", "2"]])(
    "rejects an invalid circle link (%j) and offers a way back to circles",
    async (circleId) => {
      fixture.params = { circleId } as typeof fixture.params;
      const tree = await render();
      const empty = byType(tree, "Empty")[0];
      expect(empty.props.title).toBe("This Reports link isn’t valid.");
      empty.props.onAction();
      expect(fixture.router.replace).toHaveBeenCalledWith("/circles");
      expect(byType(tree, "ModerationWorkspace")).toHaveLength(0);
    },
  );

  it("asks the user to retry rather than sign in when the account state errored, even with no user", async () => {
    fixture.authState = "error";
    fixture.user = null;
    const tree = await render();
    const empty = byType(tree, "Empty")[0];
    expect(empty.props.title).toBe("We couldn’t confirm your sign-in.");
    expect(empty.props.action).toBe("Try again");
    expect(empty.props.onAction).toBe(fixture.refresh);
    expect(byType(tree, "ModerationWorkspace")).toHaveLength(0);
  });

  it("does not show the workspace to a retained user while authority is unconfirmed (error)", async () => {
    fixture.authState = "error";
    const tree = await render();
    expect(byType(tree, "Empty")[0].props.action).toBe("Try again");
    expect(byType(tree, "ModerationWorkspace")).toHaveLength(0);
  });

  it("shows loading while the first sign-in check has no user yet", async () => {
    fixture.authState = "checking";
    fixture.user = null;
    const tree = await render();
    expect(byType(tree, "Loading")).toHaveLength(1);
    expect(byType(tree, "Empty")).toHaveLength(0);
  });

  it("sends guests to sign in", async () => {
    fixture.authState = "anonymous";
    fixture.user = null;
    const tree = await render();
    const empty = byType(tree, "Empty")[0];
    expect(empty.props.title).toBe("Reports are for circle managers.");
    expect(empty.props.onAction).toBe(fixture.showLogin);
  });

  it("mounts the workspace scoped to circle and account, keyed so another account never reuses state", async () => {
    const tree = await render();
    const workspace = byType(tree, "ModerationWorkspace")[0];
    expect(workspace.props).toMatchObject({ circleId: 42, viewerId: 7 });
    expect(fixture.mounts).toEqual(["42:7"]);
  });

  it("remounts the workspace for a different account so one account's state never leaks to another", async () => {
    const tree = await render();
    fixture.user = { id: 8 };
    await rerender(tree, createElement(ModerationReportsScreen));
    expect(fixture.mounts).toEqual(["42:7", "42:8"]);
    expect(byType(tree, "ModerationWorkspace")[0].props.viewerId).toBe(8);
  });

  it("returns to the circle when there is no history to go back to", async () => {
    fixture.canGoBack = false;
    const tree = await render();
    byType(tree, "ModerationWorkspace")[0].props.onBack();
    expect(fixture.router.replace).toHaveBeenCalledWith("/circle/42");
    expect(fixture.router.back).not.toHaveBeenCalled();
  });

  it("goes back through history when it exists", async () => {
    const tree = await render();
    byType(tree, "ModerationWorkspace")[0].props.onBack();
    expect(fixture.router.back).toHaveBeenCalledTimes(1);
    expect(fixture.router.replace).not.toHaveBeenCalled();
  });
});

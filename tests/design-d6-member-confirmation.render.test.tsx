import React from "react";
import { act, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  renderTree,
  byProp,
  press,
  flush,
  rerender,
} from "./helpers/render-tree";
import { setLocale } from "../lib/i18n";
import { d6Copy } from "../lib/design-d6-copy";
const f = vi.hoisted(() => ({
  actor: 9114,
  generation: 1,
  authority: true,
  confirm: vi.fn(),
  remove: vi.fn(),
  decline: vi.fn(),
  callbacks: [] as unknown[],
  selected: 9121,
  pending: [] as unknown[],
  outcome: vi.fn(),
  operation: { scope: "circle:9202:9114" },
}));
vi.mock("../components/safety-actions", () => ({ confirmAction: f.confirm }));
vi.mock("../lib/credential-admission", () => ({
  credentialAdmission: {
    getSnapshot: () => ({ admitted: true, generation: f.generation }),
    isGenerationAdmitted: (g: number) => g === f.generation,
  },
}));
const { useCircleManage } =
  await import("../hooks/circle-screen/use-circle-manage");
const member = (
  id: number,
  role = "member",
  handle = id === 9121 ? "alex-one" : "alex-two",
) => ({ user: { id, name: "Alex", handle, avatar: null }, role });
function Harness({
  role = "member",
  handle,
}: {
  role?: string;
  handle?: string;
}) {
  const active = React.useRef(false);
  const mounted = React.useRef(f.operation);
  const mutations = (mock: (input: unknown) => unknown) => ({
    mutate: (input: unknown) => mock(input),
  });
  const ctx = {
    circleActionScope: f.authority ? f.operation.scope : null,
    circleId: 9202,
    homeEditorScope: null,
    isCurrentCircleActionScope: (op: unknown) =>
      op === f.operation && f.authority,
    manageActionFlight: {
      current: {
        start: () => {
          if (active.current) return false;
          active.current = true;
          return true;
        },
        finish: () => {
          active.current = false;
        },
      },
    },
    mountedMembershipScope: mounted,
    pendingManageActions: [],
    setManageOutcome: f.outcome,
    setPendingManageActions: vi.fn(),
    user: { id: f.actor },
    canManageCircleContents: f.authority,
    currentHome: null,
    feed: { refetch: vi.fn() },
    homeScopeKey: "home",
    homeUi: { canEdit: false, isAuthorityAvailable: false },
    isAdmin: true,
    approve: mutations(vi.fn()),
    decline: mutations(f.decline),
    deletePost: mutations(vi.fn()),
    refresh: vi.fn(),
    remove: mutations(f.remove),
    role: mutations(vi.fn()),
    utils: {},
  };
  // Synthetic harness supplies only the hook-consumed fixture fields, not application authority.
  const model = useCircleManage(
    ctx as unknown as Parameters<typeof useCircleManage>[0],
  );
  return React.createElement("Button", {
    title: "remove",
    onPress: () =>
      model.removeManagedMember(
        member(f.selected, role, handle) as unknown as Parameters<
          typeof model.removeManagedMember
        >[0],
      ),
  });
}
let tree: ReactTestRenderer | null = null;
beforeEach(() => {
  setLocale("en");
  vi.resetAllMocks();
  f.actor = 9114;
  f.generation = 1;
  f.authority = true;
  f.selected = 9121;
  f.operation = { scope: "circle:9202:9114" };
  f.confirm.mockResolvedValue(true);
});
afterEach(async () => {
  if (tree) await act(async () => tree!.unmount());
  tree = null;
  setLocale("en");
});
async function mount(role = "member", handle?: string) {
  tree = await renderTree(<Harness role={role} handle={handle} />);
  return tree;
}
describe("D6 named-member confirmation reuses existing target and scope mechanism", () => {
  it.each(["en", "es"] as const)(
    "names same-name targets with visible safe handle and sends the captured immutable identity (%s)",
    async (locale) => {
      setLocale(locale);
      const view = await mount();
      await press(byProp(view, "title", "remove")[0]);
      await flush();
      expect(f.confirm).toHaveBeenCalledWith(
        d6Copy("removeMemberTitle", { name: "Alex", identity: "@alex-one" }),
        d6Copy("removeMemberConsequence"),
        expect.any(String),
      );
      expect(f.remove).toHaveBeenCalledWith({
        circleId: 9202,
        userId: 9121,
        viewerScope: 9114,
      });
      await act(async () => view.unmount());
      tree = null;
      f.selected = 9122;
      const second = await mount();
      await press(byProp(second, "title", "remove")[0]);
      await flush();
      expect(f.confirm.mock.calls.at(-1)?.[0]).toContain("@alex-two");
      expect(f.remove.mock.calls.at(-1)?.[0]).toMatchObject({ userId: 9122 });
    },
  );
  it("fallback identity remains distinguishable without a profile handle", async () => {
    const view = await mount("member", "");
    await press(byProp(view, "title", "remove")[0]);
    await flush();
    expect(f.confirm.mock.calls[0][0]).toContain("Member #9121");
  });
  it("cancel has zero removal/ban writes and allows reopening", async () => {
    f.confirm.mockResolvedValue(false);
    const view = await mount();
    await press(byProp(view, "title", "remove")[0]);
    await flush();
    expect(f.remove).not.toHaveBeenCalled();
    expect(f.decline).not.toHaveBeenCalled();
    await press(byProp(view, "title", "remove")[0]);
    await flush();
    expect(f.confirm).toHaveBeenCalledTimes(2);
  });
  it("pending Decline never confirms a ban or uses remove mutation", async () => {
    const view = await mount("pending");
    await press(byProp(view, "title", "remove")[0]);
    await flush();
    expect(f.confirm).not.toHaveBeenCalled();
    expect(f.remove).not.toHaveBeenCalled();
    expect(f.decline).toHaveBeenCalledWith({ circleId: 9202, userId: 9121 });
  });
  it.each(["authority", "actor", "credential"])(
    "authority loss while confirmation is open prevents the mutation (%s)",
    async (variant) => {
      let resolve!: (v: boolean) => void;
      f.confirm.mockReturnValue(
        new Promise((done) => {
          resolve = done;
        }),
      );
      const view = await mount();
      await press(byProp(view, "title", "remove")[0]);
      if (variant === "authority") f.authority = false;
      if (variant === "actor") {
        f.actor = 9102;
        f.operation = { scope: "circle:9202:9102" };
      }
      if (variant === "credential") f.generation = 2;
      await rerender(view, <Harness />);
      await act(async () => resolve(true));
      await flush();
      expect(f.remove).not.toHaveBeenCalled();
    },
  );
  it("truthfully qualifies legacy bans support instead of claiming every runtime bans", () => {
    expect(d6Copy("removeMemberConsequence")).toContain(
      "Where circle bans are supported",
    );
    expect(d6Copy("removeMemberConsequence")).toContain("Without bans support");
    expect(d6Copy("removeMemberConsequence")).toContain(
      "does not restore membership",
    );
  });
});

import { beforeEach, describe, expect, it, vi } from "vitest";
import { confirmAction } from "../lib/confirm-action";
import { createElement } from "react";
import {
  allText,
  byProp,
  byType,
  flush,
  press,
  renderTree,
  snapshotTree,
} from "./helpers/render-tree";

// Behaviour characterisation of the Circle screen: real React hooks, mocked host components and
// data layer. These pin what each tab renders and which mutations the actions send so the large
// CircleScreenInstance function can be split without changing behaviour.

type Member = {
  user: { id: number; name: string; handle: string; avatar: string | null };
  role: string;
};

const fixture = vi.hoisted(() => ({
  params: { id: "7" as string | undefined },
  user: { id: 71, name: "Ari" } as { id: number; name: string } | null,
  width: 800,
  circle: {
    data: undefined as Record<string, unknown> | undefined,
    isLoading: false,
    isError: false,
  },
  members: [] as unknown[],
  posts: [] as unknown[],
  bans: [] as unknown[],
  mutate: {
    membership: vi.fn(),
    chat: vi.fn(),
    role: vi.fn(),
    remove: vi.fn(),
    approve: vi.fn(),
    decline: vi.fn(),
    unban: vi.fn(),
    deletePost: vi.fn(),
    updateCircle: vi.fn(),
    transferCircle: vi.fn(),
    deleteCircle: vi.fn(),
    upload: vi.fn(),
  },
  router: {
    push: vi.fn(),
    back: vi.fn(),
    replace: vi.fn(),
    canGoBack: () => true,
  },
  notify: vi.fn(),
  requireAuth: (action?: () => void) => {
    action?.();
    return true;
  },
}));

vi.mock("../lib/confirm-action", () => ({
  confirmAction: vi.fn(async () => true),
}));
vi.mock("react-native", () => ({
  Pressable: "Pressable",
  View: "View",
  KeyboardAvoidingView: "KeyboardAvoidingView",
  Platform: { OS: "ios" },
  useWindowDimensions: () => ({ width: fixture.width, height: 900 }),
}));
vi.mock("expo-router", () => ({
  useLocalSearchParams: () => fixture.params,
  useRouter: () => fixture.router,
}));
vi.mock("@/hooks/circles-context", () => ({
  useCircles: () => ({
    user: fixture.user,
    requireAuth: fixture.requireAuth,
    notify: fixture.notify,
  }),
}));
vi.mock("@/components/media-image", () => ({ Image: "Image" }));
vi.mock("@/components/app-shell", () => ({ AppShell: "AppShell" }));
vi.mock("@/components/circle-home-panel", () => ({
  CircleHomeEditor: "CircleHomeEditor",
  CircleHomePanel: "CircleHomePanel",
}));
vi.mock("@/components/activity-preferences", () => ({
  CircleActivityPreference: "CircleActivityPreference",
}));
vi.mock("@/components/post-card", () => ({ PostCard: "PostCard" }));
vi.mock("@/components/status-message", () => ({
  StatusMessage: "StatusMessage",
}));
vi.mock("@/components/user-avatar", () => ({ UserAvatar: "UserAvatar" }));
vi.mock("@/components/circle-retained-page-recovery", () => ({
  CircleRetainedPageRecovery: "CircleRetainedPageRecovery",
}));
vi.mock("../components/circle-retained-page-recovery", () => ({
  CircleRetainedPageRecovery: "CircleRetainedPageRecovery",
}));
vi.mock("@/components/circles-ui", () => ({
  Button: "Button",
  C: {
    action: "#A53728",
    bg: "#F9F8F5",
    border: "#E8E9E2",
    coral: "#C0392B",
    ink: "#283126",
    muted: "#4D5948",
    paper: "#FFFFFF",
    sage: "#E9EEE5",
    secondary: "#4D5948",
    soft: "#F1F3EC",
  },
  Empty: "Empty",
  Heading: "Heading",
  Icon: "Icon",
  Loading: "Loading",
  Input: "Input",
  Pill: "Pill",
  s: { between: {}, card: {}, eyebrow: {}, row: {}, title: {} },
  T: "T",
}));
vi.mock("expo-image-picker", () => ({ launchImageLibraryAsync: vi.fn() }));
vi.mock("@/lib/source-query-invalidation", () => ({
  invalidateCircleDirectories: vi.fn(),
}));
const utilsProxy = vi.hoisted(() => {
  const make = (): unknown =>
    new Proxy(() => undefined, {
      get: () => make(),
      apply: () => Promise.resolve(),
    });
  return make as () => never;
});
vi.mock("@/lib/trpc", () => {
  const infinite = (items: () => unknown[]) => ({
    useInfiniteQuery: () => ({
      data: { pages: [{ items: items(), nextCursor: null }] },
      isLoading: false,
      isError: false,
      isFetchNextPageError: false,
      isRefetchError: false,
      error: null,
      hasNextPage: false,
      isFetchingNextPage: false,
      fetchNextPage: vi.fn(),
      refetch: vi.fn(),
    }),
  });
  const idleMutation = () => ({
    useMutation: () => ({
      mutate: vi.fn(),
      mutateAsync: vi.fn(async () => ({})),
      isPending: false,
    }),
  });
  const mutation = (name: keyof typeof fixture.mutate) => ({
    useMutation: () => ({
      mutate: (
        input: unknown,
        options?: { onSuccess?: (r: unknown) => void },
      ) => {
        fixture.mutate[name](input);
        options?.onSuccess?.({ joined: true, role: "member", id: 1 });
      },
      mutateAsync: fixture.mutate[name],
      isPending: false,
    }),
  });
  return {
    trpc: {
      social: {
        circle: {
          useQuery: () => ({
            ...fixture.circle,
            refetch: vi.fn(),
          }),
        },
        membersPage: infinite(() => fixture.members),
        feedPage: infinite(() => fixture.posts),
        setMembership: mutation("membership"),
        openCircleChat: mutation("chat"),
        setRole: mutation("role"),
        removeMember: mutation("remove"),
        approveMember: mutation("approve"),
        declineJoinRequest: mutation("decline"),
        bansPage: infinite(() => fixture.bans),
        unbanMember: mutation("unban"),
        deletePost: mutation("deletePost"),
        updateCircle: mutation("updateCircle"),
        transferCircle: mutation("transferCircle"),
        deleteCircle: mutation("deleteCircle"),
        upload: mutation("upload"),
        circleEvents: {
          useQuery: () => ({
            data: [],
            isLoading: false,
            isError: false,
            isFetching: false,
            refetch: vi.fn(),
          }),
        },
        createCircleEvent: idleMutation(),
        deleteCircleEvent: idleMutation(),
        rsvpCircleEvent: idleMutation(),
      },
      circleHome: {
        get: {
          useQuery: () => ({
            data: undefined,
            isError: false,
            isFetchedAfterMount: true,
            isFetching: false,
            refetch: vi.fn(),
          }),
        },
      },
      useUtils: () => utilsProxy(),
    },
  };
});

const { default: CircleScreen } = await import("../app/circle/[id]");

const circle = (overrides: Record<string, unknown> = {}) => ({
  id: 7,
  name: "Night Hikers",
  category: "Outdoors",
  description: "We walk after dark.",
  image: "https://example.test/cover.jpg",
  privacy: "public",
  joined: true,
  role: "member",
  memberCount: 12,
  ...overrides,
});
const member = (id: number, name: string, role = "member"): Member => ({
  user: { id, name, handle: name.toLowerCase(), avatar: null },
  role,
});

beforeEach(() => {
  vi.mocked(confirmAction).mockReset();
  vi.mocked(confirmAction).mockResolvedValue(true);
  fixture.params.id = "7";
  fixture.user = { id: 71, name: "Ari" };
  fixture.width = 800;
  fixture.circle.data = circle();
  fixture.circle.isLoading = false;
  fixture.circle.isError = false;
  fixture.members = [member(71, "Ari", "member"), member(72, "Bo", "owner")];
  fixture.bans = [];
  fixture.posts = [
    { id: 1, text: "First walk", author: { name: "Bo" } },
    { id: 2, text: "Second", author: { name: "Ari" } },
  ];
  for (const mock of Object.values(fixture.mutate)) mock.mockClear();
  for (const mock of [
    fixture.router.push,
    fixture.router.back,
    fixture.router.replace,
    fixture.notify,
  ])
    mock.mockClear();
});

const open = () => renderTree(createElement(CircleScreen));
async function openTab(tree: Awaited<ReturnType<typeof open>>, label: string) {
  const pills = byType(tree, "Pill", (n) => n.props.title === label);
  expect(pills).toHaveLength(1);
  await press(pills[0]);
}

describe("Circle screen characterisation", () => {
  it("shows an error for an invalid circle link", async () => {
    fixture.params.id = "nope";
    const tree = await open();
    expect(snapshotTree(tree)).toMatchSnapshot();
  });

  it("shows loading while the circle loads", async () => {
    fixture.circle.data = undefined;
    fixture.circle.isLoading = true;
    const tree = await open();
    expect(snapshotTree(tree)).toMatchSnapshot();
  });

  it("shows an error state when the circle fails to load", async () => {
    fixture.circle.data = undefined;
    fixture.circle.isError = true;
    const tree = await open();
    expect(snapshotTree(tree)).toMatchSnapshot();
  });

  it("renders the Home tab of a joined public circle", async () => {
    const tree = await open();
    expect(allText(tree)).toContain("Night Hikers");
    expect(snapshotTree(tree)).toMatchSnapshot();
  });

  for (const label of ["Feed", "Members", "Events", "About"]) {
    it(`renders the ${label} tab`, async () => {
      const tree = await open();
      await openTab(tree, label);
      expect(snapshotTree(tree)).toMatchSnapshot();
    });
  }

  it("renders the phone layout with a long description collapsed", async () => {
    fixture.width = 360;
    fixture.circle.data = circle({ description: "x".repeat(200) });
    const tree = await open();
    expect(snapshotTree(tree)).toMatchSnapshot();
  });

  it("lets a visitor request to join a private circle", async () => {
    fixture.circle.data = circle({
      privacy: "private",
      joined: false,
      role: null,
    });
    const tree = await open();
    expect(snapshotTree(tree)).toMatchSnapshot();
    const join = byType(
      tree,
      "Button",
      (n) => n.props.title === "Request to join",
    );
    expect(join).toHaveLength(1);
    await press(join[0]);
    await flush();
    expect(fixture.mutate.membership.mock.calls).toEqual([
      [{ circleId: 7, joined: true }],
    ]);
    expect(fixture.notify.mock.calls).toMatchSnapshot();
  });

  it("hides private contents from a visitor on the Feed and Members tabs", async () => {
    fixture.circle.data = circle({
      privacy: "private",
      joined: false,
      role: null,
    });
    const tree = await open();
    await openTab(tree, "Feed");
    expect(snapshotTree(tree)).toMatchSnapshot();
    await openTab(tree, "Members");
    expect(snapshotTree(tree)).toMatchSnapshot();
    await openTab(tree, "Events");
    expect(
      byType(
        tree,
        "Empty",
        (n) => n.props.title === "A little space, just for members.",
      ),
    ).toHaveLength(1);
  });

  it("opens the circle chat and post composer for a member", async () => {
    const tree = await open();
    await press(byType(tree, "Button", (n) => n.props.title === "Post")[0]);
    expect(fixture.router.push.mock.calls).toEqual([["/create?circleId=7"]]);
    await press(
      byType(tree, "Button", (n) => n.props.title === "Circle chat")[0],
    );
    await flush();
    expect(fixture.mutate.chat.mock.calls).toMatchSnapshot();
  });

  it("opens a member profile from the Members tab", async () => {
    const tree = await open();
    await openTab(tree, "Members");
    await press(byProp(tree, "accessibilityLabel", "Open Bo’s profile")[0]);
    expect(fixture.router.push.mock.calls).toEqual([["/person/72"]]);
  });

  describe("as the owner", () => {
    beforeEach(() => {
      fixture.circle.data = circle({ role: "owner" });
      fixture.members = [
        member(71, "Ari", "owner"),
        member(72, "Bo", "member"),
        member(73, "Cy", "pending"),
      ];
    });

    it("shows the event form to an owner", async () => {
      const tree = await open();
      await openTab(tree, "Events");
      expect(
        byType(tree, "Button", (n) => n.props.title === "Schedule event"),
      ).toHaveLength(1);
      expect(
        byType(tree, "Input", (n) => n.props.label === "When"),
      ).toHaveLength(1);
      expect(
        byType(tree, "Empty", (n) => n.props.title === "Nothing coming up."),
      ).toHaveLength(1);
    });

    it("renders the Manage tab with member and post controls", async () => {
      const tree = await open();
      await openTab(tree, "Manage");
      expect(snapshotTree(tree)).toMatchSnapshot();
    });

    it("approves, removes and promotes members and removes posts", async () => {
      const tree = await open();
      await openTab(tree, "Manage");
      const titled = (title: string) =>
        byType(tree, "Button", (n) => n.props.title === title);
      await press(titled("Approve request")[0]);
      await flush();
      await press(titled("Remove and ban")[0]);
      await flush();
      const roleButton = byType(tree, "Button", (n) =>
        /moderator/i.test(String(n.props.title)),
      )[0];
      await press(roleButton);
      await flush();
      await press(titled("Read full moment")[0]);
      await press(titled("Remove from circle")[0]);
      await flush();
      const buttons = byType(tree, "Button").map((n) => String(n.props.title));
      expect(buttons).toMatchSnapshot();
      expect(fixture.mutate.approve.mock.calls).toMatchSnapshot();
      expect(fixture.mutate.remove.mock.calls).toMatchSnapshot();
      expect(fixture.mutate.role.mock.calls).toMatchSnapshot();
      expect(fixture.mutate.deletePost.mock.calls).toMatchSnapshot();
      expect(snapshotTree(tree)).toMatchSnapshot();
    });

    it("asks before removing and banning a member, and does nothing on cancel", async () => {
      vi.mocked(confirmAction).mockResolvedValue(false);
      const tree = await open();
      await openTab(tree, "Manage");
      const remove = byType(
        tree,
        "Button",
        (node) => node.props.title === "Remove and ban",
      );
      expect(remove).toHaveLength(1);
      expect(remove[0].props.accessibilityLabel).toBe("Remove and ban Bo");
      await press(remove[0]);
      await flush();
      expect(confirmAction).toHaveBeenCalledWith(
        "Remove Bo and ban them?",
        "Removing a member is a ban. They can’t ask to join again until you lift the ban in Manage.",
        "Remove and ban",
      );
      expect(fixture.mutate.remove).not.toHaveBeenCalled();
      expect(
        byType(tree, "Button", (node) => node.props.title === "Remove and ban"),
      ).toHaveLength(1);
    });

    it("removes and bans after confirmation and says where to lift the ban", async () => {
      const tree = await open();
      await openTab(tree, "Manage");
      await press(
        byType(
          tree,
          "Button",
          (node) => node.props.title === "Remove and ban",
        )[0],
      );
      await flush();
      expect(fixture.mutate.remove.mock.calls).toEqual([
        [{ circleId: 7, userId: 72 }],
      ]);
      const outcome = byType(tree, "StatusMessage").find((node) =>
        String(node.props.message).includes("Bo was removed and banned"),
      );
      expect(outcome?.props.message).toContain("Manage → Banned");
      expect(outcome?.props.tone).toBe("success");
    });

    it("declines a pending request without asking to confirm a ban", async () => {
      const tree = await open();
      await openTab(tree, "Manage");
      const decline = byType(
        tree,
        "Button",
        (n) => n.props.title === "Decline",
      );
      expect(decline).toHaveLength(1);
      await press(decline[0]);
      await flush();
      expect(fixture.mutate.decline.mock.calls).toEqual([
        [{ circleId: 7, userId: 73 }],
      ]);
      expect(fixture.mutate.remove).not.toHaveBeenCalled();
      expect(confirmAction).not.toHaveBeenCalled();
      expect(
        byType(tree, "Button", (node) => node.props.title === "Decline")[0]
          .props.accessibilityLabel,
      ).toBeUndefined();
    });

    it("lists banned people and lifts a ban", async () => {
      fixture.bans = [
        {
          user: { id: 80, name: "Dee", handle: "dee", avatar: null },
          bannedAt: "2026-11-30T10:00:00.000Z",
        },
      ];
      const tree = await open();
      await openTab(tree, "Manage");
      const lift = byType(tree, "Button", (n) => n.props.title === "Lift ban");
      expect(lift).toHaveLength(1);
      expect(lift[0].props.accessibilityLabel).toBe("Lift the ban on Dee");
      await press(lift[0]);
      await flush();
      expect(fixture.mutate.unban.mock.calls).toEqual([
        [{ circleId: 7, userId: 80 }],
      ]);
    });
  });
});

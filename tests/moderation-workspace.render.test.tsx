import { beforeEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import {
  allText,
  byProp,
  byType,
  flush,
  press,
  renderTree,
  snapshotTree,
  type as typeText,
} from "./helpers/render-tree";

vi.mock("../components/safety-actions", () => ({
  confirmAction: vi.fn(async () => true),
}));
vi.mock("../lib/credential-admission", () => ({
  credentialAdmission: {
    getSnapshot: () => ({ admitted: true, generation: 1 }),
    isGenerationAdmitted: (g: number) => g === 1,
  },
}));

// Behaviour characterisation of the moderation workspace: real hooks, mocked host components and
// data layer. They pin the queue, filters, case detail, the decision flow (note, keep, remove with
// web confirmation or native alert), failure feedback and the authority-loss lock, so
// ModerationWorkspace can be split into hooks and views unchanged.

const fixture = vi.hoisted(() => ({
  os: "web" as string,
  queuePages: undefined as unknown[] | undefined,
  queueError: null as unknown,
  queueFetching: false,
  queueFetched: true,
  hasNextPage: false,
  detail: undefined as unknown,
  detailError: null as unknown,
  detailFetching: false,
  detailFetched: true,
  listInputs: [] as unknown[],
  detailInputs: [] as unknown[],
  resolve: vi.fn(async (_input: unknown) => ({ ok: true })),
  decideAppeal: vi.fn(async (_input: unknown) => ({ ok: true })),
  refetchQueue: vi.fn(async () => ({ error: null as unknown })),
  refetchDetail: vi.fn(async () => ({ error: null as unknown })),
  fetchNextPage: vi.fn(),
  alert: vi.fn(),
  invalidateViews: vi.fn(async () => undefined),
  invalidateFeeds: vi.fn(async () => undefined),
  onBack: vi.fn(),
}));

vi.mock("react-native", () => ({
  Alert: { alert: (...args: unknown[]) => fixture.alert(...args) },
  Platform: {
    get OS() {
      return fixture.os;
    },
  },
  Pressable: "Pressable",
  StyleSheet: { create: (styles: unknown) => styles },
  TextInput: "TextInput",
  View: "View",
}));
vi.mock("@/components/post-card", () => ({ PostCard: "PostCard" }));
vi.mock("@/components/status-message", () => ({
  StatusMessage: "StatusMessage",
}));
vi.mock("@/components/circles-ui", () => ({
  ago: () => "1h ago",
  Button: "Button",
  C: new Proxy({}, { get: () => "#000000" }),
  Empty: "Empty",
  Heading: "Heading",
  Icon: "Icon",
  Loading: "Loading",
  s: new Proxy({}, { get: () => ({}) }),
  T: "T",
}));
vi.mock("@/lib/source-query-invalidation", () => ({
  invalidateModerationViews: () => fixture.invalidateViews(),
  invalidatePostFeeds: () => fixture.invalidateFeeds(),
}));
vi.mock("@/lib/trpc", () => ({
  trpc: {
    useUtils: () => ({}),
    moderation: {
      list: {
        useInfiniteQuery: (input: unknown) => {
          fixture.listInputs.push(input);
          return {
            data: fixture.queuePages
              ? { pages: fixture.queuePages }
              : undefined,
            error: fixture.queueError,
            isError: !!fixture.queueError,
            isFetchedAfterMount: fixture.queueFetched,
            isFetching: fixture.queueFetching,
            hasNextPage: fixture.hasNextPage,
            isFetchingNextPage: false,
            dataUpdatedAt: 1,
            fetchNextPage: fixture.fetchNextPage,
            refetch: fixture.refetchQueue,
          };
        },
      },
      detail: {
        useQuery: (input: unknown, options: { enabled: boolean }) => {
          fixture.detailInputs.push(input);
          return {
            data: options.enabled ? fixture.detail : undefined,
            error: options.enabled ? fixture.detailError : null,
            isError: options.enabled && !!fixture.detailError,
            isFetchedAfterMount: fixture.detailFetched,
            isFetching: fixture.detailFetching,
            dataUpdatedAt: 1,
            refetch: fixture.refetchDetail,
          };
        },
      },
      resolve: {
        useMutation: () => ({ mutateAsync: fixture.resolve }),
      },
      decideAppeal: {
        useMutation: () => ({
          mutateAsync: fixture.decideAppeal,
          isPending: false,
        }),
      },
    },
  },
}));

const { ModerationWorkspace } =
  await import("../components/moderation-workspace");

type CaseOverrides = Partial<{
  id: number;
  status: string;
  reportCount: number;
  canResolve: boolean;
  blockedReason: string | null;
  appealStatus: "pending" | "upheld" | "overturned" | null;
}>;

const makeCase = (overrides: CaseOverrides = {}) => ({
  id: 5,
  circleId: 3,
  postId: 40,
  status: "open",
  reportCount: 2,
  createdAt: "2026-01-01T00:00:00.000Z",
  lastReportedAt: "2026-01-02T00:00:00.000Z",
  resolvedAt: null,
  canResolve: true,
  blockedReason: null,
  ...overrides,
});
const page = (items: unknown[], nextCursor: unknown = null) => ({
  circleId: 3,
  viewerScope: 9,
  items,
  nextCursor,
});
const makeDetail = (overrides: CaseOverrides = {}, extra = {}) => ({
  circleId: 3,
  viewerScope: 9,
  item: makeCase(overrides),
  post: {
    id: 40,
    author: { id: 21, name: "Bo Lane" },
    text: "A moment",
  },
  reasons: [
    { reason: "spam", count: 2, lastReportedAt: "2026-01-02T00:00:00.000Z" },
  ],
  history: [],
  appeal: null,
  ...extra,
});

const statusMessage = (renderer: Awaited<ReturnType<typeof mount>>) =>
  byProp(renderer, "testID", "moderation-resolution-status")[0]?.props
    .message as string | undefined;

async function mount() {
  return renderTree(
    createElement(ModerationWorkspace, {
      circleId: 3,
      viewerId: 9,
      onBack: fixture.onBack,
    }),
  );
}

async function openCase(renderer: Awaited<ReturnType<typeof mount>>, id = 5) {
  await press(
    byProp(renderer, "accessibilityLabel", `Open report case ${id}`)[0],
  );
}

beforeEach(() => {
  fixture.os = "web";
  fixture.queuePages = [page([makeCase()])];
  fixture.queueError = null;
  fixture.queueFetching = false;
  fixture.queueFetched = true;
  fixture.hasNextPage = false;
  fixture.detail = makeDetail();
  fixture.detailError = null;
  fixture.detailFetching = false;
  fixture.detailFetched = true;
  fixture.listInputs = [];
  fixture.detailInputs = [];
  for (const fn of [
    fixture.resolve,
    fixture.decideAppeal,
    fixture.refetchQueue,
    fixture.refetchDetail,
    fixture.fetchNextPage,
    fixture.alert,
    fixture.invalidateViews,
    fixture.invalidateFeeds,
    fixture.onBack,
  ]) {
    fn.mockClear();
  }
  fixture.resolve.mockImplementation(async () => ({ ok: true }));
  fixture.refetchQueue.mockImplementation(async () => ({ error: null }));
  fixture.refetchDetail.mockImplementation(async () => ({ error: null }));
});

describe("moderation workspace queue", () => {
  it("shows persisted pending-appeal indicators and changes to the bounded pending filter", async () => {
    fixture.queuePages = [
      page([
        makeCase({
          status: "removed",
          canResolve: false,
          appealStatus: "pending",
        }),
      ]),
    ];
    const renderer = await mount();
    expect(allText(renderer)).toContain("Pending appeal");
    await press(
      byProp(renderer, "accessibilityLabel", "Show pending appeals reports")[0],
    );
    expect(fixture.listInputs.at(-1)).toMatchObject({
      circleId: 3,
      viewerScope: 9,
      filter: "pending_appeals",
      limit: 20,
    });
  });
  it("opens an initial selected case through a matching protected detail read", async () => {
    const renderer = await renderTree(
      createElement(ModerationWorkspace, {
        circleId: 3,
        viewerId: 9,
        initialCaseId: 5,
        onBack: fixture.onBack,
      }),
    );
    expect(fixture.detailInputs.at(-1)).toEqual({
      circleId: 3,
      viewerScope: 9,
      caseId: 5,
    });
    expect(allText(renderer)).toContain("REPORT CASE");
  });
  it("lists the open reports with filter chips and a back control", async () => {
    fixture.queuePages = [
      page([makeCase(), makeCase({ id: 6, status: "kept", reportCount: 1 })]),
    ];
    const renderer = await mount();
    expect(allText(renderer)).toContain("CIRCLE CARE");
    expect(
      byProp(renderer, "accessibilityLabel", "Open report case 5"),
    ).toHaveLength(1);
    expect(
      byProp(renderer, "accessibilityLabel", "Open report case 6"),
    ).toHaveLength(1);
    expect(allText(renderer)).toContain("Kept — final");
    await press(byProp(renderer, "accessibilityLabel", "Back to circle")[0]);
    expect(fixture.onBack).toHaveBeenCalledTimes(1);
    expect(snapshotTree(renderer)).toMatchSnapshot();
  });

  it("queries the selected filter", async () => {
    const renderer = await mount();
    expect(fixture.listInputs.at(0)).toMatchObject({
      circleId: 3,
      viewerScope: 9,
      filter: "open",
    });
    const chip = byType(renderer, "Pressable", (node) =>
      String(node.props.accessibilityLabel ?? "").startsWith("Show "),
    );
    expect(chip.length).toBeGreaterThan(1);
    const label = String(chip[chip.length - 1].props.accessibilityLabel);
    await press(chip[chip.length - 1]);
    expect(label).toMatch(/^Show .* reports$/);
    expect(fixture.listInputs.at(-1)).not.toMatchObject({ filter: "open" });
  });

  it("shows the empty, loading and error states", async () => {
    fixture.queuePages = [page([])];
    let renderer = await mount();
    expect(byType(renderer, "Empty")).toHaveLength(1);
    expect(snapshotTree(renderer)).toMatchSnapshot();

    fixture.queuePages = undefined;
    fixture.queueFetched = false;
    fixture.queueFetching = true;
    renderer = await mount();
    expect(byType(renderer, "Loading")).toHaveLength(1);

    fixture.queueFetching = false;
    fixture.queueFetched = true;
    fixture.queueError = new Error("boom");
    renderer = await mount();
    expect(byType(renderer, "Empty")[0].props.title).toBe(
      "We couldn’t load Reports.",
    );
  });

  it("offers more reports when another page exists", async () => {
    fixture.queuePages = [page([makeCase()], { id: 5 })];
    const renderer = await mount();
    const more = byType(
      renderer,
      "Button",
      (node) => node.props.title === "Show more reports",
    );
    expect(more).toHaveLength(1);
    await press(more[0]);
    expect(fixture.fetchNextPage).toHaveBeenCalledTimes(1);
  });

  it("locks the screen when the server denies moderation access", async () => {
    fixture.queuePages = undefined;
    fixture.queueError = { data: { code: "FORBIDDEN" } };
    const renderer = await mount();
    const empty = byType(renderer, "Empty")[0];
    expect(empty.props.title).toBe("Your moderation access changed.");
    expect(
      byProp(renderer, "accessibilityLabel", "Open report case 5"),
    ).toHaveLength(0);
    expect(snapshotTree(renderer)).toMatchSnapshot();
    const refresh = byType(
      renderer,
      "Button",
      (node) => node.props.title === "Refresh permissions",
    )[0];
    await press(refresh);
    expect(fixture.refetchQueue).toHaveBeenCalled();
  });
});

describe("moderation workspace case detail", () => {
  it("opens a case, shows the report and returns to the queue", async () => {
    const renderer = await mount();
    await openCase(renderer);
    expect(fixture.detailInputs.at(-1)).toMatchObject({
      circleId: 3,
      viewerScope: 9,
      caseId: 5,
    });
    expect(allText(renderer)).toContain("REPORT CASE");
    expect(byType(renderer, "PostCard")).toHaveLength(1);
    expect(
      byProp(renderer, "accessibilityLabel", "Resolution note"),
    ).toHaveLength(1);
    expect(snapshotTree(renderer)).toMatchSnapshot();
    await press(
      byProp(renderer, "accessibilityLabel", "Back to Reports queue")[0],
    );
    expect(allText(renderer)).not.toContain("REPORT CASE");
    expect(
      byProp(renderer, "accessibilityLabel", "Open report case 5"),
    ).toHaveLength(1);
  });

  it("shows loading and error states for the detail", async () => {
    fixture.detail = undefined;
    fixture.detailFetching = true;
    fixture.detailFetched = false;
    let renderer = await mount();
    await openCase(renderer);
    expect(byType(renderer, "Loading")).toHaveLength(1);

    fixture.detailFetching = false;
    fixture.detailFetched = true;
    fixture.detailError = new Error("nope");
    renderer = await mount();
    await openCase(renderer);
    expect(byType(renderer, "Empty").map((node) => node.props.title)).toContain(
      "We couldn’t load this report.",
    );
  });

  it("explains a self-review block without offering decisions", async () => {
    fixture.detail = makeDetail({
      canResolve: false,
      blockedReason: "self_review",
    });
    const renderer = await mount();
    await openCase(renderer);
    expect(allText(renderer)).toContain("You can’t review your own moment.");
    expect(byProp(renderer, "accessibilityLabel", "Keep moment")).toHaveLength(
      0,
    );
    expect(snapshotTree(renderer)).toMatchSnapshot();
  });

  it("shows a final case as resolved with no controls", async () => {
    fixture.detail = makeDetail({
      status: "kept",
      canResolve: false,
      blockedReason: "resolved",
    });
    const renderer = await mount();
    await openCase(renderer);
    expect(byProp(renderer, "accessibilityLabel", "Keep moment")).toHaveLength(
      0,
    );
    expect(snapshotTree(renderer)).toMatchSnapshot();
  });
});

describe("moderation workspace decisions", () => {
  it("records a Keep decision with the bounded note and refreshes the case", async () => {
    const renderer = await mount();
    await openCase(renderer);
    await typeText(
      byProp(renderer, "accessibilityLabel", "Resolution note")[0],
      "  looks fine  ",
    );
    expect(
      byProp(renderer, "accessibilityLabel", "Resolution note")[0].props.value,
    ).toBe("  looks fine  ");
    await press(byProp(renderer, "accessibilityLabel", "Keep moment")[0]);
    await flush();
    expect(fixture.resolve).toHaveBeenCalledWith({
      circleId: 3,
      viewerScope: 9,
      caseId: 5,
      decision: "keep",
      note: "looks fine",
    });
    expect(fixture.invalidateViews).toHaveBeenCalledTimes(1);
    expect(fixture.refetchDetail).toHaveBeenCalled();
    expect(fixture.refetchQueue).toHaveBeenCalled();
    expect(fixture.invalidateFeeds).toHaveBeenCalledTimes(1);
    expect(statusMessage(renderer)).toBe("Keep decision recorded.");
    expect(
      byProp(renderer, "accessibilityLabel", "Resolution note")[0].props.value,
    ).toBe("");
  });

  it("asks for confirmation on web before removing", async () => {
    const renderer = await mount();
    await openCase(renderer);
    await press(byProp(renderer, "accessibilityLabel", "Remove moment")[0]);
    expect(fixture.resolve).not.toHaveBeenCalled();
    expect(
      byProp(renderer, "accessibilityLabel", "Confirm removal"),
    ).toHaveLength(1);
    expect(snapshotTree(renderer)).toMatchSnapshot();

    await press(
      byType(renderer, "Button", (node) => node.props.title === "Cancel")[0],
    );
    expect(
      byProp(renderer, "accessibilityLabel", "Confirm removal"),
    ).toHaveLength(0);

    await press(byProp(renderer, "accessibilityLabel", "Remove moment")[0]);
    await press(
      byType(
        renderer,
        "Button",
        (node) => node.props.title === "Confirm Remove",
      )[0],
    );
    await flush();
    expect(fixture.resolve).toHaveBeenCalledWith(
      expect.objectContaining({ caseId: 5, decision: "remove" }),
    );
    expect(statusMessage(renderer)).toBe("Remove decision recorded.");
  });

  it("uses a native alert for removal off the web", async () => {
    fixture.os = "ios";
    const renderer = await mount();
    await openCase(renderer);
    await press(byProp(renderer, "accessibilityLabel", "Remove moment")[0]);
    expect(fixture.alert).toHaveBeenCalledTimes(1);
    const [title, , buttons] = fixture.alert.mock.calls[0] as [
      string,
      string,
      { text: string; onPress?: () => void }[],
    ];
    expect(title).toBe("Remove this moment?");
    expect(buttons.map((button) => button.text)).toEqual(["Cancel", "Remove"]);
    expect(
      byProp(renderer, "accessibilityLabel", "Confirm removal"),
    ).toHaveLength(0);
    await vi.waitFor(() => undefined);
    buttons[1].onPress?.();
    await flush();
    expect(fixture.resolve).toHaveBeenCalledWith(
      expect.objectContaining({ decision: "remove" }),
    );
  });

  it("bounds the note to the character limit as the reviewer types", async () => {
    const renderer = await mount();
    await openCase(renderer);
    await typeText(
      byProp(renderer, "accessibilityLabel", "Resolution note")[0],
      "x".repeat(2000),
    );
    expect(
      byProp(renderer, "accessibilityLabel", "Resolution note")[0].props.value,
    ).toBe("x".repeat(500));
    expect(allText(renderer)).toContain("500/500");
    await press(byProp(renderer, "accessibilityLabel", "Keep moment")[0]);
    await flush();
    expect(fixture.resolve).toHaveBeenCalledWith(
      expect.objectContaining({ note: "x".repeat(500) }),
    );
  });

  it("keeps the note and reports a recoverable failure", async () => {
    fixture.resolve.mockImplementation(async () => {
      throw new Error("offline");
    });
    const renderer = await mount();
    await openCase(renderer);
    await typeText(
      byProp(renderer, "accessibilityLabel", "Resolution note")[0],
      "keep me",
    );
    await press(byProp(renderer, "accessibilityLabel", "Keep moment")[0]);
    await flush();
    expect(statusMessage(renderer)).toBe(
      "We couldn’t record that decision. Please try again.",
    );
    expect(
      byProp(renderer, "accessibilityLabel", "Resolution note")[0].props.value,
    ).toBe("keep me");
    // Controls are released again so the reviewer can retry.
    expect(
      byProp(renderer, "accessibilityLabel", "Keep moment")[0].props.disabled,
    ).toBe(false);
  });

  it("refreshes after a competing decision and still shows the failure", async () => {
    fixture.resolve.mockImplementation(async () => {
      throw { data: { code: "CONFLICT" } };
    });
    const renderer = await mount();
    await openCase(renderer);
    await press(byProp(renderer, "accessibilityLabel", "Keep moment")[0]);
    await flush();
    expect(fixture.invalidateViews).toHaveBeenCalled();
    expect(statusMessage(renderer)).toContain(
      "We couldn’t record that decision.",
    );
  });

  it("locks the case when the decision is denied as an authority loss", async () => {
    fixture.resolve.mockImplementation(async () => {
      throw { data: { code: "FORBIDDEN" } };
    });
    const renderer = await mount();
    await openCase(renderer);
    await typeText(
      byProp(renderer, "accessibilityLabel", "Resolution note")[0],
      "draft",
    );
    await press(byProp(renderer, "accessibilityLabel", "Keep moment")[0]);
    await flush();
    expect(byProp(renderer, "accessibilityLabel", "Keep moment")).toHaveLength(
      0,
    );
    expect(byType(renderer, "Empty").map((node) => node.props.title)).toContain(
      "Your moderation access changed.",
    );
    expect(snapshotTree(renderer)).toMatchSnapshot();
  });

  it("ignores decisions while one is already being recorded", async () => {
    let release!: () => void;
    fixture.resolve.mockImplementation(
      () =>
        new Promise((resolve) => {
          release = () => resolve({ ok: true });
        }),
    );
    const renderer = await mount();
    await openCase(renderer);
    await press(byProp(renderer, "accessibilityLabel", "Keep moment")[0]);
    expect(statusMessage(renderer)).toBe("Recording Keep decision…");
    await press(byProp(renderer, "accessibilityLabel", "Keep moment")[0]);
    expect(fixture.resolve).toHaveBeenCalledTimes(1);
    expect(
      byProp(renderer, "accessibilityLabel", "Keep moment")[0].props.disabled,
    ).toBe(true);
    release();
    await flush();
    await flush();
    expect(statusMessage(renderer)).toBe("Keep decision recorded.");
  });
});

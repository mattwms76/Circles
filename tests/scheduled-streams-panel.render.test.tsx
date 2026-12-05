import { beforeEach, describe, expect, it, vi } from "vitest";
import { createElement, useEffect } from "react";
import { act } from "react-test-renderer";
import { formatAbsoluteScheduledStart } from "../lib/stream-schedule-options";
import {
  allText,
  byProp,
  byType,
  flush,
  press,
  renderTree,
  rerender,
  type,
} from "./helpers/render-tree";

const fixture = vi.hoisted(() => ({
  actor: 3,
  generation: 1,
  admitted: true,
  circleAllowed: true,
  circleError: false,
  scheduleError: false,
  error: undefined as unknown,
  circleFailure: undefined as unknown,
  fetched: true,
  loading: false,
  fetching: false,
  items: [] as {
    id: number;
    hostId: number;
    title: string;
    circleId: number | null;
    startsAt: string;
    reminderSentAt: string | null;
  }[],
  router: { push: vi.fn() },
  schedule: vi.fn(),
  cancel: vi.fn(),
  start: vi.fn(),
  refetch: vi.fn(),
}));
vi.mock("react-native", () => ({
  AppState: { addEventListener: () => ({ remove: vi.fn() }) },
  Pressable: "Pressable",
  View: "View",
}));
vi.mock("@/components/status-message", () => ({
  StatusMessage: ({ message }: { message: string | null }) =>
    message ? createElement("StatusMessage", { message }, message) : null,
}));
vi.mock("expo-router", () => ({
  useRouter: () => fixture.router,
  useFocusEffect: (callback: () => void) => useEffect(callback, [callback]),
}));
vi.mock("@/components/circles-ui", () => ({
  Button: "Button",
  Heading: "Heading",
  Input: "Input",
  Loading: "Loading",
  T: "T",
  C: {},
  s: {},
}));
vi.mock("@/hooks/circles-context", () => ({
  useCircles: () => ({ user: { id: fixture.actor } }),
}));
vi.mock("@/hooks/use-live-credential-generation", () => ({
  useLiveCredentialGeneration: () => fixture.generation,
}));
vi.mock("@/lib/credential-admission", () => ({
  credentialAdmission: {
    isGenerationAdmitted: (generation: number) =>
      fixture.admitted && generation === fixture.generation,
  },
}));
vi.mock("@/lib/i18n/use-locale", () => ({ useLocale: () => "en" }));
vi.mock("@/hooks/server/use-scheduled-streams", () => ({
  useScheduledStreams: ({ circleId }: { circleId: number | null }) => ({
    upcoming: {
      data: fixture.items,
      isFetchedAfterMount: fixture.fetched,
      isFetching: fixture.fetching,
      isError: fixture.scheduleError,
      error: fixture.error,
      isLoading: fixture.loading,
      refetch: fixture.refetch,
    },
    circles: {
      data: {
        pages: [
          { items: [{ id: 9, name: "Crew", joined: true, role: "member" }] },
        ],
      },
      isError: false,
      isLoading: false,
    },
    circle: {
      data: {
        id: circleId,
        name: "Crew",
        joined: fixture.circleAllowed,
        role: "member",
      },
      isFetchedAfterMount: true,
      isFetching: false,
      isError: fixture.circleError,
      error: fixture.circleFailure,
      refetch: fixture.refetch,
    },
    schedule: { mutateAsync: fixture.schedule, isPending: false },
    cancel: { mutateAsync: fixture.cancel, isPending: false },
    start: { mutateAsync: fixture.start, isPending: false },
  }),
}));
const { ScheduledStreamsPanel } =
  await import("../components/live/scheduled-streams-panel");
const button = (
  tree: Awaited<ReturnType<typeof renderTree>>,
  title: string,
  last = false,
) => {
  const nodes = byProp(tree, "title", title);
  return (last ? nodes.at(-1) : nodes[0])!;
};
const mount = (circleId?: number, creationEnabled = true) =>
  renderTree(
    createElement(ScheduledStreamsPanel, {
      enabled: true,
      circleId,
      creationEnabled,
    }),
  );
const close = (tree: Awaited<ReturnType<typeof renderTree>>) =>
  act(() => tree.unmount());

beforeEach(() => {
  vi.clearAllMocks();
  fixture.actor = 3;
  fixture.generation = 1;
  fixture.admitted = true;
  fixture.circleAllowed = true;
  fixture.circleError = false;
  fixture.scheduleError = false;
  fixture.fetching = false;
  fixture.error = undefined;
  fixture.circleFailure = undefined;
  fixture.fetched = true;
  fixture.loading = false;
  fixture.items = [
    {
      id: 8,
      hostId: 3,
      title: "Crew plan",
      circleId: 9,
      startsAt: new Date(Date.now() + 3_600_000).toISOString(),
      reminderSentAt: null,
    },
    {
      id: 10,
      hostId: 3,
      title: "Global plan",
      circleId: null,
      startsAt: new Date(Date.now() + 3_600_000).toISOString(),
      reminderSentAt: "2026-12-05T10:00:00Z",
    },
  ];
  fixture.schedule.mockImplementation(async (input) => ({
    hostId: fixture.actor,
    circleId: input.circleId ?? null,
  }));
  fixture.cancel.mockResolvedValue({ success: true });
  fixture.start.mockImplementation(async (input) => ({
    id: 71,
    host: { id: fixture.actor },
    circleId: input.circleId ?? null,
  }));
  fixture.refetch.mockImplementation(async () => ({
    isError: false,
    data: fixture.items,
  }));
});

describe("mounted scheduling controls (typed transport mocked; no native/provider proof)", () => {
  it("keeps circle and global own plans in the lobby and opens a different audience without starting", async () => {
    const tree = await mount();
    expect(allText(tree)).toContain("Crew plan");
    expect(allText(tree)).toContain("Global plan");
    expect(button(tree, "Start this schedule").props.disabled).toBe(true);
    await press(button(tree, "Open this scheduled audience"));
    expect(fixture.router.push).toHaveBeenCalledWith(
      "/live/schedule?circleId=9",
    );
    expect(fixture.start).not.toHaveBeenCalled();
    await close(tree);
  });
  it("submits exact circle scope and trimmed title only after explicit schedule", async () => {
    const tree = await mount(9);
    expect(fixture.schedule).not.toHaveBeenCalled();
    expect(fixture.start).not.toHaveBeenCalled();
    expect(allText(tree)).toContain("Crew plan");
    expect(allText(tree)).not.toContain("Global plan");
    expect(
      byType(tree, "Pressable").some((node) =>
        node.children.includes("Global live"),
      ),
    ).toBe(false);
    await type(byType(tree, "Input")[0]!, "  A warm moment  ");
    await press(button(tree, "Schedule"));
    await flush();
    expect(fixture.schedule).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "A warm moment",
        circleId: 9,
        viewerScope: 3,
      }),
    );
    expect(allText(tree)).toContain("Schedule saved");
    await close(tree);
  });
  it("offers explicit circle selection in the global lobby and submits circleId", async () => {
    const tree = await mount();
    const picker = byType(tree, "Pressable").find(
      (node) => node.props.accessibilityState?.selected === false,
    )!;
    await press(picker);
    await press(button(tree, "Crew"));
    await type(byType(tree, "Input")[0]!, "Circle show");
    await press(button(tree, "Schedule"));
    await flush();
    expect(fixture.schedule).toHaveBeenCalledWith(
      expect.objectContaining({ circleId: 9 }),
    );
    await close(tree);
  });
  it("starts the exact selected schedule only after confirmation, not a different global plan", async () => {
    const tree = await mount(9);
    await press(button(tree, "Start this schedule"));
    expect(fixture.start).not.toHaveBeenCalled();
    await press(button(tree, "Start this schedule", true));
    await flush();
    expect(fixture.start).toHaveBeenCalledWith({
      title: "Crew plan",
      circleId: 9,
      scheduledStreamId: 8,
      viewerScope: 3,
    });
    expect(fixture.router.push).toHaveBeenCalledWith("/live/71");
    await close(tree);
  });
  it("cancel confirmation can be dismissed without a write; accepted cancel carries own ID", async () => {
    const tree = await mount(9, false);
    expect(button(tree, "Start this schedule").props.disabled).toBe(true);
    await press(button(tree, "Cancel"));
    expect(fixture.cancel).not.toHaveBeenCalled();
    await press(button(tree, "Keep schedule"));
    expect(fixture.cancel).not.toHaveBeenCalled();
    await press(button(tree, "Cancel"));
    await press(button(tree, "Cancel schedule"));
    await flush();
    expect(fixture.cancel).toHaveBeenCalledWith({ id: 8, viewerScope: 3 });
    await close(tree);
  });
  it("denial overrides cached circle authority and schedule errors hide stale schedule titles", async () => {
    fixture.circleError = true;
    fixture.circleFailure = { data: { code: "FORBIDDEN" } };
    const tree = await mount(9);
    expect(button(tree, "Schedule").props.disabled).toBe(true);
    expect(byProp(tree, "title", "Start this schedule")).toHaveLength(0);
    fixture.scheduleError = true;
    await rerender(
      tree,
      createElement(ScheduledStreamsPanel, { enabled: true, circleId: 9 }),
    );
    expect(allText(tree)).not.toContain("Crew plan");
    expect(allText(tree)).toContain("unavailable for this account");
    await close(tree);
  });
  it("reports reminder attempts, never claims delivery, and retains ambiguous draft until refresh", async () => {
    fixture.schedule.mockRejectedValueOnce(new Error("lost response"));
    const tree = await mount();
    expect(allText(tree)).toContain("This does not confirm delivery");
    await type(byType(tree, "Input")[0]!, "Keep my draft");
    await press(button(tree, "Schedule"));
    await flush();
    expect(byType(tree, "Input")[0]!.props.value).toBe("Keep my draft");
    expect(button(tree, "Schedule").props.disabled).toBe(true);
    expect(allText(tree)).toContain("server may already have saved it");
    await press(button(tree, "Refresh schedules"));
    await flush();
    expect(button(tree, "Schedule").props.disabled).toBe(false);
    await close(tree);
  });
  it("late old-account start cannot navigate or clear replacement draft", async () => {
    let settle!: (value: unknown) => void;
    fixture.start.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          settle = resolve;
        }),
    );
    const tree = await mount(9);
    await press(button(tree, "Start this schedule"));
    await press(button(tree, "Start this schedule", true));
    fixture.actor = 4;
    fixture.generation = 2;
    await rerender(
      tree,
      createElement(ScheduledStreamsPanel, { enabled: true, circleId: 9 }),
    );
    await type(byType(tree, "Input")[0]!, "Replacement draft");
    await act(async () => {
      settle({ id: 71, host: { id: 3 }, circleId: 9 });
    });
    expect(fixture.router.push).not.toHaveBeenCalled();
    expect(byType(tree, "Input")[0]!.props.value).toBe("Replacement draft");
    await close(tree);
  });
  it("late unmounted completion cannot navigate", async () => {
    let settle!: (value: unknown) => void;
    fixture.start.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          settle = resolve;
        }),
    );
    const tree = await mount(9);
    await press(button(tree, "Start this schedule"));
    await press(button(tree, "Start this schedule", true));
    await close(tree);
    await act(async () => {
      settle({ id: 71, host: { id: 3 }, circleId: 9 });
    });
    expect(fixture.router.push).not.toHaveBeenCalled();
  });
});

describe("D2 truthful list/cancel and submit-clock recovery", () => {
  it("separates initial loading, empty success, and initial failure without showing cached authority", async () => {
    fixture.fetched = false;
    fixture.loading = true;
    const tree = await mount();
    expect(allText(tree)).toContain("Loading your schedules");
    expect(allText(tree)).not.toContain("No upcoming schedules");
    expect(allText(tree)).not.toContain("Crew plan");
    fixture.loading = false;
    fixture.scheduleError = true;
    await rerender(
      tree,
      createElement(ScheduledStreamsPanel, { enabled: true }),
    );
    expect(allText(tree)).toContain("couldn’t load your schedules");
    expect(allText(tree)).not.toContain("No upcoming schedules");
    fixture.scheduleError = false;
    fixture.fetched = true;
    fixture.items = [];
    await rerender(
      tree,
      createElement(ScheduledStreamsPanel, { enabled: true }),
    );
    expect(allText(tree)).toContain("No upcoming schedules");
    await close(tree);
  });
  it("retains successful rows during refetch and transient failure, with paused authority and retry", async () => {
    const tree = await mount();
    fixture.fetching = true;
    await rerender(
      tree,
      createElement(ScheduledStreamsPanel, { enabled: true }),
    );
    expect(allText(tree)).toContain("Crew plan");
    expect(allText(tree)).toContain("Refreshing schedules");
    expect(button(tree, "Start this schedule").props.disabled).toBe(true);
    fixture.fetching = false;
    fixture.scheduleError = true;
    fixture.error = { data: { code: "INTERNAL_SERVER_ERROR" } };
    await rerender(
      tree,
      createElement(ScheduledStreamsPanel, { enabled: true }),
    );
    expect(allText(tree)).toContain("Crew plan");
    expect(allText(tree)).toContain("Previously loaded plans are shown");
    expect(button(tree, "Cancel").props.disabled).toBe(true);
    await press(button(tree, "Refresh schedules"));
    expect(fixture.refetch).toHaveBeenCalled();
    await close(tree);
  });
  it("explicit schedule denial erases rows; replacement account cannot adopt the cache", async () => {
    const tree = await mount();
    fixture.scheduleError = true;
    fixture.error = { data: { code: "UNAUTHORIZED" } };
    await rerender(
      tree,
      createElement(ScheduledStreamsPanel, { enabled: true }),
    );
    expect(allText(tree)).not.toContain("Crew plan");
    expect(allText(tree)).toContain("unavailable for this account");
    fixture.actor = 4;
    fixture.generation = 2;
    fixture.error = undefined;
    fixture.scheduleError = false;
    fixture.fetching = true;
    await rerender(
      tree,
      createElement(ScheduledStreamsPanel, { enabled: true }),
    );
    expect(allText(tree)).not.toContain("Crew plan");
    await close(tree);
  });
  it("delayed cancellation keeps its row until confirmed success and shows target-only pending", async () => {
    let settle!: (value: unknown) => void;
    fixture.cancel.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          settle = resolve;
        }),
    );
    const tree = await mount();
    await press(button(tree, "Cancel"));
    await press(button(tree, "Cancel schedule"));
    expect(allText(tree)).toContain("Crew plan");
    expect(button(tree, "Cancel schedule").props.loading).toBe(true);
    expect(fixture.cancel).toHaveBeenCalledTimes(1);
    await act(async () => {
      settle({ success: true });
      await Promise.resolve();
    });
    expect(allText(tree)).not.toContain("Crew plan");
    expect(allText(tree)).toContain("Global plan");
    expect(allText(tree)).toContain("Schedule cancelled");
    await close(tree);
  });
  it("cancel failure is item-scoped and retry checks current target before another write", async () => {
    fixture.cancel.mockRejectedValueOnce(new Error("lost response"));
    const tree = await mount();
    await type(byType(tree, "Input")[0]!, "Keep title");
    await press(button(tree, "Cancel"));
    await press(button(tree, "Cancel schedule"));
    expect(allText(tree)).toContain("Crew plan");
    expect(allText(tree)).toContain("Cancellation is not confirmed");
    expect(byProp(tree, "title", "Check and retry cancellation")).toHaveLength(
      1,
    );
    expect(
      button(tree, "Check and retry cancellation").props.accessibilityLabel,
    ).toContain("Crew plan");
    expect(button(tree, "Schedule").props.disabled).toBe(false);
    expect(byType(tree, "Input")[0]!.props.value).toBe("Keep title");
    await press(button(tree, "Check and retry cancellation"));
    await flush();
    expect(fixture.cancel).toHaveBeenCalledTimes(2);
    expect(fixture.refetch.mock.invocationCallOrder[0]).toBeLessThan(
      fixture.cancel.mock.invocationCallOrder[1],
    );
    expect(fixture.cancel.mock.calls[1][0]).toEqual({ id: 8, viewerScope: 3 });
    expect(allText(tree)).not.toContain("Crew plan");
    await close(tree);
  });
  it("a missing/started row on retry is not reported as a cancellation", async () => {
    fixture.cancel.mockRejectedValueOnce({ data: { code: "NOT_FOUND" } });
    const tree = await mount();
    await press(button(tree, "Cancel"));
    await press(button(tree, "Cancel schedule"));
    expect(allText(tree)).toContain("Crew plan");
    fixture.refetch.mockImplementationOnce(async () => {
      fixture.items = fixture.items.filter((item) => item.id !== 8);
      return { isError: false, data: fixture.items };
    });
    await press(button(tree, "Check and retry cancellation"));
    expect(fixture.cancel).toHaveBeenCalledTimes(1);
    expect(allText(tree)).toContain("may have started or been cancelled");
    expect(allText(tree)).not.toContain("Schedule cancelled.");
    await close(tree);
  });
  it("failed target check cannot replay cancellation and leaves the row and retry", async () => {
    fixture.cancel.mockRejectedValueOnce(new Error("lost"));
    const tree = await mount();
    await press(button(tree, "Cancel"));
    await press(button(tree, "Cancel schedule"));
    fixture.refetch.mockResolvedValueOnce({
      isError: true,
      data: fixture.items,
    });
    await press(button(tree, "Check and retry cancellation"));
    expect(fixture.cancel).toHaveBeenCalledTimes(1);
    expect(allText(tree)).toContain("Crew plan");
    expect(allText(tree)).toContain("Cancellation is not confirmed");
    await close(tree);
  });
  it("non-success cancellation reply retains the item, while failed success-following refetch cannot undo success", async () => {
    fixture.cancel.mockResolvedValueOnce({ success: false });
    const tree = await mount();
    await press(button(tree, "Cancel"));
    await press(button(tree, "Cancel schedule"));
    expect(allText(tree)).toContain("Crew plan");
    fixture.refetch.mockImplementationOnce(async () => ({
      isError: false,
      data: fixture.items,
    }));
    fixture.refetch.mockImplementationOnce(async () => {
      fixture.scheduleError = true;
      return { isError: true, data: fixture.items };
    });
    await press(button(tree, "Check and retry cancellation"));
    expect(allText(tree)).not.toContain("Crew plan");
    expect(allText(tree)).toContain("Schedule cancelled");
    expect(allText(tree)).toContain("Previously loaded plans are shown");
    await close(tree);
  });
  it("late old-account cancellation does not remove B rows or display A success", async () => {
    let settle!: (value: unknown) => void;
    fixture.cancel.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          settle = resolve;
        }),
    );
    const tree = await mount();
    await press(button(tree, "Cancel"));
    await press(button(tree, "Cancel schedule"));
    fixture.actor = 4;
    fixture.generation = 2;
    fixture.items = [{ ...fixture.items[0], hostId: 4, title: "B plan" }];
    await rerender(
      tree,
      createElement(ScheduledStreamsPanel, { enabled: true }),
    );
    await act(async () => {
      settle({ success: true });
      await Promise.resolve();
    });
    expect(allText(tree)).toContain("B plan");
    expect(allText(tree)).not.toContain("Schedule cancelled");
    expect(fixture.refetch).not.toHaveBeenCalled();
    await close(tree);
  });
  it("submission re-resolves relative preset after delay and preview updates at midnight without title loss", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2027, 5, 1, 23, 58));
    const tree = await mount();
    await type(byType(tree, "Input")[0]!, "Late title");
    expect(allText(tree)).toContain(
      `Planned start: ${formatAbsoluteScheduledStart(new Date(2027, 5, 2, 0, 58))}`,
    );
    expect(allText(tree)).toContain("Tomorrow at 8pm");
    vi.setSystemTime(new Date(2027, 5, 2, 0, 10));
    await act(() => {
      vi.advanceTimersByTime(30_000);
    });
    expect(allText(tree)).toContain(
      `Planned start: ${formatAbsoluteScheduledStart(new Date(Date.now() + 3_600_000))}`,
    );
    expect(allText(tree)).toContain("Tonight at 8pm");
    expect(byType(tree, "Input")[0]!.props.value).toBe("Late title");
    await press(button(tree, "Schedule"));
    const sent = new Date(fixture.schedule.mock.calls[0][0].startsAt);
    expect(sent.getTime() - Date.now()).toBe(3_600_000);
    await close(tree);
    vi.useRealTimers();
  });
});

it("D2 revoked credential admission hides cached plans and blocks scheduling before any write", async () => {
  const tree = await mount();
  await type(byType(tree, "Input")[0]!, "Retained local title");
  fixture.admitted = false;
  await rerender(tree, createElement(ScheduledStreamsPanel, { enabled: true }));
  expect(allText(tree)).not.toContain("Crew plan");
  expect(allText(tree)).toContain("unavailable for this account");
  expect(button(tree, "Schedule").props.disabled).toBe(true);
  await press(button(tree, "Schedule"));
  expect(fixture.schedule).not.toHaveBeenCalled();
  expect(byType(tree, "Input")[0]!.props.value).toBe("Retained local title");
  await close(tree);
});

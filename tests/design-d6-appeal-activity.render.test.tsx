import React from "react";
import { act, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  renderTree,
  byProp,
  byType,
  press,
  type,
  allText,
  flush,
  rerender,
} from "./helpers/render-tree";
import { d6Copy } from "../lib/design-d6-copy";
import {
  appealDraftState,
  overturnedAppealCopy,
} from "../lib/design-d6-appeal-outcome";
import { setLocale } from "../lib/i18n";
import type { ActivityTarget, ActivityUnread } from "../shared/activity";
import type {
  ModerationAppeal,
  ModerationContentOutcome,
} from "../shared/moderation";
const f = vi.hoisted(() => ({
  actor: 9101,
  generation: 1,
  enabled: true,
  target: null as ActivityTarget | null,
  unread: undefined as ActivityUnread | undefined,
  unreadError: false,
  unreadFetched: true,
  unreadFetching: false,
  cursor: null as { beforeId: number } | null,
  author: vi.fn(),
  moderator: vi.fn(),
  changed: vi.fn(),
  confirm: vi.fn(),
  refresh: vi.fn(),
  push: vi.fn(),
  callbacks: [] as { onSuccess: () => void; onError: () => void }[],
}));
vi.mock("react-native", () => ({
  View: "View",
  Pressable: "Pressable",
  StyleSheet: { create: (v: unknown) => v },
}));
vi.mock("expo-router", () => ({
  useRouter: () => ({ push: f.push }),
  useLocalSearchParams: () => ({ id: "9501" }),
}));
vi.mock("../components/app-shell", () => ({ AppShell: "AppShell" }));
vi.mock("../components/post-card", () => ({ PostCard: "PostCard" }));
vi.mock("../components/circles-ui", () => ({
  Heading: "Heading",
  Input: "Input",
  T: "T",
  Button: "Button",
  C: {},
  Empty: "Empty",
  Icon: "Icon",
  Loading: "Loading",
  ago: () => "1h ago",
  s: {},
}));
vi.mock("../components/status-message", () => ({
  StatusMessage: "StatusMessage",
}));
vi.mock("../components/safety-actions", () => ({ confirmAction: f.confirm }));
vi.mock("../lib/credential-admission", () => ({
  credentialAdmission: {
    getSnapshot: () => ({ admitted: f.enabled, generation: f.generation }),
    isGenerationAdmitted: (g: number) => f.enabled && g === f.generation,
  },
}));
vi.mock("../hooks/circles-context", () => ({
  useCircles: () => ({ user: { id: f.actor }, authState: "authenticated" }),
}));
vi.mock("../hooks/server/use-activity-detail-data", () => ({
  useActivityDetailData: () => ({
    target: {
      data: f.target,
      isError: false,
      isFetchedAfterMount: true,
      isFetching: !f.enabled,
      refetch: f.refresh,
    },
    markRead: { mutateAsync: vi.fn() },
    utils: {
      activity: {
        list: { invalidate: vi.fn() },
        unreadCount: { invalidate: vi.fn() },
      },
    },
  }),
}));
vi.mock("../hooks/server/use-activity-inbox-data", () => ({
  useActivityInboxData: () => ({
    list: {
      data: {
        pages: [
          {
            viewerId: f.actor,
            items: [
              {
                id: 9501,
                kind: "moderation_post_removed",
                createdAt: "2026-01-01",
                readAt: null,
                available: true,
                actorName: null,
                circleName: null,
              },
            ],
            nextCursor: f.cursor,
          },
        ],
      },
      isError: false,
      isFetchedAfterMount: true,
      isFetching: false,
      refetch: vi.fn(),
    },
    unread: {
      data: f.unread,
      isError: f.unreadError,
      isFetchedAfterMount: f.unreadFetched,
      isFetching: f.unreadFetching,
      refetch: vi.fn(),
    },
    markRead: { mutateAsync: vi.fn() },
    markAllRead: { mutateAsync: vi.fn() },
    utils: {
      activity: {
        list: { invalidate: vi.fn() },
        unreadCount: { invalidate: vi.fn() },
      },
    },
  }),
}));
vi.mock("../hooks/server/use-moderation-target-card-data", () => ({
  useModerationTargetCardData: () => ({
    submitAppeal: {
      mutate: (
        input: unknown,
        callbacks: { onSuccess: () => void; onError: () => void },
      ) => {
        f.author(input);
        f.callbacks.push(callbacks);
      },
    },
  }),
}));
vi.mock("../hooks/server/use-appeal-section-data", () => ({
  useAppealSectionData: () => ({
    decide: {
      mutate: (
        input: unknown,
        callbacks: { onSuccess: () => void; onError: () => void },
      ) => {
        f.moderator(input);
        f.callbacks.push(callbacks);
      },
    },
  }),
}));
const { ActivityDetail } = await import("../app/updates/[id]");
const { ActivityInbox } = await import("../app/updates/index");
const { AppealSection, CaseRow } =
  await import("../components/moderation-workspace-parts");
const { ModerationReportSummary } =
  await import("../components/moderation-workspace/moderation-report-summary");
let tree: ReactTestRenderer | null = null;
const appeal: ModerationAppeal = {
  id: 1,
  caseId: 9501,
  status: "pending",
  reason: "Reconsider",
  createdAt: "2026-01-01",
  decidedAt: null,
  decisionNote: null,
};
const caseItem = {
  id: 9501,
  circleId: 9202,
  postId: 9401,
  status: "removed" as const,
  reportCount: 2,
  createdAt: "2026-01-01",
  lastReportedAt: "2026-01-01",
  resolvedAt: null,
  canResolve: false,
  blockedReason: "resolved" as const,
};
function authorTarget(
  status: "pending" | "upheld" | "overturned" | null = null,
  outcome?: ModerationContentOutcome,
): ActivityTarget {
  return {
    viewerId: f.actor,
    activityId: 9501,
    target: {
      type: "moderation",
      caseId: 9501,
      circleId: 9202,
      canAppeal: status === null,
      appealStatus: status,
      hold: null,
      ...(outcome ? { contentOutcome: outcome } : {}),
    },
  };
}
async function mountAuthor() {
  f.target = authorTarget();
  tree = await renderTree(
    <ActivityDetail viewerId={f.actor} activityId={9501} />,
  );
  return tree;
}
async function mountModerator() {
  tree = await renderTree(
    <AppealSection
      circleId={9202}
      viewerId={f.actor}
      caseId={9501}
      appeal={appeal}
      selfReview={false}
      enabled={f.enabled}
      onDecided={f.changed}
    />,
  );
  return tree;
}
beforeEach(() => {
  setLocale("en");
  vi.resetAllMocks();
  f.actor = 9101;
  f.generation = 1;
  f.enabled = true;
  f.target = null;
  f.unread = { viewerId: f.actor, count: 2, throughId: 9501 };
  f.unreadError = false;
  f.unreadFetched = true;
  f.unreadFetching = false;
  f.cursor = null;
  f.callbacks = [];
  f.confirm.mockResolvedValue(true);
});
afterEach(async () => {
  if (tree) await act(async () => tree!.unmount());
  tree = null;
  setLocale("en");
});
describe("D6 exact shared draft normalization", () => {
  it.each([
    "",
    " \n ",
    "😀".repeat(500),
    "😀".repeat(501),
    "e\u0301".repeat(250),
    "  line one\r\nline two  ",
  ])("counts shared trim/code points without UTF-16 slicing", (value) => {
    const state = appealDraftState(value, 500);
    expect(state.normalized).toBe(value.trim());
    expect(state.count).toBe(Array.from(value.trim()).length);
    expect(state.overLimit).toBe(state.count > 500);
  });
});
describe("D6 author and moderator notes (real mounted hooks, synthetic transport)", () => {
  it.each(["author", "moderator"])(
    "retains 501, performs zero writes and precisely repairs before sending 500 (%s)",
    async (role) => {
      const view =
        role === "author" ? await mountAuthor() : await mountModerator();
      const input = byType(view, "Input")[0];
      await type(input, "  " + "😀".repeat(501) + " \n");
      expect(input.props.value).toBe("  " + "😀".repeat(501) + " \n");
      expect(allText(view)).toContain("501/500");
      expect(
        byProp(
          view,
          "message",
          d6Copy("appealShorten", { excess: 1, max: 500 }),
        ),
      ).toHaveLength(1);
      const action = byProp(
        view,
        "title",
        role === "author" ? "Appeal this removal" : "Overturn",
      )[0];
      expect(action.props.disabled).toBe(true);
      await press(action);
      expect(f.author).not.toHaveBeenCalled();
      expect(f.moderator).not.toHaveBeenCalled();
      await type(input, "  " + "😀".repeat(500) + " \n");
      await press(action);
      expect(role === "author" ? f.author : f.moderator).toHaveBeenCalledWith(
        expect.objectContaining(
          role === "author"
            ? { reason: "😀".repeat(500) }
            : { note: "😀".repeat(500) },
        ),
      );
    },
  );
  it.each(["author", "moderator"])(
    "connection error retains full multiline draft and is distinct from shortening (%s)",
    async (role) => {
      const view =
        role === "author" ? await mountAuthor() : await mountModerator();
      const input = byType(view, "Input")[0];
      await type(input, " first\n\nsecond ");
      await press(
        byProp(
          view,
          "title",
          role === "author" ? "Appeal this removal" : "Overturn",
        )[0],
      );
      await act(async () => f.callbacks[0].onError());
      expect(input.props.value).toBe(" first\n\nsecond ");
      expect(
        byProp(
          view,
          "message",
          d6Copy(
            role === "author" ? "authorAppealError" : "moderatorAppealError",
          ),
        ),
      ).toHaveLength(1);
      expect(
        byType(view, "Button").some((n) => n.props.disabled === false),
      ).toBe(true);
    },
  );
  it("requires nonblank author reason but permits empty optional moderator note", async () => {
    let view = await mountAuthor();
    await type(byType(view, "Input")[0], " \n ");
    await press(byProp(view, "title", "Appeal this removal")[0]);
    expect(f.author).not.toHaveBeenCalled();
    await act(async () => view.unmount());
    tree = null;
    view = await mountModerator();
    await press(byProp(view, "title", "Overturn")[0]);
    expect(f.moderator).toHaveBeenCalledWith(
      expect.objectContaining({ note: "" }),
    );
  });
  it("cancelled uphold is zero writes; fresh authority and credential replacement reject late effects", async () => {
    f.confirm.mockResolvedValue(false);
    const view = await mountModerator();
    await type(byType(view, "Input")[0], "retain");
    await press(byProp(view, "title", "Uphold removal")[0]);
    await flush();
    expect(f.moderator).not.toHaveBeenCalled();
    expect(byType(view, "Input")[0].props.value).toBe("retain");
    await press(byProp(view, "title", "Overturn")[0]);
    f.generation = 2;
    await act(async () => f.callbacks[0].onSuccess());
    expect(f.changed).not.toHaveBeenCalled();
  });
  it("disables note decisions during stale/denied authority without losing safe local draft", async () => {
    const view = await mountModerator();
    await type(byType(view, "Input")[0], "keep");
    f.enabled = false;
    await rerender(
      view,
      <AppealSection
        circleId={9202}
        viewerId={f.actor}
        caseId={9501}
        appeal={appeal}
        selfReview={false}
        enabled={false}
        onDecided={f.changed}
      />,
    );
    await press(byProp(view, "title", "Overturn")[0]);
    expect(f.moderator).not.toHaveBeenCalled();
    expect(byType(view, "Input")[0].props.value).toBe("keep");
  });
});
describe("D6 authoritative appeal outcomes, case identity and neutral activity end", () => {
  it.each([undefined, "unknown", "restored", "unavailable"] as const)(
    "both roles agree based on metadata, not status (%s)",
    async (outcome) => {
      f.target = authorTarget("overturned", outcome);
      tree = await renderTree(
        <ActivityDetail viewerId={f.actor} activityId={9501} />,
      );
      const authorCopy = allText(tree);
      expect(authorCopy).toContain(overturnedAppealCopy(outcome));
      expect(authorCopy).toContain("Case #9501");
      expect(byType(tree, "PostCard")).toHaveLength(0);
      await act(async () => tree!.unmount());
      tree = await renderTree(
        <AppealSection
          circleId={9202}
          viewerId={f.actor}
          caseId={9501}
          appeal={{ ...appeal, status: "overturned" }}
          contentOutcome={outcome}
          selfReview={false}
          onDecided={f.changed}
        />,
      );
      expect(allText(tree)).toContain(overturnedAppealCopy(outcome));
      if (!outcome || outcome === "unknown")
        expect(allText(tree)).not.toMatch(
          /content is available|permanently deleted/,
        );
    },
  );
  it("purged-specific wording requires actual purge evidence", () => {
    expect(overturnedAppealCopy("unavailable")).not.toContain("permanently");
    expect(overturnedAppealCopy("unavailable", true)).toContain(
      "cannot be restored from this case",
    );
  });
  it.each(["en", "es"] as const)(
    "renders distinct IDs for same-count/time cases and repeats detail identity (%s)",
    async (locale) => {
      setLocale(locale);
      tree = await renderTree(
        <>
          <CaseRow item={caseItem} disabled={false} onOpen={vi.fn()} />
          <CaseRow
            item={{ ...caseItem, id: 9502 }}
            disabled={false}
            onOpen={vi.fn()}
          />
          <ModerationReportSummary item={caseItem} resolutionStatus={null} />
        </>,
      );
      expect(allText(tree)).toContain(d6Copy("caseIdentity", { id: 9501 }));
      expect(allText(tree)).toContain(d6Copy("caseIdentity", { id: 9502 }));
      expect(
        allText(tree).split(d6Copy("caseIdentity", { id: 9501 })).length - 1,
      ).toBe(2);
      expect(allText(tree)).not.toMatch(/reporter|private body/);
    },
  );
  it.each([
    "positive",
    "zero",
    "unknown",
    "error",
    "fetching",
    "premount",
    "foreign",
  ])(
    "uses neutral final-page end and only confirmed zero-unread catch-up (%s)",
    async (state) => {
      if (state === "zero") f.unread!.count = 0;
      if (state === "unknown") f.unread = undefined;
      if (state === "error") {
        f.unread!.count = 0;
        f.unreadError = true;
      }
      if (state === "fetching") {
        f.unread!.count = 0;
        f.unreadFetching = true;
      }
      if (state === "premount") {
        f.unread!.count = 0;
        f.unreadFetched = false;
      }
      if (state === "foreign") {
        f.unread!.count = 0;
        f.unread!.viewerId = 9102;
      }
      tree = await renderTree(<ActivityInbox viewerId={f.actor} />);
      expect(allText(tree)).toContain("End of your updates");
      expect(allText(tree).includes("You’re all caught up.")).toBe(
        state === "zero",
      );
    },
  );
});

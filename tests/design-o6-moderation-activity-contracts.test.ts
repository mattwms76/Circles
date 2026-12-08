import { join } from "node:path";
import { Children, isValidElement, type ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { TYPE, SPACE } from "../lib/ui-scales";
import { moderationWorkspaceSource } from "./helpers/moderation-source";
import { sourceWithDataHooks } from "./helpers/with-data-hooks";
import { readLocalizedSource } from "./helpers/localized-source";

vi.mock("react-native", () => ({
  Alert: { alert: vi.fn() },
  Platform: { OS: "web" },
  Pressable: "Pressable",
  StyleSheet: { create: <Value>(value: Value) => value },
  TextInput: "TextInput",
  View: "View",
}));
vi.mock("expo-router", () => ({ useRouter: vi.fn() }));
vi.mock("@/lib/trpc", () => ({ trpc: {} }));
vi.mock("@/hooks/circles-context", () => ({ useCircles: vi.fn() }));
vi.mock("@/components/app-shell", () => ({ AppShell: "AppShell" }));
vi.mock("@/components/post-card", () => ({ PostCard: "PostCard" }));
vi.mock("@/components/status-message", () => ({
  StatusMessage: "StatusMessage",
}));
vi.mock("@/shared/moderation", async () => import("../shared/moderation"));
vi.mock(
  "@/shared/removed-content-hold",
  async () => import("../shared/removed-content-hold"),
);
vi.mock("@/lib/moderation-ui", async () => import("../lib/moderation-ui"));
vi.mock(
  "@/lib/moderation-authority",
  async () => import("../lib/moderation-authority"),
);
vi.mock(
  "@/lib/source-query-invalidation",
  async () => import("../lib/source-query-invalidation"),
);
vi.mock(
  "@/lib/activity-repairs",
  async () => import("../lib/activity-repairs"),
);
vi.mock("@/lib/activity-ui", async () => import("../lib/activity-ui"));
vi.mock("../components/circles-ui", () => ({
  ago: () => "3 minutes ago",
  Heading: "T",
  Button: "Button",
  Empty: "Empty",
  Icon: "Icon",
  Loading: "Loading",
  T: "T",
  C: {
    action: "action",
    bg: "bg",
    border: "border",
    controlBorder: "controlBorder",
    coral: "coral",
    green: "green",
    ink: "ink",
    onInk: "onInk",
    muted: "muted",
    paper: "paper",
    sage: "sage",
    secondary: "secondary",
    soft: "soft",
  },
  s: { between: {}, card: {}, row: {} },
}));
vi.mock(
  "@/components/circles-ui",
  async () => import("../components/circles-ui"),
);

const { formatModerationReportCount, moderationDecisionLayout } =
  await import("../components/moderation-workspace");
const { ActivityRow } = await import("../app/updates/index");
const source = (path: string) =>
  readLocalizedSource(join(process.cwd(), path), "utf8");
// The workspace and the parts, styles and formatter split out of it are one contract.
const workspace = [
  moderationWorkspaceSource(),
  sourceWithDataHooks("components/moderation-workspace-parts.tsx"),
  source("components/moderation-workspace-styles.ts"),
].join("\n");
const preferences = sourceWithDataHooks("components/activity-preferences.tsx");
const inbox = sourceWithDataHooks("app/updates/index.tsx");

function texts(node: ReactNode): Record<string, unknown>[] {
  return Children.toArray(node).flatMap((child) => {
    if (!isValidElement<Record<string, unknown>>(child)) return [];
    return [
      ...(child.type === "T" ? [child.props] : []),
      ...texts(child.props.children as ReactNode),
    ];
  });
}

describe("DS-42 exact locale-aware report counts", () => {
  it.each([
    [12345, "en-US", "12,345"],
    [12345, "de-DE", "12.345"],
    [12345, "fr-FR", "12\u202f345"],
    [1, "en-US", "1"],
    [0, "en-US", "0"],
    [1234567, "en-US", "1,234,567"],
  ])("groups %s in %s without losing precision", (count, locale, expected) => {
    expect(formatModerationReportCount(count as number, locale as string)).toBe(
      expected,
    );
  });

  it("uses the same exact formatter in queue, detail, and reason counts while preserving plurals", () => {
    expect(
      workspace.match(/formatModerationReportCount\(item\.reportCount\)/g),
    ).toHaveLength(2);
    expect(workspace).toContain("formatModerationReportCount(reason.count)");
    expect(
      workspace.match(/item\.reportCount === 1 \? "report" : "reports"/g),
    ).toHaveLength(2);
    expect(workspace).toContain('reason.count === 1 ? "report" : "reports"');
  });
});

describe("DS-28 measured decision action reflow", () => {
  it.each([0, 220, 280, 350, 429.9])(
    "stacks below 430 available points (%s)",
    (width) => {
      expect(moderationDecisionLayout(width)).toEqual({
        direction: "column",
        button: { width: "100%" },
      });
    },
  );

  it.each([430, 600, 768])(
    "keeps equal-width actions at %s available points",
    (width) => {
      expect(moderationDecisionLayout(width)).toEqual({
        direction: "row",
        button: { flex: 1 },
      });
    },
  );

  it("measures the nested confirmation independently rather than using viewport width", () => {
    expect(workspace).toContain(
      "setDecisionWidth(event.nativeEvent.layout.width)",
    );
    expect(workspace).toContain(
      "setConfirmationWidth(event.nativeEvent.layout.width)",
    );
    expect(workspace.match(/style=\{decisionLayout.button\}/g)).toHaveLength(2);
    expect(
      workspace.match(/style=\{confirmationLayout.button\}/g),
    ).toHaveLength(2);
    expect(moderationDecisionLayout(440).direction).toBe("row");
    expect(moderationDecisionLayout(440 - 2 * SPACE[14]).direction).toBe(
      "column",
    );
    expect(workspace).toContain('accessibilityLabel="Keep moment"');
    expect(workspace).toContain('accessibilityLabel="Remove moment"');
  });
});

describe("DS-08, DS-12, DS-16, and DS-41 source and component contracts", () => {
  it("gives reasons a full-width paragraph followed by a top-aligned count", () => {
    expect(workspace).toMatch(
      /reasonRow: \{[\s\S]*?flexDirection: "column",[\s\S]*?alignItems: "flex-start"/,
    );
    expect(workspace).toContain(
      'reasonText: { ...TYPE.body, minWidth: 0, width: "100%" }',
    );
  });

  it("places the Updates introduction after the closed title/action row", () => {
    expect(inbox).toMatch(
      /<\/Pressable>\s*<\/View>\s*<T style=\{styles.headingCopy\}>\s*A quiet place/,
    );
    expect(inbox).toContain('<T variant="eyebrow">YOUR ACTIVITY</T>');
  });

  it("renders activity headlines, details, timestamps, and read labels at their requested hierarchy", () => {
    const row = ActivityRow({
      item: {
        id: 55,
        kind: "comment_on_your_post",
        createdAt: "2026-11-11T12:00:00Z",
        readAt: null,
        available: true,
        actorName: "Ari",
        circleName: "Writers",
      },
      disabled: false,
      marking: false,
      onOpen: vi.fn(),
      onMarkRead: vi.fn(),
    });
    const copy = texts(row);
    expect(copy[0]?.style).toMatchObject({
      fontSize: 16,
      lineHeight: 22,
      fontWeight: "700",
    });
    expect(copy[1]?.style).toMatchObject({ ...TYPE.body, color: "secondary" });
    expect(copy[2]?.style).toMatchObject({ ...TYPE.meta, color: "secondary" });
    expect(copy[3]?.style).toMatchObject({
      ...TYPE.bodyStrong,
      color: "action",
    });
  });

  it("shares the 16/22 label and 14/21 description with circle mute preferences", () => {
    expect(preferences).toContain(
      "toggleLabel: { ...TYPE.bodyStrong, fontSize: 16, lineHeight: 22 }",
    );
    expect(preferences).toContain(
      "toggleDescription: { ...TYPE.body, color: C.secondary }",
    );
    expect(preferences).toContain("paddingHorizontal: SPACE[16]");
    expect(preferences).toContain("paddingVertical: SPACE[14]");
    expect(preferences).toContain('accessibilityRole="switch"');
    expect(preferences).toContain('label="Mute Updates from this circle"');
  });

  it("passes embedded to both owned PostCard consumers without dropping authority props", () => {
    expect(workspace).toContain("<PostCard post={selected.post} embedded />");
    const detail = sourceWithDataHooks("app/updates/[id].tsx");
    expect(detail).toMatch(/<PostCard\s+embedded\s+post=\{resolved.post\}/);
    expect(detail).toContain(
      "actionsAvailable={activityPostCardActionsAvailable(",
    );
  });

  it("suppresses only the queue screen-header eyebrow and keeps the Reports eyebrow", () => {
    expect(workspace).toMatch(
      /selectedCaseId !== null \?\s*\(?\s*<T variant="eyebrow">CIRCLE CARE<\/T>\s*\)?\s*: null/,
    );
    expect(workspace).toMatch(
      /<T style=\{s.eyebrow\}>CIRCLE CARE<\/T>\s*<Heading style=\{s.title\}>Reports/,
    );
    expect(workspace).toContain('accessibilityLabel="Back to circle"');
  });

  it("keeps the original colour scheme in all owned files", () => {
    for (const file of [
      "app/moderation/[circleId].tsx",
      "app/updates/[id].tsx",
      "app/updates/preferences.tsx",
      "components/activity-preferences.tsx",
    ]) {
      expect(source(file)).not.toMatch(/#[\da-fA-F]{3,8}\b|rgba?\(/);
    }
    expect(workspace).toContain("filterTextSelected: { color: C.onInk }");
    expect(workspace).toContain(
      '<Icon name="person-outline" size={20} color="#B44335" />',
    );
    expect(
      workspace.match(/borderColor: C\.action/g)?.length,
    ).toBeGreaterThanOrEqual(2);
    expect(workspace).toContain("backgroundColor: C.soft");
    expect(workspace).toContain("color: C.action");
    expect(workspace).not.toContain('"#8A3428"');
    expect(workspace).not.toContain('"#FFF8F5"');
    expect(workspace).not.toContain('"#E2B7AD"');
    expect(workspace).toContain('backgroundColor: "#F4F4F0"');
    expect(workspace).toMatch(
      /noteInput: \{[\s\S]*?borderColor: C.controlBorder/,
    );
    expect(workspace).toMatch(/filter: \{[\s\S]*?borderColor: C.controlBorder/);
    expect(preferences).toContain(
      'trackOff: { backgroundColor: C.sage, alignItems: "flex-start" }',
    );
    const updates = sourceWithDataHooks("app/updates/index.tsx");
    expect(updates).toContain("unreadCard: { borderColor: C.action }");
    expect(updates).toContain('backgroundColor: "#F4F4F0"');
  });
});

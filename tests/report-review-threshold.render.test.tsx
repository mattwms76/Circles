import { createElement } from "react";
import { describe, expect, it, vi } from "vitest";
import {
  allText,
  byProp,
  renderTree,
  snapshotTree,
} from "./helpers/render-tree";
import type { ModerationCase } from "../shared/moderation";
vi.mock("react-native", () => ({
  Pressable: "Pressable",
  View: "View",
  TextInput: "TextInput",
  StyleSheet: { create: (v: unknown) => v },
}));
vi.mock("@/components/circles-ui", () => ({
  T: "T",
  Heading: "Heading",
  Icon: "Icon",
  Button: "Button",
  ago: () => "1h",
  C: {},
  s: {},
}));
vi.mock("@/components/status-message", () => ({
  StatusMessage: "StatusMessage",
}));
vi.mock("../hooks/server/use-appeal-section-data", () => ({
  useAppealSectionData: vi.fn(),
}));
vi.mock("../lib/i18n", () => ({
  t: (key: string) => key,
  getFormattingLocale: () => "en",
}));
const { CaseRow } = await import("../components/moderation-workspace-parts");
const { ModerationReportSummary } =
  await import("../components/moderation-workspace/moderation-report-summary");
const { ReportReviewRequired } =
  await import("../components/moderation-workspace/report-review-required");
function item(
  reviewRequired: boolean | null | undefined,
  status: ModerationCase["status"] = "open",
): ModerationCase {
  return {
    id: 1,
    circleId: 2,
    postId: 3,
    status,
    reportCount: 2,
    reviewRequired,
    reviewThreshold: 2,
    currentOpenReportCount: 2,
    createdAt: "2026-01-01Z",
    lastReportedAt: "2026-01-01Z",
    resolvedAt: null,
    canResolve: true,
    blockedReason: null,
  };
}
describe("G07 React-rendered moderator human-review requirement", () => {
  it.each([true, false, null])(
    "renders queue and detail with explicit flag %s",
    async (flag) => {
      const row = item(flag);
      const queue = await renderTree(
        createElement(CaseRow, { item: row, disabled: false, onOpen: vi.fn() }),
      );
      const detail = await renderTree(
        createElement(ModerationReportSummary, {
          item: row,
          resolutionStatus: null,
        }),
      );
      const expected =
        flag === true
          ? "Human review required"
          : flag === false
            ? "Below the current report threshold"
            : "Report threshold unavailable";
      expect(allText(queue)).toContain(expected);
      expect(allText(detail)).toContain(expected);
      const button = byProp(queue, "accessibilityRole", "button")[0];
      expect(button.props.accessibilityHint).toContain(expected);
      expect(
        byProp(detail, "testID", "report-review-required")[0].props
          .accessibilityLabel,
      ).toContain(expected);
    },
  );
  it("does not advertise approved capability for an older DTO lacking the flag", async () => {
    const tree = await renderTree(
      createElement(ReportReviewRequired, { item: item(undefined) }),
    );
    expect(snapshotTree(tree)).toBe("null");
  });
  it.each(["kept", "removed"] as const)(
    "never advertises reopened human review for final %s",
    async (status) => {
      const tree = await renderTree(
        createElement(ReportReviewRequired, { item: item(true, status) }),
      );
      expect(snapshotTree(tree)).toBe("null");
    },
  );
});

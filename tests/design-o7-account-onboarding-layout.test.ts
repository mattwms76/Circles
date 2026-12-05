import {
  Children,
  isValidElement,
  type ReactElement,
  type ReactNode,
} from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { INTERESTS } from "../shared/onboarding";
import { SPACE } from "../lib/ui-scales";
import { sourceWithDataHooks } from "./helpers/with-data-hooks";
import { readLocalizedSource } from "./helpers/localized-source";

// This existing geometry fixture invokes components as plain functions.
vi.mock("../lib/i18n/use-locale", async () => ({
  useLocale: (await import("../lib/i18n")).getLocale,
}));
const state = vi.hoisted(() => ({ width: 0 }));
vi.mock("react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react")>();
  return { ...actual, useState: () => [state.width, vi.fn()] };
});
vi.mock("react-native", () => ({ Pressable: "Pressable", View: "View" }));
vi.mock("expo-router", () => ({
  useLocalSearchParams: vi.fn(),
  useRouter: vi.fn(),
}));
vi.mock("@/components/app-shell", () => ({ AppShell: "AppShell" }));
vi.mock("@/components/circles-ui", () => ({
  Button: "Button",
  Heading: "Heading",
  Icon: "Icon",
  Empty: "Empty",
  Loading: "Loading",
  T: "T",
  C: {
    action: "action",
    actionText: "actionText",
    controlBorder: "controlBorder",
    border: "decorativeBorder",
    paper: "paper",
    secondary: "secondary",
    sage: "sage",
    soft: "soft",
  },
  s: { card: {}, row: {} },
}));
vi.mock("@/components/status-message", () => ({
  StatusMessage: "StatusMessage",
}));
vi.mock("@/hooks/circles-context", () => ({ useCircles: vi.fn() }));
vi.mock("@/lib/trpc", () => ({ trpc: {} }));
vi.mock("@/shared/onboarding", async () => import("../shared/onboarding"));
vi.mock("@/lib/onboarding-ui", async () => import("../lib/onboarding-ui"));

const { InterestChooser, RecommendationCard } =
  await import("../app/onboarding");
type Props = Record<string, unknown> & { children?: ReactNode };
type Element = ReactElement<Props>;
function elements(node: ReactNode): Element[] {
  return Children.toArray(node).flatMap((child) =>
    isValidElement<Props>(child)
      ? [child, ...elements(child.props.children)]
      : [],
  );
}
function style(element: Element) {
  return typeof element.props.style === "function"
    ? (element.props.style as (state: { pressed: boolean }) => Props)({
        pressed: false,
      })
    : (element.props.style as Props);
}
function chooser(
  selected: Parameters<typeof InterestChooser>[0]["selected"] = [],
) {
  return InterestChooser({ selected, disabled: false, onToggle: vi.fn() });
}
function recommendation() {
  return RecommendationCard({
    circle: {
      id: 1,
      name: "A long circle name retaining its complete identity",
      category: "A long category retaining its accessible name",
      description: "Description",
      color: "unused",
      image: "",
      memberCount: 3,
      ownerId: 2,
      privacy: "public",
    },
    reason: "Because you chose Design.",
    joined: false,
    pending: false,
    busy: false,
    onJoin: vi.fn(),
  });
}
beforeEach(() => {
  state.width = 0;
});

describe("o7 measured onboarding layout", () => {
  it.each([0, 288, 350, 639])(
    "retains one full-width column at measured width %s",
    (width) => {
      state.width = width;
      const rows = elements(chooser()).filter(
        (e) => e.props.accessibilityRole === "checkbox",
      );
      expect(rows).toHaveLength(12);
      for (const row of rows)
        expect(style(row)).toMatchObject({ width: "100%", minHeight: 52 });
    },
  );
  it.each([640, 700, 728])(
    "uses two bounded columns at measured width %s",
    (width) => {
      state.width = width;
      const tree = chooser();
      expect(tree.props.onLayout).toBeTypeOf("function");
      expect(tree.props.style).toMatchObject({
        flexDirection: "row",
        flexWrap: "wrap",
        gap: SPACE[12],
      });
      const rows = elements(tree).filter(
        (e) => e.props.accessibilityRole === "checkbox",
      );
      expect(rows.map((e) => e.props.accessibilityLabel)).toEqual(
        INTERESTS.map((interest) => interest.label),
      );
      for (const row of rows) {
        expect(style(row).width).toBe((width - SPACE[12]) / 2);
        expect(style(row).minHeight).toBe(52);
      }
    },
  );
  it("renders one clear label per interest without the redundant category tier", () => {
    const labels = elements(chooser()).filter((e) => e.type === "T");
    expect(labels.map((e) => e.props.children)).toEqual(
      INTERESTS.map((interest) => interest.label),
    );
    expect(labels.every((e) => e.props.variant === "bodyStrong")).toBe(true);
  });
  it("uses semantic boundaries for unchecked rings and rows and an action foreground for checks", () => {
    const tree = chooser(["design"]);
    const rows = elements(tree).filter(
      (e) => e.props.accessibilityRole === "checkbox",
    );
    const unchecked = rows.find(
      (e) => e.props.accessibilityLabel === "Outdoors",
    )!;
    expect(style(unchecked).borderColor).toBe("controlBorder");
    const ring = elements(unchecked).find(
      (e) => (e.props.style as Props | undefined)?.borderWidth === 1.5,
    )!;
    expect(style(ring).borderColor).toBe("controlBorder");
    const check = elements(tree).find((e) => e.props.name === "checkmark")!;
    expect(check.props.color).toBe("actionText");
  });
  it("keeps selected interests removable when the six-selection limit disables unchecked choices", () => {
    const tree = chooser([
      "design",
      "outdoors",
      "music",
      "food",
      "travel",
      "books",
    ]);
    const rows = elements(tree).filter(
      (e) => e.props.accessibilityRole === "checkbox",
    );
    expect(
      rows.find((e) => e.props.accessibilityLabel === "Design")?.props.disabled,
    ).toBe(false);
    expect(
      rows.find((e) => e.props.accessibilityLabel === "Technology")?.props
        .disabled,
    ).toBe(true);
  });
  it.each([288, 350, 479])(
    "stacks the category beneath the complete identity at measured width %s",
    (width) => {
      state.width = width;
      const tree = recommendation();
      const header = elements(tree).find(
        (e) => e.props.testID === "onboarding-recommendation-header",
      )!;
      expect(style(header).flexDirection).toBe("column");
      const category = elements(header).find(
        (e) =>
          e.props.accessibilityLabel ===
          "Category: A long category retaining its accessible name",
      )!;
      expect(category.props.numberOfLines).toBe(2);
      const chip = elements(header).find(
        (e) => (e.props.style as Props | undefined)?.backgroundColor === "sage",
      )!;
      expect(style(chip).maxWidth).toBe("100%");
    },
  );
  it("retains the bounded inline category at measured width 480 and above", () => {
    state.width = 700;
    const header = elements(recommendation()).find(
      (e) => e.props.testID === "onboarding-recommendation-header",
    )!;
    expect(style(header).flexDirection).toBe("row");
    const chip = elements(header).find(
      (e) => (e.props.style as Props | undefined)?.backgroundColor === "sage",
    )!;
    expect(style(chip).maxWidth).toBe("45%");
  });
});

describe("o7 account and action source contracts", () => {
  const read = (path: string) =>
    readLocalizedSource(new URL(`../${path}`, import.meta.url), "utf8");
  it("keeps the no-destination explanation adjacent to the guarded introduction action", () => {
    const source = sourceWithDataHooks("app/onboarding.tsx");
    expect(source).toMatch(
      /disabled=\{!introductionDestination \|\| controlsBusy\}/,
    );
    expect(source).toMatch(
      /!introductionDestination && \([\s\S]*?Choose a circle above to continue\./,
    );
    expect(source).toContain("if (!introductionDestination) return;");
  });
  it("keeps one route out of successful empty recommendations plus retry and edit", () => {
    const source = sourceWithDataHooks("app/onboarding.tsx");
    const emptyCard = source.slice(
      source.indexOf(") : cards.length === 0 ? ("),
      source.indexOf("{cards.map((item)"),
    );
    expect(emptyCard).not.toContain("finishAndNavigate");
    expect(emptyCard).toContain("Try suggestions again");
    expect(source).toContain('? "Browse all circles"');
    expect(source).toContain('accessibilityLabel="Edit interests"');
    expect(source).toContain(
      "if (operationLock.current || controlsBusy) return;",
    );
  });
  it("places email subtitle below the title and close row and uses body password rules", () => {
    const source = read("components/email-auth-form.tsx");
    expect(source).toMatch(
      /label="Close email sign-in"[\s\S]*?<\/View>\s*<T variant="body" style=\{\{ color: C.muted \}\}>/,
    );
    expect(source).toMatch(
      /<T variant="body" style=\{\{ color: C.secondary \}\}>\s*Use at least 8 characters/,
    );
    expect(read("components/email-recovery-form.tsx")).toMatch(
      /<T variant="caption"[\s\S]*?For your privacy/,
    );
  });
  it("centres every standalone or embedded email footer link's wrapped text", () => {
    const source = read("components/email-auth-form.tsx");
    const footer = source.slice(source.indexOf('{formMode === "signIn" && ('));
    expect((footer.match(/textAlign: "center"/g) ?? []).length).toBe(3);
    expect((footer.match(/width: "100%"/g) ?? []).length).toBe(3);
  });
  it("uses one focused confirmation shell and frame for every transactional state", () => {
    const source = read("app/account/confirmed.tsx");
    expect((source.match(/<AppShell\s/g) ?? []).length).toBe(1);
    expect(source).toMatch(
      /<AppShell\s+title="Email confirmation"\s+scroll=\{false\}\s+sidebar=\{false\}\s*>/,
    );
    expect((source.match(/<EmailRecoveryFrame /g) ?? []).length).toBe(1);
    expect(source).toContain("useEmailLinkFragment(false)");
    expect(source).toContain('authPresentation === "checking"');
    expect(source).toContain('authPresentation === "error"');
  });
});

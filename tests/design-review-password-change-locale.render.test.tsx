import { createElement, useState } from "react";
import { act, type ReactTestRenderer } from "react-test-renderer";
import { QueryClient } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useCirclesAccountActions } from "../hooks/circles-provider/use-circles-account-actions";
import { useCirclesNotices } from "../hooks/circles-provider/use-circles-notices";
import { CirclesNoticeOverlay } from "../components/circles-provider/circles-notice-overlay";
import { StatusMessage } from "../components/status-message";
import { setLocale } from "../lib/i18n";
import { en } from "../lib/i18n/catalog/en";
import { es } from "../lib/i18n/catalog/es";
import { allText, byType, renderTree } from "./helpers/render-tree";

vi.mock("react-native", () => ({
  View: "View",
  Platform: { OS: "web" },
  AccessibilityInfo: { announceForAccessibility: vi.fn() },
}));
vi.mock("../components/circles-ui", () => ({
  T: "Text",
  C: { paper: "#FFFFFF", soft: "#F9F8F5", border: "#E9EEE5" },
}));
vi.mock("../lib/_core/api", () => ({ logout: vi.fn() }));
vi.mock("../lib/_core/auth", () => ({}));
vi.mock("../lib/email-auth-client", () => ({
  cancelAndDrainEmailAuthRequests: vi.fn(),
}));
vi.mock("../lib/media-cache", () => ({ clearPrivateImageCaches: vi.fn() }));
vi.mock("../hooks/native-login-transition", () => ({
  clearCapturedNativeCredentialsIfCurrent: vi.fn(),
  completeNativeLoginTransition: vi.fn(),
  confirmNativeLoginAfterEmailAuthDrain: vi.fn(),
}));
vi.mock("../lib/i18n/device-locales", () => ({
  deviceLanguageTags: () => ["en-US"],
}));
vi.mock("../lib/i18n/locale-storage", () => ({
  readStoredLocaleTagSync: () => null,
  readStoredLocaleTag: async () => null,
  writeStoredLocaleTag: async () => true,
}));

type AccountContext = Parameters<typeof useCirclesAccountActions>[0];
type Notice = Parameters<typeof useCirclesNotices>[0]["notice"];
const runLogout = vi.fn<AccountContext["runLogout"]>();
const replace = vi.fn();
const router: AccountContext["router"] = {
  replace,
  back: vi.fn(),
  canGoBack: () => false,
  push: vi.fn(),
  navigate: vi.fn(),
  dismiss: vi.fn(),
  dismissTo: vi.fn(),
  dismissAll: vi.fn(),
  canDismiss: () => false,
  setParams: vi.fn(),
  reload: vi.fn(),
  prefetch: vi.fn(),
  setTransitionMode: vi.fn(),
};
const setPasswordResetResult = vi.fn();
const queryClient = new QueryClient();
let tree: ReactTestRenderer | null = null;

function currentActions(): ReturnType<typeof useCirclesAccountActions> {
  return byType(tree!, "ActionHarness")[0].props.actions;
}

function Harness() {
  const [notice, setNotice] = useState<Notice>(null);
  const notices = useCirclesNotices({
    insets: { top: 0, bottom: 0, left: 0, right: 0 },
    notice,
    pathname: "/account/security",
    setNotice,
    windowWidth: 390,
  });
  const actions = useCirclesAccountActions({
    currentAccountRef: { current: 7 },
    queryClient,
    // Only password completion is exercised. These unused dependency surfaces
    // are explicit synthetic fixture boundaries, not provider/runtime proof.
    router,
    utils: {} as AccountContext["utils"],
    refetchAuth: vi.fn(),
    setLogin: vi.fn(),
    setPasswordResetResult,
    showNotice: notices.showNotice,
    runLogout,
  });
  return createElement(
    "ActionHarness",
    { actions },
    <CirclesNoticeOverlay {...notices} notice={notice} />,
  );
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  runLogout.mockResolvedValue(undefined);
  setLocale("en");
});
afterEach(async () => {
  if (tree) await act(async () => tree!.unmount());
  tree = null;
  queryClient.clear();
  setLocale("en");
  vi.useRealTimers();
});

const directions = [
  ["en", "es"],
  ["es", "en"],
] as const;
const cases = directions.flatMap(([from, to]) =>
  [true, false].flatMap((sessionsRevoked) =>
    ["before", "during"].map((timing) => ({
      from,
      to,
      sessionsRevoked,
      timing,
    })),
  ),
);

describe("DIR-01 password-change completion (actual hooks/notice, synthetic logout and hosts)", () => {
  it.each(cases)(
    "$from→$to $timing awaited logout; sessionsRevoked=$sessionsRevoked",
    async ({ from, to, sessionsRevoked, timing }) => {
      setLocale(from);
      tree = await renderTree(<Harness />);
      let release!: () => void;
      runLogout.mockImplementationOnce(
        () => new Promise<void>((resolve) => (release = resolve)),
      );
      if (timing === "before") setLocale(to);
      let completion!: Promise<void>;
      await act(async () => {
        completion = currentActions().signOutAfterPasswordUpdate(
          { success: true, signInRequired: true, sessionsRevoked },
          "change",
        );
      });
      expect(runLogout).toHaveBeenCalledExactlyOnceWith(sessionsRevoked);
      expect(allText(tree)).toBe("");
      expect(setPasswordResetResult).not.toHaveBeenCalled();
      if (timing === "during") setLocale(to);
      await act(async () => {
        release();
        await completion;
      });
      const catalog = to === "es" ? es : en;
      const success = catalog.auth.passwordChangedSignInWithYour;
      const warning = catalog.auth.weCouldntEndAllExistingSessions;
      expect(allText(tree)).toBe(
        `${success}${sessionsRevoked ? "" : ` ${warning}`}`,
      );
      expect(byType(tree, "Text")[0].props["aria-live"]).toBe("polite");
      expect(tree.root.findByType(StatusMessage).props.tone).toBe(
        sessionsRevoked ? "success" : "info",
      );
      expect(replace).not.toHaveBeenCalled();
      expect(setPasswordResetResult).not.toHaveBeenCalled();
    },
  );

  it.each([true, false])(
    "preserves reset receipt and public route restoration without a change notice (revoked=%s)",
    async (sessionsRevoked) => {
      tree = await renderTree(<Harness />);
      const result = {
        success: true,
        signInRequired: true,
        sessionsRevoked,
      } as const;
      await act(async () =>
        currentActions().signOutAfterPasswordUpdate(result, "reset"),
      );
      expect(setPasswordResetResult).toHaveBeenCalledExactlyOnceWith(result);
      expect(runLogout).toHaveBeenCalledExactlyOnceWith(sessionsRevoked);
      expect(setPasswordResetResult.mock.invocationCallOrder[0]).toBeLessThan(
        runLogout.mock.invocationCallOrder[0],
      );
      expect(runLogout.mock.invocationCallOrder[0]).toBeLessThan(
        replace.mock.invocationCallOrder[0],
      );
      expect(replace).toHaveBeenCalledExactlyOnceWith("/account/reset");
      expect(allText(tree)).toBe("");
    },
  );

  it.each([true, false])(
    "does not show password-change success after logout rejection (revoked=%s)",
    async (sessionsRevoked) => {
      runLogout.mockRejectedValueOnce(new Error("synthetic cleanup failure"));
      tree = await renderTree(<Harness />);
      await act(async () => {
        await expect(
          currentActions().signOutAfterPasswordUpdate(
            { success: true, signInRequired: true, sessionsRevoked },
            "change",
          ),
        ).rejects.toThrow("synthetic cleanup failure");
      });
      expect(runLogout).toHaveBeenCalledExactlyOnceWith(sessionsRevoked);
      expect(allText(tree)).toBe("");
      expect(replace).not.toHaveBeenCalled();
      expect(setPasswordResetResult).not.toHaveBeenCalled();
    },
  );
});

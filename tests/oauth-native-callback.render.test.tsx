import { createElement } from "react";
import { act, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { NativeOAuthPendingFlow } from "../lib/auth-oauth";
import { byType, flush, renderTree, rerender } from "./helpers/render-tree";

const fixture = vi.hoisted(() => ({
  params: {} as Record<string, string | string[] | undefined>,
  pending: null as NativeOAuthPendingFlow | null,
  router: { replace: vi.fn() },
  getInitialURL: vi.fn(),
  getPending: vi.fn(),
  isCurrent: vi.fn(),
  clearCurrent: vi.fn(),
  exchange: vi.fn(),
  setSessionToken: vi.fn(),
  drainEmail: vi.fn(),
  confirm: vi.fn(),
}));
vi.mock("react-native", () => ({
  ActivityIndicator: "ActivityIndicator",
  ScrollView: "ScrollView",
  View: "View",
}));
vi.mock("react-native-safe-area-context", () => ({
  SafeAreaView: "SafeAreaView",
}));
vi.mock("expo-router", () => ({
  useLocalSearchParams: () => fixture.params,
  useRouter: () => fixture.router,
}));
vi.mock("expo-linking", () => ({ getInitialURL: fixture.getInitialURL }));
vi.mock("@/components/screen-metadata", () => ({
  ScreenMetadata: "ScreenMetadata",
}));
vi.mock("@/components/circles-ui", () => ({
  Button: "Button",
  T: "T",
  C: { bg: "#fff", coral: "#a00", action: "#a00" },
}));
vi.mock("@/components/status-message", () => ({
  StatusMessage: "StatusMessage",
}));
vi.mock("@/constants/oauth", () => ({
  getNativeOAuthPendingFlow: fixture.getPending,
  isNativeOAuthPendingFlowCurrent: fixture.isCurrent,
  clearNativeOAuthPendingFlowIfCurrent: fixture.clearCurrent,
  exchangeNativeOAuthHandoff: fixture.exchange,
}));
vi.mock("@/lib/_core/auth", () => ({
  setSessionToken: fixture.setSessionToken,
}));
vi.mock("@/lib/email-auth-client", () => ({
  cancelAndDrainEmailAuthRequests: fixture.drainEmail,
}));
vi.mock("@/hooks/circles-context", () => ({
  useCircles: () => ({ completeNativeLoginWithResult: fixture.confirm }),
}));
const { default: OAuthCallback } = await import("../app/oauth/callback");

const handoff = "v1.synthetic-encrypted-ticket";
const renderers: ReactTestRenderer[] = [];
function flow(generation = 1): NativeOAuthPendingFlow {
  return {
    flowToken: `native-flow-token-abcdefghijklmnopqrstuvwxyz-${generation}`,
    generation,
    continuation: "/account/email",
    expiresAt: Date.now() + 60_000,
  };
}
function sameFlow(expected: NativeOAuthPendingFlow) {
  return (
    fixture.pending?.flowToken === expected.flowToken &&
    fixture.pending?.generation === expected.generation
  );
}
async function mount() {
  const tree = await renderTree(createElement(OAuthCallback));
  renderers.push(tree);
  await flush();
  return tree;
}
function status(tree: ReactTestRenderer) {
  return byType(tree, "StatusMessage")[0]!.props;
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.resetAllMocks();
  fixture.params = { handoff };
  fixture.pending = flow();
  fixture.getInitialURL.mockResolvedValue(null);
  fixture.getPending.mockImplementation(async () => fixture.pending);
  fixture.isCurrent.mockImplementation(async (expected) => sameFlow(expected));
  fixture.clearCurrent.mockImplementation(async (expected) => {
    if (!sameFlow(expected)) return false;
    fixture.pending = null;
    return true;
  });
  fixture.exchange.mockResolvedValue({ app_session_id: "redeemed-session" });
  fixture.setSessionToken.mockResolvedValue(undefined);
  fixture.drainEmail.mockResolvedValue(undefined);
  fixture.confirm.mockResolvedValue({ authenticated: true, cleanup: null });
});
afterEach(async () => {
  await act(async () => {
    for (const renderer of renderers.splice(0)) renderer.unmount();
  });
  vi.useRealTimers();
});

describe("native OAuth handoff callback", () => {
  it("redeems with the exact pending flow, drains email before persistence and preserves email continuation", async () => {
    const pending = fixture.pending!;
    const tree = await mount();
    expect(fixture.exchange).toHaveBeenCalledExactlyOnceWith(
      handoff,
      pending.flowToken,
    );
    expect(fixture.drainEmail).toHaveBeenCalledTimes(1);
    expect(fixture.drainEmail.mock.invocationCallOrder[0]).toBeLessThan(
      fixture.setSessionToken.mock.invocationCallOrder[0]!,
    );
    expect(fixture.setSessionToken).toHaveBeenCalledExactlyOnceWith(
      "redeemed-session",
    );
    expect(fixture.confirm).toHaveBeenCalledTimes(1);
    expect(fixture.clearCurrent).toHaveBeenCalledExactlyOnceWith(pending);
    expect(status(tree).message).toContain("Signed in");
    await act(async () => {
      vi.advanceTimersByTime(1_000);
    });
    expect(fixture.router.replace).toHaveBeenCalledExactlyOnceWith(
      "/account/email",
    );
  });
  it("reads a handoff from the cold-start deep link when route params have not arrived", async () => {
    fixture.params = {};
    fixture.getInitialURL.mockResolvedValue(
      `cursor252278368451773:///oauth/callback?handoff=${handoff}`,
    );
    await mount();
    expect(fixture.exchange).toHaveBeenCalledWith(handoff, expect.any(String));
  });
  it.each([
    { code: "provider-code", state: "provider-state" },
    { handoff, code: "provider-code" },
    { handoff, state: "provider-state" },
    { handoff, code: ["provider-code", "another"] },
    { handoff: [handoff, handoff] },
    { handoff: "provider-code" },
  ])(
    "rejects legacy code/state and malformed/duplicate handoffs before exchange (%#)",
    async (params) => {
      fixture.params = params;
      const tree = await mount();
      expect(fixture.exchange).not.toHaveBeenCalled();
      expect(fixture.setSessionToken).not.toHaveBeenCalled();
      expect(status(tree).tone).toBe("error");
    },
  );
  it("rejects a legacy code/state cold-start URL even if it contains a handoff", async () => {
    fixture.params = {};
    fixture.getInitialURL.mockResolvedValue(
      `cursor252278368451773:///oauth/callback?handoff=${handoff}&code=provider-code&state=state`,
    );
    await mount();
    expect(fixture.exchange).not.toHaveBeenCalled();
  });
  it("requires an original pending SecureStore flow", async () => {
    fixture.pending = null;
    const tree = await mount();
    expect(fixture.exchange).not.toHaveBeenCalled();
    expect(status(tree).message).toContain("no longer valid");
  });
  it("cleans up the exact expired pending flow without attempting redemption", async () => {
    fixture.pending = { ...flow(), expiresAt: Date.now() - 1 };
    const expired = fixture.pending;
    await mount();
    expect(fixture.exchange).not.toHaveBeenCalled();
    expect(fixture.clearCurrent).toHaveBeenCalledExactlyOnceWith(expired);
  });
  it("cleans up only its captured flow on redemption failure", async () => {
    const pending = fixture.pending!;
    fixture.exchange.mockRejectedValue(new Error("Invalid OAuth handoff"));
    const tree = await mount();
    expect(fixture.setSessionToken).not.toHaveBeenCalled();
    expect(fixture.clearCurrent).toHaveBeenCalledExactlyOnceWith(pending);
    expect(status(tree).tone).toBe("error");
  });
  it("retains structured confirmation cleanup errors instead of navigating as signed in", async () => {
    fixture.confirm.mockResolvedValue({
      authenticated: false,
      cleanup: { localCleanupFailed: true, remoteRevocationFailed: false },
    });
    const tree = await mount();
    expect(status(tree).message).toContain(
      "could not clear the incomplete sign-in",
    );
    expect(fixture.clearCurrent).toHaveBeenCalledTimes(1);
    await act(async () => {
      vi.advanceTimersByTime(1_000);
    });
    expect(fixture.router.replace).not.toHaveBeenCalled();
  });
  it("fences a superseded generation's redemption result and cannot erase the newer flow", async () => {
    let resolveFirst!: (value: { app_session_id: string }) => void;
    fixture.exchange.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveFirst = resolve;
        }),
    );
    const first = fixture.pending!;
    const tree = await mount();
    const second = flow(2);
    fixture.pending = second;
    fixture.params = { handoff: "v1.second-encrypted-ticket" };
    fixture.exchange.mockResolvedValueOnce({
      app_session_id: "second-session",
    });
    await rerender(tree, createElement(OAuthCallback));
    await act(async () => {
      resolveFirst({ app_session_id: "first-session" });
    });
    await flush();
    expect(fixture.setSessionToken).toHaveBeenCalledExactlyOnceWith(
      "second-session",
    );
    expect(fixture.clearCurrent).toHaveBeenCalledWith(first);
    expect(fixture.clearCurrent).toHaveBeenCalledWith(second);
    expect(fixture.confirm).toHaveBeenCalledTimes(1);
    await act(async () => {
      vi.advanceTimersByTime(1_000);
    });
    expect(fixture.router.replace).toHaveBeenCalledTimes(1);
  });
});

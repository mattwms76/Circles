import { createElement } from "react";
import { act, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderTree, flush, rerender, byProp } from "./helpers/render-tree";
const fixture = vi.hoisted(() => ({
  actor: null as number | null,
  platform: "web",
  generation: 0,
  params: {} as { handoff?: string | string[] },
  flow: vi.fn(),
  resume: vi.fn(),
  complete: vi.fn(),
  native: vi.fn(),
  saveProof: vi.fn(),
  clear: vi.fn(),
  authMe: vi.fn(),
  saveReturn: vi.fn(),
  inviteReturn: vi.fn(),
  replace: vi.fn(),
  strip: vi.fn(),
}));
vi.mock("react-native", () => ({
  Platform: {
    get OS() {
      return fixture.platform;
    },
  },
  ActivityIndicator: "ActivityIndicator",
  View: "View",
}));
vi.mock("react-native-safe-area-context", () => ({
  SafeAreaView: "SafeAreaView",
}));
vi.mock("expo-router", () => {
  const router = { replace: fixture.replace };
  return {
    useRouter: () => router,
    usePathname: () => "/oauth/google",
    useGlobalSearchParams: () => fixture.params,
  };
});
vi.mock("../hooks/circles-context", () => ({
  useCircles: () => ({
    user: fixture.actor ? { id: fixture.actor } : null,
    completeNativeLoginWithResult: fixture.complete,
    authState: fixture.actor ? "authenticated" : "guest",
  }),
}));
vi.mock("../lib/google-auth-client", () => ({
  readGoogleCallbackFlow: fixture.flow,
  completeNativeGoogleAuth: fixture.native,
  saveGoogleDeletionProof: fixture.saveProof,
  clearGoogleFlowIfCurrent: fixture.clear,
}));
vi.mock("../lib/google-callback-return", () => ({
  takeGoogleCallbackReturn: fixture.resume,
  saveGoogleCallbackReturn: fixture.saveReturn,
}));
vi.mock("../lib/invite-intent", () => ({
  takeInviteAuthReturn: fixture.inviteReturn,
}));
vi.mock("../lib/credential-admission", () => ({
  credentialAdmission: {
    isGenerationAdmitted: (generation: number) =>
      generation === fixture.generation,
  },
}));
const authMe = { query: fixture.authMe };
vi.mock("../lib/trpc", () => ({
  trpc: { useUtils: () => ({ client: { auth: { me: authMe } } }) },
}));
vi.mock("../components/screen-metadata", () => ({
  ScreenMetadata: "ScreenMetadata",
}));
vi.mock("../components/circles-ui", () => ({ Button: "Button", C: {} }));
vi.mock("../components/status-message", () => ({
  StatusMessage: "StatusMessage",
}));
vi.mock("../lib/i18n", () => ({ t: (key: string) => key }));
vi.mock("../lib/i18n/use-locale", () => ({ useLocale: () => {} }));
const { default: GoogleCallback } = await import("../app/oauth/google");
const { GoogleCallbackContinuationProvider } =
  await import("../components/google-callback-coordinator");
function CallbackFixture() {
  return createElement(
    GoogleCallbackContinuationProvider,
    null,
    createElement(GoogleCallback),
  );
}
let tree: ReactTestRenderer | null = null;
beforeEach(() => {
  fixture.actor = null;
  fixture.platform = "web";
  fixture.generation = 0;
  fixture.params = {};
  for (const mock of [
    fixture.resume,
    fixture.complete,
    fixture.native,
    fixture.saveProof,
    fixture.clear,
    fixture.authMe,
    fixture.saveReturn,
    fixture.inviteReturn,
    fixture.replace,
    fixture.strip,
  ])
    mock.mockReset().mockResolvedValue(null);
  fixture.flow.mockReset().mockResolvedValue({
    version: 1,
    id: "flow",
    actorId: null,
    purpose: "sign_in",
    credentialGeneration: 0,
    deviceSecret: null,
    returnState: "s".repeat(43),
    expiresAt: Date.now() + 60000,
  });
  fixture.authMe.mockResolvedValue({ id: 7 });
  fixture.complete.mockResolvedValue({ authenticated: true });
  vi.stubGlobal("window", {
    location: {
      hash: `#purpose=sign_in&success=1&state=${"s".repeat(43)}&actorId=7`,
      pathname: "/oauth/google",
    },
    history: { replaceState: fixture.strip },
  });
});
afterEach(async () => {
  if (tree) await act(async () => tree!.unmount());
  tree = null;
  vi.unstubAllGlobals();
});
describe("mounted Google callback with synthetic provider/storage/session seams", () => {
  it("strips the web fragment before reading pending storage, and saves only a validated actor return", async () => {
    const order: string[] = [];
    fixture.strip.mockImplementation(() => order.push("strip"));
    fixture.flow.mockImplementation(async () => {
      order.push("read");
      return {
        actorId: null,
        purpose: "sign_in",
        credentialGeneration: 0,
        returnState: "s".repeat(43),
        expiresAt: Date.now() + 60000,
      };
    });
    tree = await renderTree(createElement(CallbackFixture));
    await flush();
    expect(order.indexOf("strip")).toBeLessThan(order.indexOf("read"));
    expect(fixture.authMe).toHaveBeenCalledTimes(2);
    expect(fixture.replace).toHaveBeenCalledWith("/(tabs)");
    expect(fixture.saveReturn).not.toHaveBeenCalled();
    expect(fixture.complete).toHaveBeenCalledTimes(1);
  });
  it("does not accept an unowned web success or mismatched callback purpose", async () => {
    fixture.flow.mockResolvedValue(null);
    tree = await renderTree(createElement(CallbackFixture));
    expect(fixture.complete).not.toHaveBeenCalled();
    expect(
      byProp(tree, "message", "auth.weCouldntCompleteThatSignIn"),
    ).toHaveLength(1);
  });
  it("refuses native duplicate/array handoff params instead of reading an unrelated initial link", async () => {
    fixture.platform = "ios";
    fixture.params = { handoff: ["a".repeat(43), "b".repeat(43)] };
    tree = await renderTree(createElement(CallbackFixture));
    expect(fixture.native).not.toHaveBeenCalled();
    expect(fixture.complete).not.toHaveBeenCalled();
  });
  it("never completes or navigates a delayed A callback after B replaces its actor", async () => {
    let resolve!: (value: unknown) => void;
    fixture.flow.mockReturnValue(
      new Promise((done) => {
        resolve = done;
      }),
    );
    tree = await renderTree(createElement(CallbackFixture));
    fixture.actor = 8;
    await rerender(tree, createElement(CallbackFixture, { key: "actor:8" }));
    await act(async () =>
      resolve({ actorId: null, purpose: "sign_in", credentialGeneration: 0 }),
    );
    await flush();
    expect(fixture.complete).not.toHaveBeenCalled();
    expect(fixture.saveReturn).not.toHaveBeenCalled();
    expect(fixture.replace).not.toHaveBeenCalled();
  });
  it("native explicit linking returns to security, not account creation or email auto-linking", async () => {
    fixture.platform = "ios";
    fixture.actor = 7;
    fixture.params = { handoff: "h".repeat(43) };
    fixture.flow.mockResolvedValue({
      actorId: 7,
      purpose: "link",
      credentialGeneration: 0,
      deviceSecret: "s".repeat(43),
      expiresAt: Date.now() + 60000,
    });
    fixture.native.mockResolvedValue({ purpose: "link", linked: true });
    tree = await renderTree(createElement(CallbackFixture));
    await flush();
    expect(fixture.clear).toHaveBeenCalled();
    expect(fixture.replace).toHaveBeenCalledWith("/account/security");
    expect(fixture.complete).not.toHaveBeenCalled();
  });
});

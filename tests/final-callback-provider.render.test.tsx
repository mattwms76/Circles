import { createElement, type ComponentProps } from "react";
import { act, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  renderTree,
  rerender,
  flush,
  byProp,
  press,
  type as typeText,
} from "./helpers/render-tree";

const fixture = vi.hoisted(() => ({
  actor: null as number | null,
  accountControls: false,
  remove: vi.fn(),
  capture: vi.fn(),
  deliver: vi.fn(),
  loading: true,
  generation: 0,
  path: "/oauth/google",
  raw: null as string | null,
  hash: "",
  params: {},
  me: vi.fn(),
  complete: vi.fn(),
  replace: vi.fn(),
  reset: vi.fn(),
  notice: vi.fn(),
  logout: vi.fn(),
  strip: vi.fn(),
  invite: vi.fn(),
}));
vi.mock("react-native", () => ({
  Platform: { OS: "web" },
  View: "View",
  Share: { share: fixture.deliver },
  ActivityIndicator: "ActivityIndicator",
}));
vi.mock("react-native-safe-area-context", () => ({
  SafeAreaView: "SafeAreaView",
}));
vi.mock("expo-router", () => {
  const router = { replace: fixture.replace };
  return {
    usePathname: () => fixture.path,
    useRouter: () => router,
    useGlobalSearchParams: () => fixture.params,
  };
});
vi.mock("expo-crypto", () => ({ randomUUID: () => "owned-flow" }));
vi.mock("expo-secure-store", () => ({}));
vi.mock("expo-linking", () => ({}));
vi.mock("../lib/_core/auth", () => ({
  initializeCredentialAdmission: async () => {},
}));
vi.mock("../lib/_core/api", () => ({ apiCall: vi.fn() }));
vi.mock("../lib/email-auth-client", () => ({
  cancelAndDrainEmailAuthRequests: async () => {},
}));
vi.mock("../lib/credential-admission", () => ({
  credentialAdmission: {
    getSnapshot: () => ({
      generation: fixture.generation,
      admitted: true,
      hydrated: true,
    }),
    isGenerationAdmitted: (value: number) => value === fixture.generation,
  },
}));
vi.mock("../lib/actor-boundary", async (original) => ({
  ...(await original<typeof import("../lib/actor-boundary")>()),
  resetActorScopedClientState: fixture.reset,
}));
vi.mock("../lib/offline-query-cache", () => ({
  attachOfflineQueryCache: () => () => {},
  clearOfflineQueryCache: () => {},
}));
vi.mock("../lib/offline-draft-outbox", () => ({
  clearOfflineDraftOutbox: () => {},
}));
vi.mock("../lib/media-cache", () => ({
  clearPrivateImageCaches: async () => {},
}));
vi.mock("../lib/invite-intent", () => ({
  takeInviteAuthReturn: fixture.invite,
}));
const me = { query: fixture.me };
vi.mock("../lib/erasure-receipt-handoff", () => ({
  captureErasureReceipt: fixture.capture,
}));
vi.mock("../hooks/server/use-account-data-controls-data", () => ({
  useAccountDataControlsData: () => ({
    deleteAccount: { mutateAsync: fixture.remove },
    exportData: { mutateAsync: vi.fn() },
    fetchExportSection: vi.fn(),
  }),
}));
vi.mock("../components/safety-actions", () => ({
  confirmAction: async () => true,
}));
vi.mock("../lib/trpc", () => ({
  trpc: {
    auth: {
      security: {
        useQuery: () => ({
          data: {
            emailSignInLinked: true,
            emailAuthAvailable: true,
            accountEmail: "synthetic@example.test",
          },
          isFetchedAfterMount: true,
          isFetching: false,
          isError: false,
          refetch: vi.fn(),
        }),
      },
    },
    account: {
      googleSecurity: {
        useQuery: () => ({
          data: { linked: false },
          isFetchedAfterMount: true,
          isFetching: false,
          isError: false,
        }),
      },
    },
    useUtils: () => ({ client: { auth: { me } } }),
  },
}));
vi.mock("../components/screen-metadata", () => ({
  ScreenMetadata: "ScreenMetadata",
}));
vi.mock("../components/circles-ui", () => ({
  Button: "Button",
  T: "T",
  Input: "Input",
  C: {},
}));
vi.mock("../components/status-message", () => ({
  StatusMessage: "StatusMessage",
}));
vi.mock("../hooks/text-outbox-context", () => ({
  TextOutboxProvider: "TextOutboxProvider",
}));
vi.mock("../components/circles-provider/circles-notice-overlay", () => ({
  CirclesNoticeOverlay: () => null,
}));
vi.mock(
  "../components/circles-provider/secure-sign-out-recovery-modal",
  () => ({ SecureSignOutRecoveryModal: () => null }),
);
vi.mock("../components/circles-provider/circles-login-modal", () => ({
  CirclesLoginModal: () => null,
}));
vi.mock("../lib/i18n", () => ({
  t: (key: string) => key,
  getLocale: () => "en",
}));
vi.mock("../lib/i18n/use-locale", () => ({ useLocale: () => {} }));
const { useCirclesSession } =
  await import("../hooks/circles-provider/use-circles-session");
const { useCirclesActorBoundary } =
  await import("../hooks/circles-provider/use-circles-actor-boundary");
const { CirclesProviderView } =
  await import("../components/circles-provider/circles-provider-view");
const { readGoogleDeletionProof } = await import("../lib/google-auth-client");

const { AccountDataControls } =
  await import("../components/account-data-controls");
const { default: GoogleCallbackScreen } = await import("../app/oauth/google");
function NavigatorHost() {
  return createElement(
    "NavigatorHost",
    null,
    fixture.path === "/oauth/google"
      ? createElement(GoogleCallbackScreen)
      : fixture.accountControls
        ? createElement(AccountDataControls)
        : null,
  );
}
function ProviderFixture() {
  const auth = {
    data: fixture.actor ? { id: fixture.actor, name: "Synthetic" } : null,
    isLoading: fixture.loading,
    isError: false,
    refetch: fixture.me,
  };
  const session = useCirclesSession({
    auth,
    login: false,
    logoutPending: false,
    credentialAdmissionBlocks: false,
    logoutRecovery: null,
  } as unknown as Parameters<typeof useCirclesSession>[0]);
  useCirclesActorBoundary({
    ...session,
    pathname: fixture.path,
    credentialAdmissionSnapshot: {
      generation: fixture.generation,
      admitted: true,
      hydrated: true,
      persistence: "not_needed",
    },
    queryClient: {},
    setLogin: () => {},
    setNotice: () => {},
    showNotice: fixture.notice,
  } as unknown as Parameters<typeof useCirclesActorBoundary>[0]);
  return createElement(CirclesProviderView, {
    ...session,
    auth,
    children: createElement(NavigatorHost),
    completeNativeLoginWithResult: fixture.complete,
    logout: fixture.logout,
    signOutDeletedAccount: fixture.logout,
    notify: fixture.notice,
    showNotice: fixture.notice,
  } as unknown as ComponentProps<typeof CirclesProviderView>);
}
let tree: ReactTestRenderer | null = null;
const state = "s".repeat(43);
beforeEach(() => {
  fixture.accountControls = false;
  fixture.actor = null;
  fixture.loading = true;
  fixture.generation = 0;
  fixture.path = "/oauth/google";
  fixture.hash = `#purpose=sign_in&success=1&state=${state}&actorId=7`;
  fixture.raw = JSON.stringify({
    version: 1,
    id: "owned",
    actorId: null,
    credentialGeneration: 0,
    purpose: "sign_in",
    deviceSecret: null,
    returnState: state,
    expiresAt: Date.now() + 60000,
  });
  for (const mock of [
    fixture.remove,
    fixture.capture,
    fixture.deliver,
    fixture.me,
    fixture.complete,
    fixture.replace,
    fixture.reset,
    fixture.notice,
    fixture.logout,
    fixture.strip,
    fixture.invite,
  ])
    mock.mockReset();
  fixture.capture.mockResolvedValue(undefined);
  fixture.logout.mockResolvedValue(undefined);
  fixture.me.mockResolvedValue({ id: 7 });
  fixture.complete.mockResolvedValue({ authenticated: true });
  fixture.reset.mockResolvedValue(undefined);
  fixture.invite.mockResolvedValue(null);
  vi.stubGlobal("window", {
    location: {
      get hash() {
        return fixture.hash;
      },
      pathname: "/oauth/google",
    },
    history: {
      replaceState: (...args: unknown[]) => {
        fixture.hash = "";
        fixture.strip(...args);
      },
    },
    sessionStorage: {
      getItem: () => fixture.raw,
      setItem: (_key: string, value: string) => {
        fixture.raw = value;
      },
      removeItem: () => {
        fixture.raw = null;
      },
    },
  });
});
afterEach(async () => {
  if (tree) await act(async () => tree!.unmount());
  tree = null;
  vi.unstubAllGlobals();
});
describe("composed provider/session/callback (synthetic auth/storage/host seams, not Google or device proof)", () => {
  it("retains a stripped sign-in + invite return across delayed initial auth admission while keeping the navigator mounted", async () => {
    fixture.invite.mockResolvedValue(`/invite/${"i".repeat(43)}`);
    tree = await renderTree(createElement(ProviderFixture));
    expect(fixture.hash).toBe("");
    expect(fixture.me).not.toHaveBeenCalled();
    expect(
      tree.root.findAll((node) => node.type === ("NavigatorHost" as unknown)),
    ).toHaveLength(1);
    fixture.actor = 7;
    fixture.loading = false;
    await rerender(tree, createElement(ProviderFixture));
    await flush();
    expect(fixture.complete).toHaveBeenCalledTimes(1);
    expect(fixture.replace).toHaveBeenCalledWith(`/invite/${"i".repeat(43)}`);
    expect(fixture.reset).not.toHaveBeenCalled();
  });
  it.each(["link", "delete"])(
    "awaits actual initial actor for %s without losing the web fragment",
    async (purpose) => {
      fixture.hash = `#purpose=${purpose}&state=${state}&actorId=7&${purpose === "delete" ? `deletionProof=${"p".repeat(43)}` : "success=1"}`;
      fixture.raw = JSON.stringify({
        version: 1,
        id: "owned",
        actorId: 7,
        credentialGeneration: 0,
        purpose,
        deviceSecret: null,
        returnState: state,
        expiresAt: Date.now() + 60000,
      });
      tree = await renderTree(createElement(ProviderFixture));
      expect(fixture.hash).toBe("");
      fixture.actor = 7;
      fixture.loading = false;
      await rerender(tree, createElement(ProviderFixture));
      await flush();
      expect(fixture.replace).toHaveBeenCalledWith("/account/security");
      expect(fixture.complete).not.toHaveBeenCalled();
      if (purpose === "delete")
        expect(
          await readGoogleDeletionProof({
            getActor: () => 7,
            isMounted: () => true,
          }),
        ).toBe("p".repeat(43));
    },
  );
  it("rejects unrelated initial B even with a retained A return payload", async () => {
    tree = await renderTree(createElement(ProviderFixture));
    fixture.actor = 8;
    fixture.loading = false;
    await rerender(tree, createElement(ProviderFixture));
    await flush();
    expect(fixture.complete).not.toHaveBeenCalled();
    expect(fixture.replace).not.toHaveBeenCalled();
    expect(
      byProp(tree, "message", "auth.weCouldntCompleteThatSignIn"),
    ).toHaveLength(1);
  });
  it("rejects changed state and credential generation rather than treating any admitted actor as a guest flow", async () => {
    fixture.hash = `#purpose=sign_in&success=1&state=${"x".repeat(43)}&actorId=7`;
    tree = await renderTree(createElement(ProviderFixture));
    fixture.actor = 7;
    fixture.loading = false;
    fixture.generation = 1;
    await rerender(tree, createElement(ProviderFixture));
    await flush();
    expect(fixture.complete).not.toHaveBeenCalled();
    expect(fixture.replace).not.toHaveBeenCalled();
  });
  it("preserves a successful deletion receipt after the actual provider evicts its A subtree on a guest poll", async () => {
    fixture.logout.mockImplementation(async () => {
      fixture.generation += 1;
      fixture.replace("/");
    });
    fixture.accountControls = true;
    fixture.actor = 7;
    fixture.loading = false;
    fixture.path = "/account/security";
    let finish!: (value: unknown) => void;
    fixture.remove.mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    tree = await renderTree(createElement(ProviderFixture));
    await flush();
    await press(byProp(tree, "title", "account.deleteMyAccount")[0]);
    await typeText(
      byProp(tree, "label", "account.d6PasswordLabel")[0],
      "synthetic-proof",
    );
    await press(byProp(tree, "title", "account.deleteMyAccountNow")[0]);
    await flush();
    fixture.actor = null;
    await rerender(tree, createElement(ProviderFixture));
    await flush();
    expect(byProp(tree, "title", "account.deleteMyAccountNow")).toHaveLength(0);
    const receipt = {
      receipt: "r".repeat(43),
      localDeleted: true,
      upstream: "pending",
      retryAvailable: true,
      retryAfterSeconds: null,
    };
    await act(async () => finish({ erasureReceipt: receipt }));
    await flush();
    expect(fixture.capture).toHaveBeenCalledWith(
      receipt,
      7,
      0,
      expect.any(Function),
    );
    expect(fixture.logout).toHaveBeenCalledTimes(1);
    expect(fixture.replace.mock.calls.at(-1)?.[0]).toBe("/account/erasure");
  });
  it("does not resume A after observing B during delayed session confirmation, even if A returns", async () => {
    fixture.actor = 7;
    fixture.loading = false;
    let finish!: (value: { id: number }) => void;
    fixture.me.mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    tree = await renderTree(createElement(ProviderFixture));
    await flush();
    fixture.actor = 8;
    await rerender(tree, createElement(ProviderFixture));
    fixture.actor = 7;
    await rerender(tree, createElement(ProviderFixture));
    await act(async () => finish({ id: 7 }));
    await flush();
    expect(fixture.complete).not.toHaveBeenCalled();
    expect(fixture.replace).not.toHaveBeenCalled();
  });
  it("survives its own confirmation's checking-to-actor auth cycle without restarting or losing the owned return", async () => {
    fixture.actor = 7;
    fixture.loading = false;
    let finish!: (value: { authenticated: boolean }) => void;
    fixture.complete.mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    tree = await renderTree(createElement(ProviderFixture));
    await flush();
    expect(fixture.complete).toHaveBeenCalledTimes(1);
    fixture.loading = true;
    fixture.actor = null;
    await rerender(tree, createElement(ProviderFixture));
    fixture.loading = false;
    fixture.actor = 7;
    await rerender(tree, createElement(ProviderFixture));
    await act(async () => finish({ authenticated: true }));
    await flush();
    expect(fixture.complete).toHaveBeenCalledTimes(1);
    expect(fixture.replace).toHaveBeenCalledWith("/(tabs)");
  });
});

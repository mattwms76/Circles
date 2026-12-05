import { QueryClient } from "@tanstack/react-query";
import { isValidElement } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CirclesState } from "../hooks/circles-context-core";
import { expandComponents } from "./helpers/expand-components";

type HookEffect = () => void | (() => void);
const hooks = vi.hoisted(() => ({
  cursor: 0,
  slots: [] as unknown[],
  effects: [] as HookEffect[],
}));
const mocks = vi.hoisted(() => ({
  events: [] as string[],
  generation: 1,
  platform: { OS: "ios" },
  remoteConfirmed: false,
  logoutAll: vi.fn(),
  logout: vi.fn(),
  clearCredentials: vi.fn(),
  clearImages: vi.fn(),
  router: { push: vi.fn(), replace: vi.fn() },
  auth: {
    data: { id: 7, name: "Member" } as { id: number; name: string } | null,
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
  },
}));
vi.mock("react", async (original) => {
  const actual = await original<typeof import("react")>();
  return {
    ...actual,
    useContext: () => ({ user: null, authState: "guest" }),
    useSyncExternalStore: (_subscribe: unknown, snapshot: () => unknown) =>
      snapshot(),
    useState: <T>(initial: T | (() => T)) => {
      const index = hooks.cursor++;
      if (!(index in hooks.slots))
        hooks.slots[index] =
          typeof initial === "function" ? (initial as () => T)() : initial;
      return [
        hooks.slots[index] as T,
        (next: T | ((old: T) => T)) => {
          hooks.slots[index] =
            typeof next === "function"
              ? (next as (old: T) => T)(hooks.slots[index] as T)
              : next;
        },
      ] as const;
    },
    useRef: <T>(initial: T) => {
      const index = hooks.cursor++;
      if (!(index in hooks.slots)) hooks.slots[index] = { current: initial };
      return hooks.slots[index] as { current: T };
    },
    useCallback: <T>(callback: T) => callback,
    useMemo: <T>(factory: () => T) => factory(),
    useEffect: (effect: HookEffect) => {
      hooks.effects.push(effect);
    },
    useLayoutEffect: (effect: HookEffect) => {
      hooks.effects.push(effect);
    },
  };
});
vi.mock("react-native", () => ({
  AccessibilityInfo: { announceForAccessibility: vi.fn() },
  Platform: mocks.platform,
  View: "View",
  Modal: "Modal",
  ScrollView: "ScrollView",
  KeyboardAvoidingView: "KeyboardAvoidingView",
}));
vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0 }),
}));
vi.mock("expo-router", () => ({
  useRouter: () => mocks.router,
  usePathname: () => "/account/security",
}));
vi.mock("@/components/circles-ui", () => ({
  Heading: "Heading",
  Button: "Button",
  C: {},
  IconButton: "IconButton",
  Logo: "Logo",
  T: "T",
}));
vi.mock("@/components/email-auth-form", () => ({
  EmailAuthForm: "EmailAuthForm",
}));
vi.mock("../components/status-message", () => ({
  StatusMessage: "StatusMessage",
}));
vi.mock("@/components/status-message", () => ({
  StatusMessage: "StatusMessage",
}));
vi.mock("@/lib/trpc", () => ({
  trpc: {
    auth: { me: { useQuery: () => mocks.auth } },
    useUtils: () => ({
      client: { auth: { logoutAll: { mutate: mocks.logoutAll } } },
    }),
  },
}));
vi.mock("../lib/credential-admission", () => ({
  credentialAdmission: {
    getSnapshot: () => ({
      hydrated: true,
      admitted: true,
      generation: mocks.generation,
      persistence: "not_needed",
    }),
    subscribe: () => () => undefined,
  },
}));
vi.mock("@/lib/_core/auth", () => ({
  beginIncompleteLogoutCredentialAdmission: () => {
    mocks.events.push("barrier");
    return { confirmPersisted: async () => true };
  },
  confirmIncompleteLogoutRemoteRevocation: async () => {
    mocks.events.push("receipt");
    mocks.remoteConfirmed = true;
  },
  isIncompleteLogoutRemoteRevocationConfirmed: () => mocks.remoteConfirmed,
  clearCredentialAdmissionAfterConfirmedLogout: async () => {
    mocks.events.push("reopen");
    return true;
  },
  getSessionTokenForIncompleteLogoutRecovery: async () => {
    mocks.events.push("capture");
    return mocks.remoteConfirmed ? null : "recovery-proof";
  },
  clearLocalSessionCredentials: mocks.clearCredentials,
}));
vi.mock("@/lib/_core/api", () => ({ logout: mocks.logout }));
vi.mock("@/lib/client-session", async () => import("../lib/client-session"));
vi.mock("@/lib/email-auth-client", () => ({
  cancelAndDrainEmailAuthRequests: async () => {
    mocks.events.push("drain");
  },
}));
vi.mock("@/lib/media-cache", () => ({
  clearPrivateImageCaches: mocks.clearImages,
}));
vi.mock("@/hooks/native-login-transition", () => ({
  logoutNativeSessionAfterEmailAuthDrain: async (options: {
    drainEmailAuthRequests: () => Promise<void>;
    getNativeBearer: () => Promise<string | null>;
    logoutAndPurge: (bearer: string | null) => Promise<void>;
  }) => {
    await options.drainEmailAuthRequests();
    await options.logoutAndPurge(await options.getNativeBearer());
  },
  clearCapturedNativeCredentialsIfCurrent: vi.fn(),
  completeNativeLoginTransition: vi.fn(),
  confirmNativeLoginAfterEmailAuthDrain: vi.fn(),
}));
vi.mock("@/lib/feed-ui-helpers", () => ({
  resolveAuthGateState: () => (mocks.auth.data ? "authenticated" : "guest"),
}));
const { CirclesProvider } = await import("../hooks/circles-context");

function renderProvider(queryClient: QueryClient) {
  hooks.cursor = 0;
  hooks.effects.length = 0;
  const tree = expandComponents(
    CirclesProvider({
      children: null,
      queryClient,
      resetProtectedNavigation: () => {
        mocks.events.push("navigation");
      },
    }),
    // Recovery UI has its own mounted-hook fixtures; do not mix its state slots
    // with this existing plain-function provider lifecycle harness.
    ["SecureSignOutRecoveryModal"],
  );
  if (!isValidElement<{ value: CirclesState }>(tree))
    throw new Error("Expected context provider");
  for (const effect of hooks.effects) effect();
  return tree.props.value;
}

beforeEach(() => {
  hooks.slots.length = 0;
  hooks.effects.length = 0;
  mocks.events.length = 0;
  mocks.generation = 1;
  mocks.remoteConfirmed = false;
  mocks.platform.OS = "ios";
  mocks.auth.data = { id: 7, name: "Member" };
  mocks.logoutAll.mockReset().mockImplementation(async () => {
    mocks.events.push("server");
    return { success: true };
  });
  mocks.logout.mockReset().mockImplementation(async () => {
    mocks.events.push("cookie-logout");
  });
  mocks.clearCredentials.mockReset().mockImplementation(async () => {
    mocks.events.push("credentials");
    return {
      platform: "native",
      nativeBearer: "cleared",
      cachedUserInfo: "cleared",
      httpOnlySessionCookie: "not_applicable",
    };
  });
  mocks.clearImages.mockReset().mockImplementation(async () => {
    mocks.events.push("images");
  });
  mocks.router.replace.mockReset();
  mocks.router.push.mockReset();
});

describe("email auth v1 actual context transitions", () => {
  it("calls protected logoutAll first, then the existing barrier/drain/purge and navigation reset", async () => {
    const queryClient = new QueryClient();
    queryClient.setQueryData(["private", 7], "draft");
    const state = renderProvider(queryClient);
    await state.logoutEverywhere();
    expect(mocks.events.slice(0, 3)).toEqual(["server", "barrier", "receipt"]);
    expect(mocks.events).toContain("drain");
    expect(mocks.events).toContain("credentials");
    expect(mocks.events).toContain("images");
    expect(mocks.events).toContain("navigation");
    expect(mocks.events.indexOf("navigation")).toBeLessThan(
      mocks.events.indexOf("reopen"),
    );
    expect(queryClient.getQueryData(["private", 7])).toBeUndefined();
    expect(mocks.logout).not.toHaveBeenCalled();
    queryClient.clear();
  });

  it("keeps the signed-in account and its data intact after a failed logoutAll server call", async () => {
    mocks.logoutAll.mockRejectedValueOnce(new Error("synthetic outage"));
    const queryClient = new QueryClient();
    queryClient.setQueryData(["private", 7], "draft");
    const state = renderProvider(queryClient);
    await expect(state.logoutEverywhere()).rejects.toThrow("synthetic outage");
    expect(mocks.events).toEqual([]);
    expect(queryClient.getQueryData(["private", 7])).toBe("draft");
    expect(renderProvider(queryClient).user?.id).toBe(7);
    queryClient.clear();
  });

  it("still requires browser cookie logout after an acknowledged account-wide revocation", async () => {
    mocks.platform.OS = "web";
    const queryClient = new QueryClient();
    const state = renderProvider(queryClient);
    await state.logoutEverywhere();
    expect(mocks.events[0]).toBe("server");
    expect(mocks.logout).toHaveBeenCalledOnce();
    expect(mocks.events).toContain("cookie-logout");
    queryClient.clear();
  });

  it("uses the exact ordinary logout when password update could not revoke all sessions", async () => {
    const queryClient = new QueryClient();
    const state = renderProvider(queryClient);
    await state.signOutAfterPasswordUpdate(
      { success: true, signInRequired: true, sessionsRevoked: false },
      "change",
    );
    expect(mocks.logout).toHaveBeenCalledOnce();
    expect(mocks.events).toContain("credentials");
    const treeState = renderProvider(queryClient);
    expect(treeState.passwordResetResult).toBeNull();
    queryClient.clear();
  });

  it("retains only a non-secret reset receipt across purge and restores the public success route", async () => {
    const queryClient = new QueryClient();
    const state = renderProvider(queryClient);
    const result = {
      success: true,
      signInRequired: true,
      sessionsRevoked: true,
    } as const;
    await state.signOutAfterPasswordUpdate(result, "reset");
    expect(mocks.router.replace).toHaveBeenCalledWith("/account/reset");
    expect(renderProvider(queryClient).passwordResetResult).toEqual(result);
    expect(
      JSON.stringify(renderProvider(queryClient).passwordResetResult),
    ).not.toMatch(/token|password|email/i);
    queryClient.clear();
  });

  it("leaves existing recovery blocking active when local cleanup fails after server success", async () => {
    mocks.clearImages.mockRejectedValueOnce(
      new Error("synthetic image cleanup failure"),
    );
    const queryClient = new QueryClient();
    const state = renderProvider(queryClient);
    await expect(state.logoutEverywhere()).rejects.toThrow();
    expect(mocks.events[0]).toBe("server");
    expect(mocks.events).not.toContain("reopen");
    expect(renderProvider(queryClient).authState).toBe("guest");
    queryClient.clear();
  });
});

describe("acknowledged deletion local sign-out uses actual context with synthetic storage/transport", () => {
  it("enters the already-revoked barrier before any drain and purges only the expected A", async () => {
    const queryClient = new QueryClient();
    const state = renderProvider(queryClient);
    if (!state.signOutDeletedAccount)
      throw new Error("Expected deletion-specific completion");
    await state.signOutDeletedAccount({
      expectedActor: 7,
      credentialGeneration: 1,
    });
    expect(mocks.events.slice(0, 2)).toEqual(["barrier", "receipt"]);
    expect(mocks.clearCredentials).toHaveBeenCalledTimes(1);
    expect(mocks.logout).not.toHaveBeenCalled();
    queryClient.clear();
  });
  it("allows only the acknowledged deletion's expected guest at its original generation", async () => {
    const queryClient = new QueryClient();
    const state = renderProvider(queryClient);
    mocks.auth.data = null;
    renderProvider(queryClient);
    if (!state.signOutDeletedAccount)
      throw new Error("Expected deletion-specific completion");
    await state.signOutDeletedAccount({
      expectedActor: 7,
      credentialGeneration: 1,
    });
    expect(mocks.clearCredentials).toHaveBeenCalledTimes(1);
    queryClient.clear();
  });
  it("does not enter a barrier or purge B or a newer credential generation", async () => {
    const queryClient = new QueryClient();
    const state = renderProvider(queryClient);
    if (!state.signOutDeletedAccount)
      throw new Error("Expected deletion-specific completion");
    mocks.auth.data = { id: 8, name: "B" };
    renderProvider(queryClient);
    const beforeReplacementAttempt = [...mocks.events];
    await expect(
      state.signOutDeletedAccount({
        expectedActor: 7,
        credentialGeneration: 1,
      }),
    ).rejects.toThrow("account changed");
    expect(mocks.events).toEqual(beforeReplacementAttempt);
    mocks.auth.data = null;
    mocks.generation = 2;
    renderProvider(queryClient);
    const beforeGenerationAttempt = [...mocks.events];
    await expect(
      state.signOutDeletedAccount({
        expectedActor: 7,
        credentialGeneration: 1,
      }),
    ).rejects.toThrow("account changed");
    expect(mocks.events).toEqual(beforeGenerationAttempt);
    expect(mocks.clearCredentials).not.toHaveBeenCalled();
    queryClient.clear();
  });
});

describe("email auth v1 logoutAll acknowledgement ordering", () => {
  function holdLogoutAll() {
    let acknowledge!: (value: { success: true }) => void;
    mocks.logoutAll.mockImplementation(() => {
      mocks.events.push("server");
      return new Promise<{ success: true }>((resolve) => {
        acknowledge = resolve;
      });
    });
    return (value: { success: true }) => acknowledge(value);
  }

  it("still runs the durable local sign-out when polling shows guest before the acknowledgement", async () => {
    const acknowledge = holdLogoutAll();
    const queryClient = new QueryClient();
    const completion = renderProvider(queryClient).logoutEverywhere();
    // Revocation has committed; auth.me polling observes it first.
    mocks.auth.data = null;
    renderProvider(queryClient);
    acknowledge({ success: true });
    await completion;
    expect(mocks.events.slice(0, 2)).toEqual(["server", "barrier"]);
    expect(mocks.clearCredentials).toHaveBeenCalledTimes(1);
    expect(mocks.events).toContain("drain");
    expect(mocks.events).toContain("images");
    expect(mocks.events).toContain("navigation");
    expect(mocks.events).toContain("reopen");
    queryClient.clear();
  });

  it("does not purge a different account that signed in before the acknowledgement", async () => {
    const acknowledge = holdLogoutAll();
    const queryClient = new QueryClient();
    const completion = renderProvider(queryClient).logoutEverywhere();
    mocks.auth.data = { id: 8, name: "Other member" };
    renderProvider(queryClient);
    acknowledge({ success: true });
    await completion;
    expect(mocks.events).toEqual(["server"]);
    expect(mocks.clearCredentials).not.toHaveBeenCalled();
    queryClient.clear();
  });

  it("does not repeat local sign-out after another credential generation took over", async () => {
    const acknowledge = holdLogoutAll();
    const queryClient = new QueryClient();
    const completion = renderProvider(queryClient).logoutEverywhere();
    mocks.generation = 2;
    mocks.auth.data = null;
    renderProvider(queryClient);
    acknowledge({ success: true });
    await completion;
    expect(mocks.events).toEqual(["server"]);
    expect(mocks.clearCredentials).not.toHaveBeenCalled();
    queryClient.clear();
  });
});

vi.mock("../hooks/text-outbox-context", () => ({
  TextOutboxProvider: ({ children }: { children: unknown }) => children,
  useTextOutbox: () => null,
}));

vi.mock("../components/google-auth-control", () => ({
  GoogleAuthControl: () => null,
}));

vi.mock("../lib/google-auth-client", () => ({
  cancelAndDrainGoogleAuth: async () => undefined,
}));

vi.mock("../lib/invite-intent", () => ({
  invitationAuthReturnPath: async () => null,
  clearInviteIntent: async () => undefined,
}));

// These retained hook/host fixtures test auth form or session cleanup, not the
// new callback/deletion continuation UI. The dedicated composed render suite
// loads those coordinators themselves; here only their host wrapper is doubled.
vi.mock("../components/account-deletion-continuation", () => ({
  AccountDeletionContinuationProvider: ({ children }: { children: unknown }) =>
    children,
}));
vi.mock("../components/google-callback-coordinator", () => ({
  GoogleCallbackContinuationProvider: ({ children }: { children: unknown }) =>
    children,
}));

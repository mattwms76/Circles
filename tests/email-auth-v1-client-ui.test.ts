import {
  Children,
  isValidElement,
  type ReactElement,
  type ReactNode,
} from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  EMAIL_AUTH_FAILURE_MESSAGES,
  PASSWORD_RESET_REQUEST_MESSAGE,
  PASSWORD_RESET_SUCCESS_MESSAGE,
} from "../lib/email-auth-recovery";
import {
  EMAIL_AUTH_SESSION_LIFETIME_HOURS,
  type AccountSecurityStatus,
  type EmailAuthFailureCode,
} from "../shared/email-auth-contract";

// Screens call useLocale() to re-render on a language change; this harness calls
// them as plain functions, so read the active locale without a React dispatcher.
vi.mock("../lib/i18n/use-locale", async () => ({
  useLocale: (await import("../lib/i18n")).getLocale,
}));

type Effect = () => void | (() => void);
type Props = Record<string, unknown> & { children?: ReactNode };
const host = vi.hoisted(() => ({
  cursor: 0,
  refs: 0,
  values: [] as unknown[],
  boxes: [] as { current: unknown }[],
  effects: [] as Effect[],
  cleanups: [] as (() => void)[],
}));
const mocks = vi.hoisted(() => ({
  platform: { OS: "web" },
  authState: "guest",
  user: null as { id: number; name: string } | null,
  fragment: {
    captured: true,
    accessToken: null as string | null,
    type: null as string | null,
    hasProviderError: false,
  },
  query: {
    data: undefined as AccountSecurityStatus | undefined,
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
  },
  queryCall: vi.fn(),
  showLogin: vi.fn(),
  requireAuth: vi.fn(),
  refresh: vi.fn(),
  notify: vi.fn(),
  logoutEverywhere: vi.fn(),
  signOutAfterPasswordUpdate: vi.fn(),
  clearToken: vi.fn(),
  router: { push: vi.fn(), replace: vi.fn() },
  signIn: vi.fn(),
  signUp: vi.fn(),
  resend: vi.fn(),
  requestReset: vi.fn(),
  completeReset: vi.fn(),
  change: vi.fn(),
  status: {
    enabled: true,
    ready: true,
    emailEnabled: true,
    googleEnabled: false,
    confirmationRequired: true,
  },
  statusFails: false,
}));
vi.mock("react", async (original) => {
  const actual = await original<typeof import("react")>();
  return {
    ...actual,
    useState: <T>(initial: T | (() => T)) => {
      const index = host.cursor++;
      if (!(index in host.values))
        host.values[index] =
          typeof initial === "function" ? (initial as () => T)() : initial;
      return [
        host.values[index] as T,
        (next: T | ((old: T) => T)) => {
          host.values[index] =
            typeof next === "function"
              ? (next as (old: T) => T)(host.values[index] as T)
              : next;
        },
      ] as const;
    },
    useRef: <T>(initial: T) => {
      const index = host.refs++;
      if (!(index in host.boxes)) host.boxes[index] = { current: initial };
      return host.boxes[index] as { current: T };
    },
    useCallback: <T>(callback: T) => callback,
    useMemo: <T>(factory: () => T) => factory(),
    useEffect: (effect: Effect) => {
      host.effects.push(effect);
    },
  };
});
vi.mock("react-native", () => ({
  Platform: mocks.platform,
  View: "View",
  Pressable: "Pressable",
  ScrollView: "ScrollView",
  KeyboardAvoidingView: "KeyboardAvoidingView",
  ActivityIndicator: "ActivityIndicator",
}));
vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0 }),
}));
vi.mock("expo-router", () => ({ useRouter: () => mocks.router }));
vi.mock("@/components/circles-ui", () => ({
  Button: "Button",
  C: {},
  Empty: "Empty",
  Heading: "Heading",
  Icon: "Icon",
  IconButton: "IconButton",
  Input: "Input",
  Loading: "Loading",
  T: "T",
}));
vi.mock("@/components/app-shell", () => ({ AppShell: "AppShell" }));
vi.mock("@/components/status-message", () => ({
  StatusMessage: "StatusMessage",
}));
vi.mock("../components/status-message", () => ({
  StatusMessage: "StatusMessage",
}));
vi.mock("@/components/email-recovery-form", () => ({
  EmailDeliveryForm: "EmailDeliveryForm",
  EmailRecoveryFrame: "EmailRecoveryFrame",
}));
vi.mock(
  "@/shared/email-auth-contract",
  async () => import("../shared/email-auth-contract"),
);
vi.mock("@/lib/email-auth-ui", async () => import("../lib/email-auth-ui"));
vi.mock(
  "@/lib/email-auth-recovery",
  async () => import("../lib/email-auth-recovery"),
);
vi.mock("@/lib/email-auth-client", () => ({
  EmailAuthClientError: class extends Error {
    constructor(readonly code: EmailAuthFailureCode) {
      super(EMAIL_AUTH_FAILURE_MESSAGES[code]);
    }
  },
  readEmailAuthStatus: async () => {
    if (mocks.statusFails) throw new Error("status unavailable");
    return { ...mocks.status };
  },
  signInWithEmailPassword: mocks.signIn,
  signUpWithEmailPassword: mocks.signUp,
  connectEmailPassword: vi.fn(),
  resendConfirmationEmail: mocks.resend,
  requestPasswordReset: mocks.requestReset,
  completePasswordReset: mocks.completeReset,
  changePassword: mocks.change,
}));
vi.mock("@/hooks/use-email-auth-recovery", async () => {
  const actual = await import("../hooks/use-email-auth-recovery");
  return {
    ...actual,
    useEmailLinkFragment: () => ({
      fragment: mocks.fragment,
      clearToken: mocks.clearToken,
    }),
  };
});
vi.mock("@/hooks/circles-context", () => ({
  useCircles: () => ({
    authState: mocks.authState,
    user: mocks.user,
    showLogin: mocks.showLogin,
    requireAuth: mocks.requireAuth,
    refresh: mocks.refresh,
    notify: mocks.notify,
    logoutEverywhere: mocks.logoutEverywhere,
    signOutAfterPasswordUpdate: mocks.signOutAfterPasswordUpdate,
    passwordResetResult: null,
    clearPasswordResetResult: vi.fn(),
  }),
}));
vi.mock("@/lib/trpc", () => ({
  trpc: {
    auth: {
      security: {
        useQuery: (...args: unknown[]) => {
          mocks.queryCall(...args);
          return mocks.query;
        },
      },
    },
  },
}));
const { EmailAuthForm } = await import("../components/email-auth-form");
const { default: ResetScreen } = await import("../app/account/reset");
const { default: SecurityScreen } = await import("../app/account/security");
const { default: ConfirmedScreen } = await import("../app/account/confirmed");
const { EmailAuthClientError } = await import("@/lib/email-auth-client");

function expand(node: ReactNode): ReactNode {
  if (!isValidElement<Props>(node)) return node;
  if (typeof node.type === "function")
    return expand((node.type as (props: Props) => ReactNode)(node.props));
  return {
    ...node,
    props: {
      ...node.props,
      children: Children.map(node.props.children, expand),
    },
  };
}
function render(screen: () => ReactNode) {
  host.cursor = 0;
  host.refs = 0;
  host.effects.length = 0;
  return expand(screen());
}
function mount(screen: () => ReactNode) {
  const tree = render(screen);
  for (const effect of host.effects) {
    const cleanup = effect();
    if (cleanup) host.cleanups.push(cleanup);
  }
  return tree;
}
function all(node: ReactNode): ReactElement<Props>[] {
  const found: ReactElement<Props>[] = [];
  Children.forEach(node, (child) => {
    if (!isValidElement<Props>(child)) return;
    found.push(child);
    found.push(...all(child.props.children));
  });
  return found;
}
function element(node: ReactNode, type: string, name: string) {
  const result = all(node).find(
    (child) =>
      child.type === type &&
      [
        child.props.title,
        child.props.accessibilityLabel,
        child.props.label,
      ].includes(name),
  );
  if (!result) throw new Error(`Missing ${type}: ${name}`);
  return result;
}
function press(node: ReactNode, name: string) {
  const result = all(node).find(
    (child) =>
      ["Button", "Pressable", "Empty"].includes(String(child.type)) &&
      [
        child.props.title,
        child.props.accessibilityLabel,
        child.props.action,
      ].includes(name),
  );
  const handler = result?.props.onPress ?? result?.props.onAction;
  if (typeof handler !== "function") throw new Error(`Missing action: ${name}`);
  handler();
}
function input(node: ReactNode, label: string, value: string) {
  const control = element(node, "Input", label);
  if (typeof control.props.onChangeText !== "function")
    throw new Error("Missing input handler");
  control.props.onChangeText(value);
}
function text(node: ReactNode) {
  return all(node)
    .flatMap((child) => [
      child.props.title,
      child.props.message,
      Children.toArray(child.props.children)
        .filter((value) => typeof value === "string")
        .join(""),
    ])
    .join(" ");
}
async function settle() {
  for (let i = 0; i < 12; i++) await Promise.resolve();
}
const signup = { success: true, confirmationRequired: true };
const delivery = { success: true, delivery: "requested" };
const updated = { success: true, signInRequired: true, sessionsRevoked: true };
const linked: AccountSecurityStatus = {
  emailSignInLinked: true,
  accountEmail: "member@example.test",
  canChangePassword: true,
  emailAuthAvailable: true,
  sessionLifetimeHours: EMAIL_AUTH_SESSION_LIFETIME_HOURS,
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(100_000);
  host.cursor = 0;
  host.refs = 0;
  host.values.length = 0;
  host.boxes.length = 0;
  host.effects.length = 0;
  host.cleanups.length = 0;
  mocks.platform.OS = "web";
  mocks.authState = "guest";
  mocks.user = null;
  mocks.fragment = {
    captured: true,
    accessToken: null,
    type: null,
    hasProviderError: false,
  };
  mocks.query.data = linked;
  mocks.query.isLoading = false;
  mocks.query.isError = false;
  for (const mock of [
    mocks.queryCall,
    mocks.showLogin,
    mocks.requireAuth,
    mocks.refresh,
    mocks.notify,
    mocks.clearToken,
    mocks.router.push,
    mocks.router.replace,
  ])
    mock.mockReset();
  mocks.requireAuth.mockImplementation((action?: () => void) => {
    if (!mocks.user) {
      mocks.showLogin();
      return false;
    }
    action?.();
    return true;
  });
  mocks.clearToken.mockImplementation(() => {
    mocks.fragment.accessToken = null;
  });
  mocks.status = {
    enabled: true,
    ready: true,
    emailEnabled: true,
    googleEnabled: false,
    confirmationRequired: true,
  };
  mocks.statusFails = false;
  mocks.signIn.mockReset().mockResolvedValue(undefined);
  mocks.signUp.mockReset().mockResolvedValue(signup);
  mocks.resend.mockReset().mockResolvedValue(delivery);
  mocks.requestReset.mockReset().mockResolvedValue(delivery);
  mocks.completeReset.mockReset().mockResolvedValue(updated);
  mocks.change.mockReset().mockResolvedValue(updated);
  mocks.logoutEverywhere.mockReset().mockResolvedValue(undefined);
  mocks.signOutAfterPasswordUpdate.mockReset().mockResolvedValue(undefined);
});
afterEach(() => {
  for (const cleanup of host.cleanups) cleanup();
  vi.useRealTimers();
});

async function readyForm(
  onClose: () => void = vi.fn(),
  onConnectExisting: () => void = vi.fn(),
) {
  const screen = () =>
    EmailAuthForm({
      mode: "signIn",
      presentation: "embedded",
      onAuthenticated: async () => true,
      onClose,
      onConnectExisting,
    });
  mount(screen);
  await settle();
  return { screen, tree: render(screen), onClose, onConnectExisting };
}

describe("email auth v1 credential form interactions", () => {
  it("offers no ordinary the previous platform sign-in and closes before the existing-account email route entry", async () => {
    const order: string[] = [];
    const form = await readyForm(
      () => {
        order.push("close");
      },
      () => {
        order.push("link");
        mocks.router.push("/account/email");
      },
    );
    expect(text(form.tree)).not.toMatch(/the previous platform|OAuth/);
    expect(text(form.tree)).toContain(
      "Have an existing Circles account? Link it to email",
    );
    press(form.tree, "Connect existing Circles account");
    expect(order).toEqual(["close", "link"]);
    expect(mocks.router.push).toHaveBeenCalledWith("/account/email");
  });

  it("uses an email-only forgot form, generic success, and a shared 60-second resend cooldown", async () => {
    const form = await readyForm();
    press(form.tree, "Forgot password?");
    let tree = render(form.screen);
    expect(all(tree).filter((child) => child.type === "Input")).toHaveLength(1);
    input(tree, "Email address", "member@example.test");
    tree = render(form.screen);
    press(tree, "Send reset link");
    await settle();
    tree = render(form.screen);
    expect(mocks.requestReset).toHaveBeenCalledWith(
      "member@example.test",
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
    expect(text(tree)).toContain(PASSWORD_RESET_REQUEST_MESSAGE);
    expect(text(tree)).toContain("Resend reset link (60s)");
    expect(element(tree, "Button", "Send reset link").props.disabled).toBe(
      true,
    );
    press(tree, "Send reset link");
    expect(mocks.requestReset).toHaveBeenCalledTimes(1);
  });

  it("keeps confirmation instructions after signup, clears the password and starts resend cooldown", async () => {
    const form = await readyForm();
    press(form.tree, "Create an account with email");
    let tree = render(form.screen);
    input(tree, "Email address", "member@example.test");
    input(tree, "Password", "private-password");
    tree = render(form.screen);
    press(tree, "Create account");
    await settle();
    tree = render(form.screen);
    expect(text(tree)).toContain("check your email to confirm it");
    expect(text(tree)).toContain("Resend confirmation email (60s)");
    expect(
      element(tree, "Button", "Resend confirmation email").props.disabled,
    ).toBe(true);
    press(tree, "Back to email sign in");
    tree = render(form.screen);
    expect(element(tree, "Input", "Password").props.value).toBe("");
  });

  it("explains EMAIL_NOT_CONFIRMED and offers an enumeration-safe confirmation resend", async () => {
    mocks.signIn.mockRejectedValueOnce(
      new EmailAuthClientError("EMAIL_NOT_CONFIRMED"),
    );
    const form = await readyForm();
    let tree = form.tree;
    input(tree, "Email address", "member@example.test");
    input(tree, "Password", "private-password");
    tree = render(form.screen);
    press(tree, "Sign in");
    await settle();
    tree = render(form.screen);
    expect(text(tree)).toContain("Confirm your email before signing in");
    expect(element(tree, "Input", "Password").props.value).toBe("");
    press(tree, "Resend confirmation email");
    await settle();
    tree = render(form.screen);
    expect(mocks.resend).toHaveBeenCalledOnce();
    expect(text(tree)).toContain("If confirmation is needed");
    expect(
      element(tree, "Button", "Resend confirmation email").props.disabled,
    ).toBe(true);
  });
});

describe("email auth v1 recovery route decisions", () => {
  it("shows an invalid reset link email-delivery form without a password input", () => {
    const tree = mount(ResetScreen);
    expect(text(tree)).toContain("This reset link is invalid or has expired");
    expect(
      all(tree).find((child) => child.type === "EmailDeliveryForm")?.props.kind,
    ).toBe("reset");
    expect(all(tree).filter((child) => child.type === "Input")).toHaveLength(0);
  });

  it("never accepts native reset tokens and sends the user back to sign-in", () => {
    mocks.platform.OS = "android";
    mocks.fragment.accessToken = "in-memory";
    const tree = mount(ResetScreen);
    expect(text(tree)).toContain("web browser");
    expect(all(tree).filter((child) => child.type === "Input")).toHaveLength(0);
    press(tree, "Back to sign in");
    expect(mocks.showLogin).toHaveBeenCalledOnce();
    expect(mocks.completeReset).not.toHaveBeenCalled();
  });

  it("validates matching passwords before posting and displays successful reset with no new session", async () => {
    mocks.fragment.accessToken = "in-memory";
    let tree = mount(ResetScreen);
    input(tree, "New password", "new-password");
    input(tree, "Confirm new password", "different-password");
    tree = render(ResetScreen);
    press(tree, "Update password");
    expect(mocks.completeReset).not.toHaveBeenCalled();
    expect(text(render(ResetScreen))).toContain("don’t match");
    tree = render(ResetScreen);
    input(tree, "Confirm new password", "new-password");
    tree = render(ResetScreen);
    press(tree, "Update password");
    await settle();
    tree = render(ResetScreen);
    expect(mocks.completeReset).toHaveBeenCalledWith(
      { accessToken: "in-memory", password: "new-password" },
      expect.any(Object),
    );
    expect(text(tree)).toContain(PASSWORD_RESET_SUCCESS_MESSAGE);
    expect(mocks.clearToken).toHaveBeenCalledOnce();
    expect(mocks.signOutAfterPasswordUpdate).not.toHaveBeenCalled();
    press(tree, "Sign in with your new password");
    expect(mocks.showLogin).toHaveBeenCalledOnce();
  });

  it("purges an existing signed-in browser after reset and warns honestly when sessions were not revoked", async () => {
    mocks.user = { id: 7, name: "Member" };
    mocks.authState = "authenticated";
    mocks.fragment.accessToken = "in-memory";
    const partial = { ...updated, sessionsRevoked: false };
    mocks.completeReset.mockResolvedValueOnce(partial);
    let tree = mount(ResetScreen);
    input(tree, "New password", "new-password");
    input(tree, "Confirm new password", "new-password");
    tree = render(ResetScreen);
    press(tree, "Update password");
    await settle();
    tree = render(ResetScreen);
    expect(mocks.signOutAfterPasswordUpdate).toHaveBeenCalledWith(
      partial,
      "reset",
    );
    expect(text(tree)).toContain('Sign in and use "Sign out of all devices"');
  });

  it.each(["WEAK_PASSWORD", "SAME_PASSWORD", "RESET_LINK_INVALID"] as const)(
    "handles %s without raw provider copy or retained password fields",
    async (code) => {
      mocks.fragment.accessToken = "in-memory";
      mocks.completeReset.mockRejectedValueOnce(new EmailAuthClientError(code));
      let tree = mount(ResetScreen);
      input(tree, "New password", "new-password");
      input(tree, "Confirm new password", "new-password");
      tree = render(ResetScreen);
      press(tree, "Update password");
      await settle();
      tree = render(ResetScreen);
      if (code === "RESET_LINK_INVALID") {
        expect(text(tree)).toContain(
          "This reset link is invalid or has expired",
        );
        expect(mocks.clearToken).toHaveBeenCalledOnce();
      } else {
        expect(text(tree)).toContain(EMAIL_AUTH_FAILURE_MESSAGES[code]);
        expect(element(tree, "Input", "New password").props.value).toBe("");
      }
    },
  );

  it("shows expired-confirmation recovery without treating the fragment as a login", () => {
    mocks.fragment.hasProviderError = true;
    const tree = mount(ConfirmedScreen);
    expect(text(tree)).toContain(
      "This confirmation link is invalid or has expired",
    );
    expect(
      all(tree).find((child) => child.type === "EmailDeliveryForm")?.props.kind,
    ).toBe("confirmation");
    expect(mocks.showLogin).not.toHaveBeenCalled();
  });
});

describe("email auth v1 security screen authority and controls", () => {
  it("never queries or reveals private security data to guests", () => {
    const tree = mount(SecurityScreen);
    expect(mocks.queryCall).not.toHaveBeenCalled();
    expect(text(tree)).not.toContain("member@example.test");
    press(tree, "Sign in");
    expect(mocks.requireAuth).toHaveBeenCalledOnce();
    expect(mocks.showLogin).toHaveBeenCalledOnce();
  });

  it("separates account query affinity and offers connect when email sign-in is not linked", () => {
    mocks.user = { id: 7, name: "Member" };
    mocks.authState = "authenticated";
    mocks.query.data = {
      ...linked,
      emailSignInLinked: false,
      canChangePassword: false,
    };
    const tree = mount(SecurityScreen);
    expect(mocks.queryCall).toHaveBeenCalledWith(
      undefined,
      expect.objectContaining({
        enabled: true,
        retry: false,
        staleTime: 0,
        queryKeyHashFn: expect.any(Function),
      }),
    );
    expect(text(tree)).toContain("Email sign-in is not linked");
    expect(all(tree).filter((child) => child.type === "Input")).toHaveLength(0);
    press(tree, "Connect email sign-in");
    expect(mocks.router.push).toHaveBeenCalledWith("/account/email");
    expect(text(tree)).toContain("after 12 hours");
  });

  it("prefills an editable linked email and signs out after successful password change", async () => {
    mocks.user = { id: 7, name: "Member" };
    mocks.authState = "authenticated";
    let tree = mount(SecurityScreen);
    expect(element(tree, "Input", "Email sign-in address").props.value).toBe(
      "member@example.test",
    );
    expect(element(tree, "Input", "Email sign-in address").props.editable).toBe(
      true,
    );
    input(tree, "Email sign-in address", "updated@example.test");
    input(tree, "Current password", "old-password");
    input(tree, "New password", "new-password");
    input(tree, "Confirm new password", "new-password");
    tree = render(SecurityScreen);
    press(tree, "Change password");
    await settle();
    expect(mocks.change).toHaveBeenCalledWith(
      {
        email: "updated@example.test",
        currentPassword: "old-password",
        newPassword: "new-password",
      },
      expect.any(Object),
    );
    expect(mocks.signOutAfterPasswordUpdate).toHaveBeenCalledWith(
      updated,
      "change",
    );
    expect(
      element(render(SecurityScreen), "Input", "Current password").props.value,
    ).toBe("");
  });

  it.each([
    "EMAIL_NOT_LINKED",
    "SAME_PASSWORD",
    "WEAK_PASSWORD",
    "INVALID_CREDENTIALS",
    "RATE_LIMITED",
    "UNAVAILABLE",
  ] as const)(
    "shows friendly %s password-change errors without signing out",
    async (code) => {
      mocks.user = { id: 7, name: "Member" };
      mocks.authState = "authenticated";
      mocks.change.mockRejectedValueOnce(new EmailAuthClientError(code));
      let tree = mount(SecurityScreen);
      input(tree, "Current password", "old-password");
      input(tree, "New password", "new-password");
      input(tree, "Confirm new password", "new-password");
      tree = render(SecurityScreen);
      press(tree, "Change password");
      await settle();
      expect(text(render(SecurityScreen))).toContain(
        EMAIL_AUTH_FAILURE_MESSAGES[code],
      );
      expect(mocks.signOutAfterPasswordUpdate).not.toHaveBeenCalled();
    },
  );

  it("requires a logout-all confirmation and leaves failed revocation visible", async () => {
    mocks.user = { id: 7, name: "Member" };
    mocks.authState = "authenticated";
    mocks.logoutEverywhere.mockRejectedValueOnce(new Error("synthetic outage"));
    let tree = mount(SecurityScreen);
    press(tree, "Sign out of all devices");
    expect(mocks.logoutEverywhere).not.toHaveBeenCalled();
    tree = render(SecurityScreen);
    expect(text(tree)).toContain("Sign out on every device?");
    press(tree, "Confirm sign out of all devices");
    await settle();
    expect(mocks.logoutEverywhere).toHaveBeenCalledOnce();
    expect(text(render(SecurityScreen))).toContain(
      "We couldn’t sign out of all devices",
    );
    expect(mocks.signOutAfterPasswordUpdate).not.toHaveBeenCalled();
  });
  it.each(["failed", "loading"] as const)(
    "keeps account-wide logout available while the security details query is %s",
    async (queryState) => {
      mocks.user = { id: 7, name: "Member" };
      mocks.authState = "authenticated";
      mocks.query.data = undefined;
      if (queryState === "failed") mocks.query.isError = true;
      else mocks.query.isLoading = true;
      mocks.query.refetch.mockReset();
      let tree = mount(SecurityScreen);
      if (queryState === "failed") {
        expect(text(tree)).toContain("We couldn’t load account security.");
        press(tree, "Try again");
        expect(mocks.query.refetch).toHaveBeenCalledOnce();
      } else {
        expect(all(tree).some((child) => child.type === "Loading")).toBe(true);
      }
      expect(text(tree)).not.toContain("member@example.test");
      expect(all(tree).filter((child) => child.type === "Input")).toHaveLength(
        0,
      );
      press(tree, "Sign out of all devices");
      tree = render(SecurityScreen);
      press(tree, "Confirm sign out of all devices");
      await settle();
      expect(mocks.logoutEverywhere).toHaveBeenCalledOnce();
      expect(text(render(SecurityScreen))).toContain("after 12 hours");
    },
  );
});

describe("email sign-in availability presentation", () => {
  async function availabilityForm(
    props: { hideWhenUnavailable?: boolean; mode?: "signIn" | "connect" } = {},
  ) {
    const screen = () =>
      EmailAuthForm({
        mode: props.mode ?? "signIn",
        presentation: "embedded",
        hideWhenUnavailable: props.hideWhenUnavailable,
        separator: "SEPARATOR",
        onAuthenticated: async () => true,
        onClose: vi.fn(),
      });
    mount(screen);
    await settle();
    return render(screen);
  }

  it("leaves a disabled email method out entirely when another method is offered", async () => {
    mocks.status = { ...mocks.status, enabled: false, emailEnabled: false };
    const tree = await availabilityForm({ hideWhenUnavailable: true });
    expect(tree).toBeNull();
  });

  it("leaves a not-ready email method out when another method is offered", async () => {
    mocks.status = { ...mocks.status, ready: false };
    expect(await availabilityForm({ hideWhenUnavailable: true })).toBeNull();
  });

  it("offers only a quiet retry, never an error, when the check itself failed", async () => {
    mocks.statusFails = true;
    const tree = await availabilityForm({ hideWhenUnavailable: true });
    expect(text(tree)).toContain("Email sign-in didn’t load.");
    expect(element(tree, "Button", "Try email again")).toBeTruthy();
    expect(
      all(tree).filter((child) => child.props.tone === "error"),
    ).toHaveLength(0);
  });

  it("shows the separator and form once email sign-in is available", async () => {
    const tree = await availabilityForm({ hideWhenUnavailable: true });
    expect(text(tree)).toContain("SEPARATOR");
    expect(element(tree, "Input", "Email address")).toBeTruthy();
  });

  it("explains an unavailable sole method with a calm note in user terms", async () => {
    mocks.status = { ...mocks.status, enabled: false, emailEnabled: false };
    const tree = await availabilityForm();
    const note = all(tree).find(
      (child) => child.props.message === "Email sign-in isn’t available",
    );
    expect(note?.props.tone).toBe("info");
    expect(text(tree)).not.toMatch(/environment|Supabase/);
  });

  it("describes connecting email without naming the auth provider", async () => {
    const tree = await availabilityForm({ mode: "connect" });
    expect(text(tree)).toContain(
      "Use an email address you’ve already confirmed.",
    );
    expect(text(tree)).not.toContain("Supabase");
  });
});

vi.mock("../lib/google-auth-client", () => ({
  cancelAndDrainGoogleAuth: async () => undefined,
  getGoogleAuthAvailability: async () => ({
    enabled: false,
    ready: false,
    protocol: "google_oidc",
    reason: "disabled",
  }),
}));

vi.mock("expo-image-picker", () => ({
  launchImageLibraryAsync: vi.fn(),
  requestMediaLibraryPermissionsAsync: vi.fn(),
}));

vi.mock("../components/google-security-controls", () => ({
  GoogleSecurityControls: () => null,
}));

vi.mock("../components/account-data-controls", () => ({
  AccountDataControls: () => null,
}));

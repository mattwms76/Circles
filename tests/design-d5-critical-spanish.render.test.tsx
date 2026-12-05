import { createElement } from "react";
import { act, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  allText,
  byProp,
  byType,
  flush,
  press,
  renderTree,
  rerender,
  type,
} from "./helpers/render-tree";
import { localizeFixedMessage, setLocale, t } from "../lib/i18n";
import {
  interestLabel,
  interestRecommendationLabel,
} from "../lib/design-d5-interest-label";
import { INTERESTS } from "../shared/onboarding";

const fixture = vi.hoisted(() => ({
  actor: 9101,
  state: "required",
  platform: "ios",
  save: vi.fn(),
  resetResult: null as null | { sessionsRevoked: boolean },
  confirm: vi.fn(),
  reset: vi.fn(),
  signIn: vi.fn(),
  status: vi.fn(),
  busy: false,
  setAgeError: null as null | ((value: string) => void),
}));
vi.mock("react-native", () => ({
  View: "View",
  ScrollView: "ScrollView",
  Pressable: "Pressable",
  KeyboardAvoidingView: "KeyboardAvoidingView",
  ActivityIndicator: "ActivityIndicator",
  Platform: {
    get OS() {
      return fixture.platform;
    },
  },
}));
vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0 }),
}));
vi.mock("expo-router", () => ({
  usePathname: () => "/",
  useLocalSearchParams: () => ({}),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));
vi.mock("../hooks/circles-context", () => ({
  useCircles: () => ({
    user: { id: fixture.actor },
    authState: "authenticated",
    showLogin: vi.fn(),
    passwordResetResult: fixture.resetResult,
    clearPasswordResetResult: vi.fn(),
  }),
}));
vi.mock("../hooks/server/use-age-gate-data", () => ({
  useAgeGateData: () => ({
    status: { data: { state: fixture.state }, refetch: vi.fn() },
  }),
}));
vi.mock("../hooks/server/use-age-step-screen-data", () => ({
  useAgeStepScreenData: ({
    setMessage,
  }: {
    setMessage: (value: string) => void;
  }) => {
    fixture.setAgeError = setMessage;
    return { confirm: { mutate: fixture.confirm, isPending: fixture.busy } };
  },
}));
vi.mock("../components/account-data-controls", () => ({
  AccountDataControls: () =>
    createElement(
      "DataRights",
      null,
      t("account.downloadMyData"),
      t("account.deleteMyAccount"),
    ),
}));
vi.mock("../components/signed-out-welcome", () => ({
  SignedOutWelcome: () => null,
}));
vi.mock("../components/app-shell", () => ({ AppShell: "AppShell" }));
vi.mock("../components/circles-ui", () => ({
  View: "View",
  Button: "Button",
  Input: "Input",
  T: "Text",
  Heading: "Text",
  Loading: "Loading",
  Icon: "Icon",
  IconButton: "IconButton",
  Empty: "Empty",
  C: {},
  s: {},
}));
vi.mock("../components/status-message", () => ({
  StatusMessage: ({ message, ...props }: { message: string }) =>
    message ? createElement("Status", props, message) : null,
}));
vi.mock("../lib/google-auth-client", () => ({
  cancelAndDrainGoogleAuth: async () => undefined,
}));
vi.mock("../lib/email-auth-client", () => ({
  readEmailAuthStatus: fixture.status,
  requestPasswordReset: fixture.reset,
  signInWithEmailPassword: fixture.signIn,
  signUpWithEmailPassword: vi.fn(),
  connectEmailPassword: vi.fn(),
  resendConfirmationEmail: vi.fn(),
  EmailAuthClientError: class extends Error {
    code: string;
    constructor(code: string) {
      super(code);
      this.code = code;
    }
  },
}));
const { AgeGate } = await import("../components/age-gate");
const {
  default: OnboardingScreen,
  InterestChooser,
  RecommendationCard,
} = await import("../app/onboarding");
const { EmailAuthForm } = await import("../components/email-auth-form");
const { default: ResetScreen } = await import("../app/account/reset");
let tree: ReactTestRenderer | null = null;
beforeEach(() => {
  fixture.actor = 9101;
  fixture.state = "required";
  fixture.platform = "ios";
  fixture.resetResult = null;
  fixture.save
    .mockReset()
    .mockRejectedValue(new Error("synthetic failed transport"));
  fixture.busy = false;
  fixture.confirm.mockReset();
  fixture.reset.mockReset().mockResolvedValue({});
  fixture.signIn.mockReset().mockRejectedValue({ code: "INVALID_CREDENTIALS" });
  fixture.status
    .mockReset()
    .mockResolvedValue({ enabled: true, emailEnabled: true, ready: true });
  setLocale("en");
});
afterEach(async () => {
  if (tree) await act(async () => tree!.unmount());
  tree = null;
  setLocale("en");
});
function input() {
  return byType(tree!, "Input")[0];
}

describe("D5 critical fixed Spanish copy (synthetic React hosts, not provider/native proof)", () => {
  it("renders numeric date paste, full interpreted preview, strict invalid feedback and direct data rights", async () => {
    tree = await renderTree(<AgeGate>Protected content</AgeGate>);
    expect(input().props).toMatchObject({
      inputMode: "numeric",
      keyboardType: "number-pad",
      editable: true,
    });
    await type(input(), "2008052");
    expect(input().props.value).toBe("2008-05-2");
    expect(byProp(tree, "title", "Continue")[0].props.disabled).toBe(true);
    expect(byProp(tree, "testID", "birthdate-interpreted-date")).toHaveLength(
      0,
    );
    await type(input(), "20080521");
    expect(input().props.value).toBe("2008-05-21");
    expect(allText(tree)).toContain("May 21, 2008");
    await act(async () =>
      input().props.onSelectionChange({
        nativeEvent: { selection: { start: 6, end: 7 } },
      }),
    );
    await type(input(), "2008-06-21");
    expect(input().props.selection).toEqual({ start: 7, end: 7 });
    expect(allText(tree)).toContain("June 21, 2008");
    await type(input(), "20080521");
    await act(async () => setLocale("es"));
    expect(input().props.value).toBe("2008-05-21");
    expect(allText(tree)).toContain("21 de mayo de 2008");
    expect(allText(tree)).toContain("Espacio Adulto");
    expect(allText(tree)).toContain("Descargar mis datos");
    expect(allText(tree)).toContain("Eliminar mi cuenta");
    await type(input(), "2008-02-30");
    expect(allText(tree)).toContain("fecha de nacimiento válida");
    await press(byProp(tree, "title", "Continuar")[0]);
    expect(fixture.confirm).not.toHaveBeenCalled();
    await type(input(), "2008-05-21");
    await press(byProp(tree, "title", "Continuar")[0]);
    expect(fixture.confirm).toHaveBeenCalledWith({ dateOfBirth: "2008-05-21" });
    await act(async () => fixture.setAgeError!(t("ageGate.d1AgeSaveError")));
    await act(async () => setLocale("en"));
    expect(allText(tree)).toContain("We couldn’t confirm your date of birth");
    expect(input().props.value).toBe("2008-05-21");
    fixture.actor = 9102;
    await rerender(tree, <AgeGate>Protected content</AgeGate>);
    expect(input().props.value).toBe("");
  });
  it.each(["refused", "suspended", "pending_verification"])(
    "localizes eligibility %s without exposing protected content",
    async (state) => {
      fixture.state = state;
      setLocale("es");
      tree = await renderTree(<AgeGate>Protected content</AgeGate>);
      expect(allText(tree)).not.toMatch(
        /Protected content|people aged|suspended for breaking|confirming your age/,
      );
      expect(byType(tree, "DataRights")).toHaveLength(1);
    },
  );
  it("maps every interest by stable ID and keeps selected drafts across locale", async () => {
    const onToggle = vi.fn();
    tree = await renderTree(
      <InterestChooser
        selected={["food", "music"]}
        disabled={false}
        onToggle={onToggle}
      />,
    );
    const english = byType(tree, "Pressable").map(
      (item) => item.props.accessibilityLabel,
    );
    expect(english).toContain("Food & cooking");
    await act(async () => setLocale("es"));
    expect(
      byType(tree, "Pressable").map((item) => item.props.accessibilityLabel),
    ).toEqual(INTERESTS.map((item) => interestLabel(item.id)));
    expect(allText(tree)).toContain("Comida y cocina");
    const music = byProp(tree, "accessibilityLabel", "Música")[0];
    expect(music.props.accessibilityState.checked).toBe(true);
    await press(music);
    expect(onToggle).toHaveBeenCalledWith("music");
    expect(interestRecommendationLabel(["food", "music"])).toBe(
      "Porque elegiste Música y Comida y cocina.",
    );
  });
  it("renders localized recommendation metadata/helper without translating circle content", async () => {
    setLocale("es");
    tree = await renderTree(
      <RecommendationCard
        circle={
          {
            id: 9201,
            name: "User authored English name",
            description: "User authored English description",
            category: "Food",
            privacy: "public",
            memberCount: 2,
          } as never
        }
        reason={interestRecommendationLabel(["food"])}
        joined={false}
        pending={false}
        busy={false}
        onJoin={vi.fn()}
      />,
    );
    expect(allText(tree)).toContain("User authored English description");
    expect(allText(tree)).toContain("2 miembros · círculo público");
    expect(allText(tree)).toContain("Porque elegiste Comida y cocina.");
  });
  it("retains email/password input and relocalizes fixed error on language changes", async () => {
    tree = await renderTree(
      <EmailAuthForm
        mode="signIn"
        onAuthenticated={async () => true}
        onClose={vi.fn()}
      />,
    );
    await flush();
    await type(
      byProp(tree, "accessibilityLabel", "Email address")[0],
      "draft@example.test",
    );
    await type(
      byProp(tree, "accessibilityLabel", "Password")[0],
      "  private draft  ",
    );
    await act(async () => setLocale("es"));
    expect(
      byProp(tree, "accessibilityLabel", "Dirección de correo")[0].props.value,
    ).toBe("draft@example.test");
    expect(
      byProp(tree, "accessibilityLabel", "Contraseña")[0].props.value,
    ).toBe("  private draft  ");
    await press(byProp(tree, "title", "Iniciar sesión")[0]);
    await flush();
    expect(allText(tree)).toContain(
      "El correo o la contraseña actual son incorrectos",
    );
    await act(async () => setLocale("en"));
    expect(allText(tree)).toContain("Email or current password is incorrect");
    expect(fixture.signIn).toHaveBeenCalledWith(
      "draft@example.test",
      "  private draft  ",
      expect.anything(),
    );
  });
  it("relocalizes imported fixed recovery notices in both directions, not arbitrary content", () => {
    // Read exact catalog source, not guessed provider/string text.
    const fixed = t("auth.ifAnAccountExistsForThat");
    setLocale("es");
    const translated = localizeFixedMessage(fixed, ["auth"]);
    expect(translated).toBe(t("auth.ifAnAccountExistsForThat"));
    setLocale("en");
    expect(localizeFixedMessage(translated, ["auth"])).toBe(fixed);
    expect(localizeFixedMessage("User authored content", ["auth"])).toBe(
      "User authored content",
    );
  });
  it("retains actual mounted wizard selections after a locale change and failed save, never adopting them under B", async () => {
    tree = await renderTree(<OnboardingScreen />);
    await press(byProp(tree, "accessibilityLabel", "Music")[0]);
    await act(async () => setLocale("es"));
    expect(
      byProp(tree, "accessibilityLabel", "Música")[0].props.accessibilityState
        .checked,
    ).toBe(true);
    await press(byProp(tree, "title", "Siguiente: ver círculos")[0]);
    await flush();
    expect(fixture.save).toHaveBeenCalledWith({
      interests: ["music"],
      viewerScope: 9101,
      step: "circles",
    });
    expect(allText(tree)).toContain("No se pudieron guardar tus intereses");
    await act(async () => setLocale("en"));
    expect(allText(tree)).toContain("Your interests couldn’t be saved");
    expect(
      byProp(tree, "accessibilityLabel", "Music")[0].props.accessibilityState
        .checked,
    ).toBe(true);
    fixture.actor = 9102;
    await rerender(tree, <OnboardingScreen />);
    expect(byProp(tree, "testID", "onboarding-interest-chooser")).toHaveLength(
      0,
    );
  });
  it("renders password-reset success and unfinished session recovery in the current locale, not the import locale", async () => {
    fixture.platform = "web";
    fixture.resetResult = { sessionsRevoked: false };
    setLocale("es");
    tree = await renderTree(<ResetScreen />);
    expect(allText(tree)).toContain("Contraseña actualizada");
    expect(allText(tree)).toContain(
      "No pudimos cerrar todas las sesiones existentes",
    );
    await act(async () => setLocale("en"));
    expect(allText(tree)).toContain("Password updated");
    expect(allText(tree)).toContain("We couldn’t end all existing sessions");
  });
  it("relocalizes a successful reset-link request while retaining the mounted address draft", async () => {
    tree = await renderTree(
      <EmailAuthForm
        mode="signIn"
        onAuthenticated={async () => true}
        onClose={vi.fn()}
      />,
    );
    await flush();
    await press(byProp(tree, "title", "Forgot password?")[0]);
    await type(
      byProp(tree, "accessibilityLabel", "Email address")[0],
      "recovery@example.test",
    );
    await press(byProp(tree, "title", "Send reset link")[0]);
    await flush();
    await act(async () => setLocale("es"));
    expect(allText(tree)).toContain(t("auth.ifAnAccountExistsForThat"));
    expect(
      byProp(tree, "accessibilityLabel", "Dirección de correo")[0].props.value,
    ).toBe("recovery@example.test");
  });
});

vi.mock("../hooks/server/use-onboarding-screen-data", () => ({
  useOnboardingScreenData: () => ({
    status: {
      data: {
        userId: 9101,
        interests: [],
        step: "interests",
        completedAt: null,
      },
    },
  }),
}));
vi.mock("../hooks/server/use-onboarding-wizard-data", () => ({
  useOnboardingWizardData: () => ({
    utils: {},
    save: { mutateAsync: fixture.save },
    finish: {},
    membership: {},
    recommendations: {},
  }),
}));
vi.mock("../lib/trpc", () => ({
  trpc: {
    useUtils: () => ({
      onboarding: { ageStatus: { invalidate: vi.fn() } },
      client: { onboarding: { retryAgeVerification: { mutate: vi.fn() } } },
    }),
    onboarding: {
      ageVerification: {
        useQuery: () => ({
          isFetchedAfterMount: true,
          isFetching: false,
          isError: false,
          data: {
            state: "pending",
            retryAvailable: false,
            retryAfterSeconds: 30,
          },
          refetch: vi.fn(),
        }),
      },
    },
  },
}));
vi.mock("../lib/credential-admission", () => ({
  credentialAdmission: {
    subscribe: () => () => undefined,
    getSnapshot: () => ({ admitted: true, hydrated: true, generation: 0 }),
    isGenerationAdmitted: () => true,
  },
}));

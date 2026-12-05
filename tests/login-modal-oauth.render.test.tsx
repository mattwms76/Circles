import { describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { allText, byProp, press, renderTree } from "./helpers/render-tree";
import { CirclesLoginModal } from "../components/circles-provider/circles-login-modal";

// The screen layer is exercised as host components: this asserts behaviour, not styling.
vi.mock("react-native", () => ({
  KeyboardAvoidingView: "KeyboardAvoidingView",
  Modal: "Modal",
  Platform: { OS: "web" },
  ScrollView: "ScrollView",
  StyleSheet: { create: (styles: Record<string, unknown>) => styles },
  Text: "Text",
  View: "View",
}));

vi.mock("../hooks/circles-context-core", () => ({
  useCircles: () => ({ user: null }),
}));
vi.mock("../components/google-auth-control", () => ({
  GoogleAuthControl: "GoogleAuthControl",
}));
vi.mock("../lib/google-auth-client", () => ({
  cancelAndDrainGoogleAuth: async () => {},
}));
vi.mock("../lib/invite-intent", () => ({
  readInviteOAuthContinuation: async () => null,
}));
vi.mock("../lib/credential-admission", () => ({
  credentialAdmission: {
    getSnapshot: () => ({ admitted: true, hydrated: true, generation: 0 }),
    isGenerationAdmitted: (value: number) => value === 0,
  },
}));
const oauth = vi.hoisted(() => ({ startOAuthLogin: vi.fn() }));
vi.mock("@/constants/oauth", () => ({
  startOAuthLogin: oauth.startOAuthLogin,
}));

vi.mock("@/components/circles-ui", () => ({
  C: { paper: "#fff", border: "#ddd", secondary: "#666", muted: "#999" },
  Heading: "Heading",
  IconButton: "IconButton",
  Logo: "Logo",
  T: "T",
  // Mirror the real control closely enough to assert the label and the press wiring.
  Button: ({
    title,
    accessibilityLabel,
    onPress,
  }: {
    title: string;
    accessibilityLabel?: string;
    onPress: () => void;
  }) =>
    createElement(
      "Pressable",
      { accessibilityLabel: accessibilityLabel ?? title, onPress },
      createElement("Text", null, title),
    ),
}));

// The email form is a separate surface with its own suite; here it stands in for "the rest".
vi.mock("@/components/email-auth-form", () => ({
  EmailAuthForm: "EmailAuthForm",
}));

const props = {
  completeNativeLogin: vi.fn(),
  connectExistingCirclesAccount: vi.fn(),
  insets: { top: 0, bottom: 0, left: 0, right: 0 },
  loginVisible: true,
  setLogin: vi.fn(),
};

describe("sign-in modal on a default configuration", () => {
  it("offers a working account-provider sign-in, not only the email form", async () => {
    // Email sign-in ships disabled, so an email-only dialog advertises no way in.
    const renderer = await renderTree(createElement(CirclesLoginModal, props));
    expect(allText(renderer)).toContain("Continue with Circles account");
    const button = byProp(
      renderer,
      "accessibilityLabel",
      "Continue with Circles account",
    )[0];
    expect(button).toBeTruthy();

    await press(button);
    await vi.waitFor(() => expect(oauth.startOAuthLogin).toHaveBeenCalled());
    expect(oauth.startOAuthLogin).toHaveBeenCalledTimes(1);
    // The dialog closes before redirecting so a returned-from-auth view is clean.
    expect(props.setLogin).toHaveBeenCalledWith(false);
  });

  it("leads with the heading, then the primary method, then email as an alternative", async () => {
    const renderer = await renderTree(createElement(CirclesLoginModal, props));
    const order = renderer.root
      .findAll(
        (node) =>
          String(node.type) === "Heading" ||
          String(node.type) === "EmailAuthForm" ||
          (String(node.type) === "Pressable" &&
            node.props.accessibilityLabel === "Continue with Circles account"),
      )
      .map((node) => String(node.type));
    expect(order).toEqual(["Heading", "Pressable", "EmailAuthForm"]);
    const heading = renderer.root.findByType("Heading" as never);
    expect(heading.props.level).toBe(1);
    expect(allText(renderer)).toContain("Sign in to Circles");
    // An unavailable email method is left out instead of shown as a red error.
    const form = renderer.root.findByType("EmailAuthForm" as never);
    expect(form.props.hideWhenUnavailable).toBe(true);
    expect(form.props.separator).toBeTruthy();
  });
});

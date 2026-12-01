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

const oauth = vi.hoisted(() => ({ startOAuthLogin: vi.fn() }));
vi.mock("@/constants/oauth", () => ({
  startOAuthLogin: oauth.startOAuthLogin,
}));

vi.mock("@/components/circles-ui", () => ({
  C: { paper: "#fff", border: "#ddd", secondary: "#666", muted: "#999" },
  IconButton: "IconButton",
  Logo: "Logo",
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
    expect(oauth.startOAuthLogin).toHaveBeenCalledTimes(1);
    // The dialog closes before redirecting so a returned-from-auth view is clean.
    expect(props.setLogin).toHaveBeenCalledWith(false);
  });
});

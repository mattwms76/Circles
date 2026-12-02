import {
  resolveEmailAuthAvailability,
  type EmailAuthDialogMode,
} from "@/lib/email-auth-ui";

import { EmailFormMode } from "./email-auth-form-mode";

export function dialogTitle(
  mode: EmailAuthDialogMode,
  formMode: EmailFormMode,
): string {
  if (formMode === "forgotPassword") return "Reset your password";
  if (mode === "connect") {
    return formMode === "signUp"
      ? "Create email credentials"
      : "Add email sign-in";
  }
  return formMode === "signUp" ? "Create your account" : "Sign in with email";
}

export function submitTitle(
  mode: EmailAuthDialogMode,
  formMode: EmailFormMode,
): string {
  if (formMode === "forgotPassword") return "Send reset link";
  if (mode === "connect") {
    return formMode === "signUp"
      ? "Create email credentials"
      : "Verify and add email";
  }
  return formMode === "signUp" ? "Create account" : "Sign in";
}

export function availabilityCopy(
  availability: ReturnType<typeof resolveEmailAuthAvailability>,
): { title: string; detail: string; retry: boolean } | null {
  switch (availability) {
    case "retry":
      return {
        title: "We couldn’t load email sign-in",
        detail:
          "We couldn't check email sign-in right now. Check your connection and try again.",
        retry: true,
      };
    case "notReady":
      return {
        title: "Email sign-in isn't ready yet",
        detail: "Email sign-in isn’t switched on yet. Please try again later.",
        retry: true,
      };
    case "disabled":
      return {
        title: "Email sign-in isn’t available",
        detail:
          "You can’t sign in with email here yet. Please try again later.",
        retry: false,
      };
    default:
      return null;
  }
}

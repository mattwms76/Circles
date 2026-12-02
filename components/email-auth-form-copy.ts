import {
  resolveEmailAuthAvailability,
  type EmailAuthDialogMode,
} from "@/lib/email-auth-ui";

import { EmailFormMode } from "./email-auth-form-mode";
import { t } from "../lib/i18n";

export function dialogTitle(
  mode: EmailAuthDialogMode,
  formMode: EmailFormMode,
): string {
  if (formMode === "forgotPassword") return t("auth.resetYourPassword");
  if (mode === "connect") {
    return formMode === "signUp"
      ? t("auth.createEmailCredentials")
      : t("auth.addEmailSignIn");
  }
  return formMode === "signUp"
    ? t("auth.createYourAccount")
    : t("auth.signInWithEmail");
}

export function submitTitle(
  mode: EmailAuthDialogMode,
  formMode: EmailFormMode,
): string {
  if (formMode === "forgotPassword") return t("auth.sendResetLink");
  if (mode === "connect") {
    return formMode === "signUp"
      ? t("auth.createEmailCredentials")
      : t("auth.verifyAndAddEmail");
  }
  return formMode === "signUp" ? t("auth.createAccount") : t("common.signIn");
}

export function availabilityCopy(
  availability: ReturnType<typeof resolveEmailAuthAvailability>,
): { title: string; detail: string; retry: boolean } | null {
  switch (availability) {
    case "retry":
      return {
        title: t("auth.weCouldntLoadEmailSignIn"),
        detail: t("auth.weCouldntCheckEmailSignIn"),
        retry: true,
      };
    case "notReady":
      return {
        title: t("auth.emailSignInIsntReadyYet"),
        detail: t("auth.emailSignInIsntSwitchedOn"),
        retry: true,
      };
    case "disabled":
      return {
        title: t("auth.emailSignInIsntAvailable"),
        detail: t("auth.youCantSignInWithEmail"),
        retry: false,
      };
    default:
      return null;
  }
}

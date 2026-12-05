import { useState } from "react";
import { Platform, View } from "react-native";
import { AppShell } from "@/components/app-shell";
import { Button, C, Input, Loading, T } from "@/components/circles-ui";
import { StatusMessage } from "@/components/status-message";
import {
  EmailDeliveryForm,
  EmailRecoveryFrame,
} from "@/components/email-recovery-form";
import { useCircles } from "@/hooks/circles-context";
import {
  useEmailLinkFragment,
  useEmailRecoveryRequest,
} from "@/hooks/use-email-auth-recovery";
import {
  completePasswordReset,
  EmailAuthClientError,
} from "@/lib/email-auth-client";
import {
  newPasswordInputError,
  resetLinkState,
} from "@/lib/email-auth-recovery";
import {
  EMAIL_AUTH_MAX_PASSWORD_LENGTH,
  type PasswordUpdateResult,
} from "@/shared/email-auth-contract";
import { t, localizeFixedMessage } from "../../lib/i18n";
import { useLocale } from "../../lib/i18n/use-locale";

export default function PasswordResetScreen() {
  // Re-render this screen in place when the language changes.
  useLocale();
  const {
    showLogin,
    user,
    signOutAfterPasswordUpdate,
    passwordResetResult,
    clearPasswordResetResult,
  } = useCircles();
  const { fragment, clearToken } = useEmailLinkFragment();
  const request = useEmailRecoveryRequest();
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [validationShown, setValidationShown] = useState(false);
  const [success, setSuccess] = useState<PasswordUpdateResult | null>(null);
  const result =
    success ??
    (!fragment.accessToken && !fragment.hasProviderError
      ? passwordResetResult
      : null);
  const state = resetLinkState(fragment, !!result);
  const validation = validationShown
    ? newPasswordInputError(password, confirmation)
    : null;
  const clearPasswords = () => {
    setPassword("");
    setConfirmation("");
    setValidationShown(false);
  };
  const submit = () => {
    if (request.pending || !fragment.accessToken) return;
    setValidationShown(true);
    const invalid = newPasswordInputError(password, confirmation);
    if (invalid) {
      request.setError(null);
      return;
    }
    const accessToken = fragment.accessToken;
    void request.execute(
      (options) => completePasswordReset({ accessToken, password }, options),
      async (updated) => {
        clearPasswords();
        clearToken();
        setSuccess(updated);
        if (user) await signOutAfterPasswordUpdate(updated, "reset");
      },
      (error) => {
        clearPasswords();
        if (
          error instanceof EmailAuthClientError &&
          error.code === "RESET_LINK_INVALID"
        )
          clearToken();
      },
    );
  };
  const signIn = () => {
    clearPasswordResetResult();
    showLogin();
  };
  return (
    <AppShell scroll={false} sidebar={false}>
      <EmailRecoveryFrame title={t("account.resetPassword")}>
        {Platform.OS !== "web" ? (
          <>
            <T style={{ color: C.secondary }}>
              {t("account.passwordResetLinksOpenInA")}
            </T>
            <Button title={t("account.backToSignIn")} onPress={showLogin} />
          </>
        ) : !fragment.captured && !result ? (
          <Loading />
        ) : state === "success" ? (
          <>
            <StatusMessage
              message={t("auth.passwordUpdatedSignInWithYour")}
              tone="success"
            />
            {result?.sessionsRevoked === false && (
              <StatusMessage
                message={t("auth.weCouldntEndAllExistingSessions")}
                tone="info"
              />
            )}
            <Button
              title={t("common.signIn")}
              accessibilityLabel={t("account.signInWithYourNewPassword")}
              onPress={signIn}
            />
          </>
        ) : state === "invalid" ? (
          <>
            <StatusMessage
              message={t("account.thisResetLinkIsInvalidOr")}
              tone="error"
            />
            <T style={{ color: C.secondary }}>
              {t("account.enterYourEmailAddressToRequest2")}
            </T>
            <EmailDeliveryForm kind="reset" />
            <Button
              title={t("account.backToSignIn")}
              secondary
              onPress={showLogin}
            />
          </>
        ) : (
          <View style={{ gap: 14 }}>
            <T style={{ color: C.secondary }}>
              {t("account.chooseANewPasswordYoullSign")}
            </T>
            <Input
              accessibilityLabel={t("account.newPassword")}
              label={t("account.newPassword2")}
              autoComplete="new-password"
              textContentType="newPassword"
              secureTextEntry
              editable={!request.pending}
              maxLength={EMAIL_AUTH_MAX_PASSWORD_LENGTH + 1}
              value={password}
              onChangeText={(value) => {
                setPassword(value);
                request.setError(null);
              }}
              returnKeyType="next"
            />
            <Input
              accessibilityLabel={t("account.confirmNewPassword")}
              label={t("account.confirmNewPassword2")}
              autoComplete="new-password"
              textContentType="newPassword"
              secureTextEntry
              editable={!request.pending}
              maxLength={EMAIL_AUTH_MAX_PASSWORD_LENGTH + 1}
              value={confirmation}
              onChangeText={(value) => {
                setConfirmation(value);
                setValidationShown(true);
                request.setError(null);
              }}
              onSubmitEditing={submit}
              returnKeyType="done"
            />
            {(validation || request.error) && (
              <StatusMessage
                message={localizeFixedMessage(validation ?? request.error, [
                  "auth",
                  "account",
                ])}
                tone="error"
              />
            )}
            <Button
              title={t("account.updatePassword")}
              accessibilityLabel={t("account.updatePassword")}
              disabled={request.pending}
              loading={request.pending}
              onPress={submit}
            />
            <Button
              title={
                request.pending ? t("common.cancel") : t("account.backToSignIn")
              }
              secondary
              onPress={() => {
                request.cancel();
                clearPasswords();
                if (!request.pending) showLogin();
              }}
            />
          </View>
        )}
      </EmailRecoveryFrame>
    </AppShell>
  );
}

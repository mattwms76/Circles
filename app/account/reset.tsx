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
  PASSWORD_RESET_SUCCESS_MESSAGE,
  resetLinkState,
  SESSIONS_NOT_REVOKED_WARNING,
} from "@/lib/email-auth-recovery";
import {
  EMAIL_AUTH_MAX_PASSWORD_LENGTH,
  type PasswordUpdateResult,
} from "@/shared/email-auth-contract";

export default function PasswordResetScreen() {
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
      <EmailRecoveryFrame title="Reset password">
        {Platform.OS !== "web" ? (
          <>
            <T style={{ color: C.secondary }}>
              Password reset links open in a web browser. Open the link from
              your email in your browser to choose a new password, then return
              here to sign in.
            </T>
            <Button title="Back to sign in" onPress={showLogin} />
          </>
        ) : !fragment.captured && !result ? (
          <Loading />
        ) : state === "success" ? (
          <>
            <StatusMessage
              message={PASSWORD_RESET_SUCCESS_MESSAGE}
              tone="success"
            />
            {result?.sessionsRevoked === false && (
              <StatusMessage
                message={SESSIONS_NOT_REVOKED_WARNING}
                tone="info"
              />
            )}
            <Button
              title="Sign in"
              accessibilityLabel="Sign in with your new password"
              onPress={signIn}
            />
          </>
        ) : state === "invalid" ? (
          <>
            <StatusMessage
              message="This reset link is invalid or has expired"
              tone="error"
            />
            <T style={{ color: C.secondary }}>
              Enter your email address to request a new link.
            </T>
            <EmailDeliveryForm kind="reset" />
            <Button title="Back to sign in" secondary onPress={showLogin} />
          </>
        ) : (
          <View style={{ gap: 14 }}>
            <T style={{ color: C.secondary }}>
              Choose a new password. You’ll sign in again after updating it.
            </T>
            <Input
              accessibilityLabel="New password"
              label="NEW PASSWORD"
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
              accessibilityLabel="Confirm new password"
              label="CONFIRM NEW PASSWORD"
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
                message={validation ?? request.error}
                tone="error"
              />
            )}
            <Button
              title="Update password"
              accessibilityLabel="Update password"
              disabled={request.pending}
              loading={request.pending}
              onPress={submit}
            />
            <Button
              title={request.pending ? "Cancel" : "Back to sign in"}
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

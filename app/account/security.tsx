import { GoogleSecurityControls } from "../../components/google-security-controls";
import { AccountDataControls } from "../../components/account-data-controls";
import { useState } from "react";
import { View } from "react-native";
import { useRouter } from "expo-router";
import { AppShell } from "@/components/app-shell";
import {
  Button,
  C,
  Empty,
  Heading,
  Input,
  Loading,
  T,
} from "@/components/circles-ui";
import { StatusMessage } from "@/components/status-message";
import { EmailRecoveryFrame } from "@/components/email-recovery-form";
import { useCircles } from "@/hooks/circles-context";
import { useEmailRecoveryRequest } from "@/hooks/use-email-auth-recovery";
import { changePassword } from "@/lib/email-auth-client";
import {
  deriveAccountSecurityState,
  emailDeliveryInputError,
  newPasswordInputError,
} from "@/lib/email-auth-recovery";

import {
  EMAIL_AUTH_MAX_PASSWORD_LENGTH,
  EMAIL_AUTH_SESSION_LIFETIME_HOURS,
} from "@/shared/email-auth-contract";
import { useAccountSecurityContentData } from "../../hooks/server/use-account-security-content-data";
import { t, localizeFixedMessage } from "../../lib/i18n";
import { useLocale } from "../../lib/i18n/use-locale";

export default function AccountSecurityScreen() {
  // Re-render this screen in place when the language changes.
  useLocale();
  const { user, authState, requireAuth, refresh } = useCircles();
  if (authState === "checking")
    return (
      <AppShell sidebar={false}>
        <Loading />
      </AppShell>
    );
  if (authState === "error")
    return (
      <AppShell sidebar={false}>
        <Empty
          title={t("common.weCouldntConfirmYourSignIn")}
          text={t("account.yourPrivateAccountDataWasntShown")}
          action={t("common.tryAgain")}
          onAction={refresh}
        />
      </AppShell>
    );
  if (authState !== "authenticated" || !user)
    return (
      <AppShell sidebar={false}>
        <Empty
          title={t("account.signInRequired")}
          text={t("account.signInToManageYourAccount")}
          action={t("common.signIn")}
          onAction={() => requireAuth()}
        />
      </AppShell>
    );
  return (
    <AccountSecurityContent key={`security:${user.id}`} accountId={user.id} />
  );
}

function AccountSecurityContent({ accountId }: { accountId: number }) {
  const router = useRouter();
  const { user, authState, requireAuth, logoutEverywhere } = useCircles();
  const authenticated = authState === "authenticated" && user?.id === accountId;
  const { status } = useAccountSecurityContentData({
    authenticated,
    accountId,
  });
  const security = deriveAccountSecurityState(status.data, authenticated);
  const [confirmLogout, setConfirmLogout] = useState(false);
  const logoutRequest = useEmailRecoveryRequest();
  return (
    <AppShell sidebar={false} scroll={false}>
      <EmailRecoveryFrame title={t("account.accountSecurity")}>
        {!authenticated ? (
          <Loading />
        ) : (
          <>
            {/* Only the sign-in details depend on this query. Account-wide
                logout below needs only the session, so it stays available. */}
            {status.isLoading ? (
              <Loading />
            ) : status.isError ? (
              <Empty
                title={t("account.weCouldntLoadAccountSecurity")}
                text={t("account.checkYourConnectionAndTryAgain")}
                action={t("common.tryAgain")}
                onAction={() => void status.refetch()}
              />
            ) : !security ? (
              <Empty
                title={t("account.accountSecurityIsUnavailable")}
                text={t("account.refreshToLoadSecurityForThe")}
                action={t("common.tryAgain")}
                onAction={() => void status.refetch()}
              />
            ) : (
              <>
                <View style={{ gap: 12 }}>
                  <Heading style={{ fontSize: 19, fontWeight: "700" }}>
                    {t("account.signInMethod")}
                  </Heading>
                  <T style={{ color: C.secondary }}>
                    {security.linked
                      ? t("account.emailSignInIsLinkedTo")
                      : t("account.emailSignInIsNotLinked")}
                  </T>
                  <T style={{ color: C.secondary }}>
                    {security.accountEmail ||
                      t("account.noAccountEmailIsStored")}
                  </T>
                  {security.showConnect && (
                    <Button
                      title={t("account.connectEmailSignIn")}
                      secondary
                      onPress={() =>
                        requireAuth(() => router.push("/account/email"))
                      }
                    />
                  )}
                  {!status.data?.emailAuthAvailable && (
                    <T style={{ color: C.secondary }}>
                      {t("account.emailAuthenticationIsUnavailableRightNow")}
                    </T>
                  )}
                </View>
                {security.showChangePassword && (
                  <PasswordChangeForm
                    key={`password:${accountId}:${security.accountEmail}`}
                    accountEmail={security.accountEmail}
                    disabled={confirmLogout}
                    request={logoutRequest}
                  />
                )}
              </>
            )}
            <GoogleSecurityControls actorId={accountId} />
            <AccountDataControls />
            <View
              style={{
                borderTopWidth: 1,
                borderColor: C.border,
                paddingTop: 18,
                gap: 12,
              }}
            >
              <Heading style={{ fontSize: 19, fontWeight: "700" }}>
                {t("account.signOutOfAllDevices")}
              </Heading>
              <T style={{ color: C.secondary }}>
                {t("account.endEveryCirclesSessionForThis")}
              </T>
              {confirmLogout ? (
                <>
                  <StatusMessage
                    tone="info"
                    message={t("account.signOutOnEveryDeviceYoull")}
                  />
                  <Button
                    title={t("account.confirmSignOutOfAllDevices")}
                    disabled={logoutRequest.pending}
                    loading={logoutRequest.pending}
                    onPress={() =>
                      requireAuth(() => {
                        void logoutRequest.execute(
                          async () => logoutEverywhere(),
                          () => undefined,
                        );
                      })
                    }
                  />
                  <Button
                    title={t("common.cancel")}
                    secondary
                    disabled={logoutRequest.pending}
                    onPress={() => setConfirmLogout(false)}
                  />
                </>
              ) : (
                <Button
                  title={t("account.signOutOfAllDevices")}
                  secondary
                  disabled={logoutRequest.pending}
                  onPress={() => setConfirmLogout(true)}
                />
              )}
              {confirmLogout && logoutRequest.error && (
                <StatusMessage
                  tone="error"
                  message={t("account.weCouldntSignOutOfAll")}
                />
              )}
            </View>
            <T style={{ color: C.secondary, fontSize: 13 }}>
              {t("account.forYourSecurityYoullBeAsked", {
                EMAIL_AUTH_SESSION_LIFETIME_HOURS,
              })}
            </T>
          </>
        )}
        <Button
          title={t("account.backToProfile")}
          secondary
          onPress={() => router.push("/profile")}
        />
      </EmailRecoveryFrame>
    </AppShell>
  );
}

function PasswordChangeForm({
  accountEmail,
  disabled,
  request,
}: {
  accountEmail: string;
  disabled: boolean;
  request: ReturnType<typeof useEmailRecoveryRequest>;
}) {
  const { requireAuth, signOutAfterPasswordUpdate } = useCircles();
  const [email, setEmail] = useState(accountEmail);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [validationShown, setValidationShown] = useState(false);
  const validation = validationShown
    ? (emailDeliveryInputError(email) ??
      (!currentPassword
        ? t("account.enterYourCurrentPassword")
        : currentPassword.length > EMAIL_AUTH_MAX_PASSWORD_LENGTH
          ? t("account.yourCurrentPasswordIsTooLong")
          : newPasswordInputError(newPassword, confirmation)))
    : null;
  const clearPasswords = () => {
    setCurrentPassword("");
    setNewPassword("");
    setConfirmation("");
    setValidationShown(false);
  };
  const submit = () => {
    if (request.pending || disabled) return;
    setValidationShown(true);
    if (
      emailDeliveryInputError(email) ||
      !currentPassword ||
      currentPassword.length > EMAIL_AUTH_MAX_PASSWORD_LENGTH ||
      newPasswordInputError(newPassword, confirmation)
    ) {
      request.setError(null);
      return;
    }
    requireAuth(() => {
      void request.execute(
        (options) =>
          changePassword(
            { email: email.trim(), currentPassword, newPassword },
            options,
          ),
        async (result) => {
          clearPasswords();
          await signOutAfterPasswordUpdate(result, "change");
        },
        () => clearPasswords(),
      );
    });
  };
  const busy = request.pending || disabled;
  return (
    <View
      style={{
        borderTopWidth: 1,
        borderColor: C.border,
        paddingTop: 18,
        gap: 14,
      }}
    >
      <Heading style={{ fontSize: 19, fontWeight: "700" }}>
        {t("account.changePassword")}
      </Heading>
      <Input
        accessibilityLabel={t("account.emailSignInAddress")}
        label={t("common.emailAddress")}
        autoCapitalize="none"
        autoComplete="email"
        autoCorrect={false}
        keyboardType="email-address"
        textContentType="emailAddress"
        editable={!busy}
        value={email}
        onChangeText={(value) => {
          setEmail(value);
          request.setError(null);
        }}
        returnKeyType="next"
      />
      <Input
        accessibilityLabel={t("account.currentPassword")}
        label={t("account.currentPassword2")}
        autoComplete="current-password"
        textContentType="password"
        secureTextEntry
        editable={!busy}
        value={currentPassword}
        onChangeText={(value) => {
          setCurrentPassword(value);
          request.setError(null);
        }}
        returnKeyType="next"
      />
      <Input
        accessibilityLabel={t("account.newPassword")}
        label={t("account.newPassword2")}
        autoComplete="new-password"
        textContentType="newPassword"
        secureTextEntry
        editable={!busy}
        value={newPassword}
        onChangeText={(value) => {
          setNewPassword(value);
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
        editable={!busy}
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
        title={t("account.changePassword")}
        disabled={busy}
        loading={request.pending}
        onPress={submit}
      />
      {request.pending && (
        <Button
          title={t("common.cancel")}
          secondary
          onPress={() => {
            request.cancel();
            clearPasswords();
          }}
        />
      )}
    </View>
  );
}

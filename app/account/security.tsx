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
  accountSecurityQueryHash,
  deriveAccountSecurityState,
  emailDeliveryInputError,
  newPasswordInputError,
} from "@/lib/email-auth-recovery";
import { trpc } from "@/lib/trpc";
import {
  EMAIL_AUTH_MAX_PASSWORD_LENGTH,
  EMAIL_AUTH_SESSION_LIFETIME_HOURS,
} from "@/shared/email-auth-contract";

export default function AccountSecurityScreen() {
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
          title="We couldn’t confirm your sign-in."
          text="Your private account data wasn’t shown. Check your connection and try again."
          action="Try again"
          onAction={refresh}
        />
      </AppShell>
    );
  if (authState !== "authenticated" || !user)
    return (
      <AppShell sidebar={false}>
        <Empty
          title="Sign in required"
          text="Sign in to manage your account security."
          action="Sign in"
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
  const status = trpc.auth.security.useQuery(undefined, {
    enabled: authenticated,
    queryKeyHashFn: (key) => accountSecurityQueryHash(accountId, key),
    staleTime: 0,
    refetchOnMount: "always",
    retry: false,
  });
  const security = deriveAccountSecurityState(status.data, authenticated);
  const [confirmLogout, setConfirmLogout] = useState(false);
  const logoutRequest = useEmailRecoveryRequest();
  return (
    <AppShell sidebar={false} scroll={false}>
      <EmailRecoveryFrame title="Account & security">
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
                title="We couldn’t load account security."
                text="Check your connection and try again. You can still sign out of all devices below."
                action="Try again"
                onAction={() => void status.refetch()}
              />
            ) : !security ? (
              <Empty
                title="Account security is unavailable."
                text="Refresh to load security for the account you’re signed into."
                action="Try again"
                onAction={() => void status.refetch()}
              />
            ) : (
              <>
                <View style={{ gap: 12 }}>
                  <Heading style={{ fontSize: 19, fontWeight: "700" }}>
                    Sign-in method
                  </Heading>
                  <T style={{ color: C.secondary }}>
                    {security.linked
                      ? "Email sign-in is linked to your Circles account."
                      : "Email sign-in is not linked to your Circles account."}
                  </T>
                  <T style={{ color: C.secondary }}>
                    {security.accountEmail || "No account email is stored."}
                  </T>
                  {security.showConnect && (
                    <Button
                      title="Connect email sign-in"
                      secondary
                      onPress={() =>
                        requireAuth(() => router.push("/account/email"))
                      }
                    />
                  )}
                  {!status.data?.emailAuthAvailable && (
                    <T style={{ color: C.secondary }}>
                      Email authentication is unavailable right now. Please try
                      again later.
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
            <View
              style={{
                borderTopWidth: 1,
                borderColor: C.border,
                paddingTop: 18,
                gap: 12,
              }}
            >
              <Heading style={{ fontSize: 19, fontWeight: "700" }}>
                Sign out of all devices
              </Heading>
              <T style={{ color: C.secondary }}>
                End every Circles session for this account, including this
                device.
              </T>
              {confirmLogout ? (
                <>
                  <StatusMessage
                    tone="info"
                    message="Sign out on every device? You’ll need to sign in again to continue."
                  />
                  <Button
                    title="Confirm sign out of all devices"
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
                    title="Cancel"
                    secondary
                    disabled={logoutRequest.pending}
                    onPress={() => setConfirmLogout(false)}
                  />
                </>
              ) : (
                <Button
                  title="Sign out of all devices"
                  secondary
                  disabled={logoutRequest.pending}
                  onPress={() => setConfirmLogout(true)}
                />
              )}
              {confirmLogout && logoutRequest.error && (
                <StatusMessage
                  tone="error"
                  message="We couldn’t sign out of all devices. Please try again. If secure sign-out recovery is shown, finish that recovery before continuing."
                />
              )}
            </View>
            <T
              style={{ color: C.secondary, fontSize: 13 }}
            >{`For your security, you'll be asked to sign in again after ${EMAIL_AUTH_SESSION_LIFETIME_HOURS} hours.`}</T>
          </>
        )}
        <Button
          title="Back to profile"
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
        ? "Enter your current password."
        : currentPassword.length > EMAIL_AUTH_MAX_PASSWORD_LENGTH
          ? "Your current password is too long."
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
        Change password
      </Heading>
      <Input
        accessibilityLabel="Email sign-in address"
        label="EMAIL ADDRESS"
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
        accessibilityLabel="Current password"
        label="CURRENT PASSWORD"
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
        accessibilityLabel="New password"
        label="NEW PASSWORD"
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
        accessibilityLabel="Confirm new password"
        label="CONFIRM NEW PASSWORD"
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
        <StatusMessage message={validation ?? request.error} tone="error" />
      )}
      <Button
        title="Change password"
        disabled={busy}
        loading={request.pending}
        onPress={submit}
      />
      {request.pending && (
        <Button
          title="Cancel"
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

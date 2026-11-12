import { View } from "react-native";
import { AppShell } from "@/components/app-shell";
import {
  Button,
  C,
  Empty,
  Heading,
  Icon,
  Loading,
  T,
} from "@/components/circles-ui";
import { SPACE } from "../../lib/ui-scales";
import { useCircles } from "@/hooks/circles-context";
import { resolveD28008AuthPresentation } from "../../lib/d28-008-auth-presentation";
import { useEmailLinkFragment } from "@/hooks/use-email-auth-recovery";
import {
  EmailDeliveryForm,
  EmailRecoveryFrame,
} from "@/components/email-recovery-form";
import { StatusMessage } from "@/components/status-message";
/** Email confirmation never treats a provider fragment as a Circles session. */
export default function EmailConfirmationScreen() {
  const { authState, refresh, showLogin, user } = useCircles();
  const authPresentation = resolveD28008AuthPresentation(authState, !!user);
  const signedIn = authPresentation === "authenticated" && !!user;
  const { fragment } = useEmailLinkFragment(false);
  return (
    <AppShell title="Email confirmation" scroll={false} sidebar={false}>
      <EmailRecoveryFrame title="Email confirmation">
        {fragment.hasProviderError ? (
          <>
            <StatusMessage
              message="This confirmation link is invalid or has expired"
              tone="error"
            />
            <T variant="body" style={{ color: C.secondary }}>
              Enter your email address to request a new confirmation link.
            </T>
            <EmailDeliveryForm kind="confirmation" />
            {!signedIn && (
              <Button
                title="Sign in to Circles"
                secondary
                onPress={showLogin}
              />
            )}
          </>
        ) : authPresentation === "checking" ? (
          <View
            style={{
              alignItems: "center",
              gap: SPACE[20],
              paddingVertical: SPACE[32],
            }}
          >
            <Loading />
            <T
              variant="body"
              style={{ color: C.secondary, textAlign: "center" }}
            >
              Checking your sign-in…
            </T>
          </View>
        ) : authPresentation === "error" ? (
          <Empty
            icon="mail-open-outline"
            title="We couldn’t confirm your sign-in."
            text="Check your connection and try again."
            action="Try again"
            onAction={() => void refresh()}
          />
        ) : (
          <View
            style={{
              alignItems: "center",
              gap: SPACE[20],
              paddingVertical: SPACE[24],
            }}
          >
            <Icon name="mail-open-outline" size={40} color={C.action} />
            <Heading variant="sectionTitle" style={{ textAlign: "center" }}>
              {signedIn ? "You’re already signed in." : "Finish signing in."}
            </Heading>
            <T
              variant="body"
              style={{ color: C.secondary, maxWidth: 380, textAlign: "center" }}
            >
              {signedIn
                ? "You can return to your people and circles."
                : "Your email link has opened. Sign in with your email and password to continue. If the link has expired, return to account creation to request a fresh confirmation."}
            </T>
            {!signedIn && (
              <Button title="Sign in to Circles" onPress={showLogin} />
            )}
          </View>
        )}
      </EmailRecoveryFrame>
    </AppShell>
  );
}

import { View } from "react-native";
import { useRouter } from "expo-router";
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
import { resolveD28008AuthPresentation } from "../../lib/auth-presentation";
import { useEmailLinkFragment } from "@/hooks/use-email-auth-recovery";
import {
  EmailDeliveryForm,
  EmailRecoveryFrame,
} from "@/components/email-recovery-form";
import { StatusMessage } from "@/components/status-message";
import { t } from "../../lib/i18n";
import { useLocale } from "../../lib/i18n/use-locale";
/** Email confirmation never treats a provider fragment as a Circles session. */
export default function EmailConfirmationScreen() {
  // Re-render this screen in place when the language changes.
  useLocale();
  const router = useRouter();
  const { authState, refresh, showLogin, user } = useCircles();
  const authPresentation = resolveD28008AuthPresentation(authState, !!user);
  const signedIn = authPresentation === "authenticated" && !!user;
  const { fragment } = useEmailLinkFragment(false);
  return (
    <AppShell
      title={t("account.emailConfirmation")}
      scroll={false}
      sidebar={false}
    >
      <EmailRecoveryFrame title={t("account.emailConfirmation")}>
        {fragment.hasProviderError ? (
          <>
            <StatusMessage
              message={t("account.thisConfirmationLinkIsInvalidOr")}
              tone="error"
            />
            <T variant="body" style={{ color: C.secondary }}>
              {t("account.enterYourEmailAddressToRequest")}
            </T>
            <EmailDeliveryForm kind="confirmation" />
            {!signedIn && (
              <Button
                title={t("account.signInToCircles")}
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
              {t("account.checkingYourSignIn")}
            </T>
          </View>
        ) : authPresentation === "error" ? (
          <Empty
            icon="mail-open-outline"
            title={t("common.weCouldntConfirmYourSignIn")}
            text={t("common.checkYourConnectionAndTryAgain")}
            action={t("common.tryAgain")}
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
              {signedIn
                ? t("account.youreAlreadySignedIn")
                : t("account.finishSigningIn")}
            </Heading>
            <T
              variant="body"
              style={{ color: C.secondary, maxWidth: 380, textAlign: "center" }}
            >
              {signedIn
                ? t("account.youCanReturnToYourPeople")
                : t("account.yourEmailLinkHasOpenedSign")}
            </T>
            {!signedIn && (
              <Button
                title={t("account.signInToCircles")}
                onPress={showLogin}
              />
            )}
            {signedIn && (
              <Button
                title={t("account.backToProfile")}
                secondary
                onPress={() => router.push("/profile")}
              />
            )}
          </View>
        )}
      </EmailRecoveryFrame>
    </AppShell>
  );
}

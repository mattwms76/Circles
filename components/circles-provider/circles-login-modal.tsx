import { useCircles } from "../../hooks/circles-context-core";
import { useScopedUiOperation } from "../../hooks/use-scoped-ui-operation";
import { readInviteOAuthContinuation } from "../../lib/invite-intent";
import { featureText as pf } from "../../lib/profile-feature-copy";
import { useState } from "react";
import { StatusMessage } from "../status-message";
import { GoogleAuthControl } from "../google-auth-control";
import { cancelAndDrainGoogleAuth } from "../../lib/google-auth-client";
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  View,
} from "react-native";
import {
  Button,
  C,
  Heading,
  IconButton,
  Logo,
  T,
} from "@/components/circles-ui";
import { SPACE, TYPE } from "../../lib/ui-scales";
import { EmailAuthForm } from "@/components/email-auth-form";
import type { CirclesProviderModel } from "../../hooks/circles-provider/use-circles-provider";
import { t } from "../../lib/i18n";

export function CirclesLoginModal({
  completeNativeLogin,
  connectExistingCirclesAccount,
  insets,
  loginVisible,
  setLogin,
}: Pick<
  CirclesProviderModel,
  | "completeNativeLogin"
  | "connectExistingCirclesAccount"
  | "insets"
  | "loginVisible"
  | "setLogin"
>) {
  const { user } = useCircles();
  const authBoundary = useScopedUiOperation(user?.id ?? null, "login-modal");
  const [googlePending, setGooglePending] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);
  function closeGoogleAndModal() {
    void cancelAndDrainGoogleAuth().then(
      () => {
        setCancelError(null);
        setGooglePending(false);
        setLogin(false);
      },
      () =>
        setCancelError(
          pf(
            "Google work could not be cleared. Retry closing before changing sign-in methods.",
          ),
        ),
    );
  }
  return (
    <Modal
      accessibilityLabel={t("common.signIn")}
      transparent
      visible={loginVisible}
      animationType="fade"
      onRequestClose={closeGoogleAndModal}
    >
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : "height"}
        style={{ flex: 1 }}
      >
        <View
          style={{
            backgroundColor: "#19201B88",
            flex: 1,
          }}
        >
          <ScrollView
            automaticallyAdjustKeyboardInsets
            contentContainerStyle={{
              alignItems: "center",
              flexGrow: 1,
              justifyContent: "center",
              paddingHorizontal: 16,
              paddingTop: Math.max(16, insets.top + 12),
              paddingBottom: Math.max(16, insets.bottom + 12),
            }}
            keyboardDismissMode="interactive"
            keyboardShouldPersistTaps="handled"
            showsHorizontalScrollIndicator={false}
            showsVerticalScrollIndicator={false}
            style={{ flex: 1, width: "100%" }}
          >
            <View
              style={{
                alignSelf: "center",
                backgroundColor: C.paper,
                borderColor: C.border,
                borderRadius: 24,
                borderWidth: 1,
                gap: 16,
                maxWidth: 440,
                padding: 20,
                width: "100%",
              }}
            >
              <View
                style={{
                  alignItems: "center",
                  flexDirection: "row",
                  justifyContent: "space-between",
                }}
              >
                <Logo size={34} />
                <IconButton
                  icon="close"
                  onPress={closeGoogleAndModal}
                  label={t("auth.closeSignIn")}
                />
              </View>
              {/*
                Heading first, then the primary method, then alternatives. Email sign-in is
                opt-in via CIRCLES_EMAIL_AUTH_ENABLED and ships disabled, so the account
                provider is the primary method and is always offered. The email form is an
                alternative: when it is unavailable it is left out, not shown as an error.
              */}
              <View style={{ gap: SPACE[6] }}>
                <Heading level={1} style={TYPE.title}>
                  {t("auth.signInToCircles")}
                </Heading>
                <T variant="body" style={{ color: C.muted }}>
                  {t("auth.newHereContinueWithACircles")}
                </T>
              </View>
              <Button
                title={t("auth.continueWithCirclesAccount")}
                accessibilityLabel={t("auth.continueWithCirclesAccount")}
                disabled={googlePending}
                onPress={() => {
                  const operation = authBoundary.capture();
                  if (!operation) return;
                  void (async () => {
                    await cancelAndDrainGoogleAuth();
                    if (!authBoundary.isCurrent(operation)) return;
                    const continuation =
                      operation.actorId === null
                        ? await readInviteOAuthContinuation(() =>
                            authBoundary.isCurrent(operation),
                          )
                        : null;
                    if (!authBoundary.isCurrent(operation)) return;
                    const { startOAuthLogin } =
                      await import("@/constants/oauth");
                    if (!authBoundary.isCurrent(operation)) return;
                    setLogin(false);
                    await startOAuthLogin(
                      continuation ? { continuation } : undefined,
                    );
                  })().catch(() => {
                    if (authBoundary.isCurrent(operation))
                      setCancelError(
                        pf(
                          "Secure sign-in could not start. Retry clearing Google work first.",
                        ),
                      );
                  });
                }}
              />
              <StatusMessage message={cancelError} tone="error" />
              {loginVisible && (
                <GoogleAuthControl
                  purpose="sign_in"
                  onPendingChange={setGooglePending}
                />
              )}
              {loginVisible && (
                <EmailAuthForm
                  externalDisabled={googlePending}
                  mode="signIn"
                  hideWhenUnavailable
                  separator={<OrDivider />}
                  onAuthenticated={completeNativeLogin}
                  onClose={() => setLogin(false)}
                  onConnectExisting={connectExistingCirclesAccount}
                  presentation="embedded"
                />
              )}
            </View>
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

function OrDivider() {
  return (
    <View
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      style={{ alignItems: "center", flexDirection: "row", gap: SPACE[12] }}
    >
      <View style={{ backgroundColor: C.border, flex: 1, height: 1 }} />
      <T variant="meta" style={{ color: C.muted }}>
        {t("auth.or")}
      </T>
      <View style={{ backgroundColor: C.border, flex: 1, height: 1 }} />
    </View>
  );
}

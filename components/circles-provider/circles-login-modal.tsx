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
  return (
    <Modal
      accessibilityLabel={t("common.signIn")}
      transparent
      visible={loginVisible}
      animationType="fade"
      onRequestClose={() => setLogin(false)}
    >
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : "height"}
        style={{ flex: 1 }}
      >
        <View
          style={{
            // No palette token for an ink scrim; the alpha is not in C.*.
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
                  onPress={() => setLogin(false)}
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
                onPress={() => {
                  setLogin(false);
                  // Lazy: constants/oauth pulls in Expo native modules that must not load in
                  // node test graphs which import this screen transitively.
                  void import("@/constants/oauth").then(({ startOAuthLogin }) =>
                    startOAuthLogin(),
                  );
                }}
              />
              {loginVisible && (
                <EmailAuthForm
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

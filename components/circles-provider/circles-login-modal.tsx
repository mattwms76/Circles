import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  View,
} from "react-native";
import { Button, C, IconButton, Logo } from "@/components/circles-ui";
import { EmailAuthForm } from "@/components/email-auth-form";
import type { CirclesProviderModel } from "../../hooks/circles-provider/use-circles-provider";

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
      accessibilityLabel="Sign in"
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
                  label="Close sign in"
                />
              </View>
              {/*
                Email sign-in is opt-in via CIRCLES_EMAIL_AUTH_ENABLED and ships disabled, which
                used to leave this dialog advertising no working sign-in at all. Offer the
                account provider as a first-class option here so the default configuration can
                still sign in, and do it above the email form rather than as a footnote.
              */}
              <View style={{ gap: 10 }}>
                <Button
                  title="Continue with Circles account"
                  accessibilityLabel="Continue with Circles account"
                  onPress={() => {
                    setLogin(false);
                    // Lazy: constants/oauth pulls in Expo native modules that must not load in
                    // node test graphs which import this screen transitively.
                    void import("@/constants/oauth").then(
                      ({ startOAuthLogin }) => startOAuthLogin(),
                    );
                  }}
                />
              </View>
              {loginVisible && (
                <EmailAuthForm
                  mode="signIn"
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

import { type ReactNode, useState } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Button, C, Heading, Input, T } from "@/components/circles-ui";
import { SPACE } from "../lib/ui-scales";
import { StatusMessage } from "@/components/status-message";
import {
  requestPasswordReset,
  resendConfirmationEmail,
} from "@/lib/email-auth-client";
import { emailDeliveryInputError } from "@/lib/email-auth-recovery";
import {
  useEmailRecoveryRequest,
  useEmailResendCooldown,
} from "@/hooks/use-email-auth-recovery";
import { t, localizeFixedMessage } from "../lib/i18n";
import { useLocale } from "../lib/i18n/use-locale";

export function EmailRecoveryFrame({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  const insets = useSafeAreaInsets();
  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : "height"}
      style={{ flex: 1, width: "100%" }}
    >
      <ScrollView
        automaticallyAdjustKeyboardInsets
        keyboardDismissMode="interactive"
        keyboardShouldPersistTaps="handled"
        showsHorizontalScrollIndicator={false}
        showsVerticalScrollIndicator={false}
        style={{ flex: 1, width: "100%" }}
        contentContainerStyle={{
          flexGrow: 1,
          paddingHorizontal: 20,
          paddingTop: Math.max(20, insets.top + 12),
          paddingBottom: Math.max(24, insets.bottom + 20),
        }}
      >
        <View
          style={{
            alignSelf: "center",
            backgroundColor: C.paper,
            borderColor: C.border,
            borderRadius: 24,
            borderWidth: 1,
            gap: SPACE[20],
            maxWidth: 480,
            padding: SPACE[24],
            width: "100%",
          }}
        >
          <Heading accessibilityRole="header" variant="title">
            {title}
          </Heading>
          {children}
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

export function EmailDeliveryForm({
  kind,
}: {
  kind: "reset" | "confirmation";
}) {
  useLocale();
  const [email, setEmail] = useState("");
  const [requested, setRequested] = useState(false);
  const request = useEmailRecoveryRequest();
  const cooldown = useEmailResendCooldown();
  const submit = () => {
    if (request.pending || !cooldown.canRequest()) return;
    const invalid = emailDeliveryInputError(email);
    if (invalid) {
      request.setError(invalid);
      return;
    }
    cooldown.markRequested();
    void request.execute(
      (options) =>
        kind === "reset"
          ? requestPasswordReset(email.trim(), options)
          : resendConfirmationEmail(email.trim(), options),
      () => setRequested(true),
    );
  };
  const action =
    kind === "reset"
      ? t("auth.sendANewResetLink")
      : t("auth.resendConfirmationEmail");
  return (
    <View style={{ gap: 14 }}>
      <Input
        accessibilityLabel={t("auth.emailAddress")}
        label={t("common.emailAddress")}
        autoCapitalize="none"
        autoComplete="email"
        autoCorrect={false}
        editable={!request.pending}
        keyboardType="email-address"
        textContentType="emailAddress"
        returnKeyType="done"
        placeholder={t("auth.youExampleCom")}
        value={email}
        onChangeText={(value) => {
          setEmail(value);
          request.setError(null);
        }}
        onSubmitEditing={submit}
      />
      {requested && (
        <StatusMessage
          tone="success"
          message={
            kind === "reset"
              ? t("auth.ifAnAccountExistsForThat")
              : t("auth.ifConfirmationIsNeededForThat")
          }
        />
      )}
      {request.error && (
        <StatusMessage
          tone="error"
          message={localizeFixedMessage(request.error, ["auth", "account"])}
        />
      )}
      <Button
        title={
          cooldown.secondsRemaining
            ? t("auth.actionWithCooldown", {
                action,
                seconds: cooldown.secondsRemaining,
              })
            : action
        }
        accessibilityLabel={action}
        disabled={request.pending || cooldown.secondsRemaining > 0}
        loading={request.pending}
        onPress={submit}
      />
      {request.pending && (
        <Button title={t("common.cancel")} secondary onPress={request.cancel} />
      )}
      <T variant="caption" style={{ color: C.secondary }}>
        {t("auth.forYourPrivacyThisMessageDoesnt")}
      </T>
    </View>
  );
}

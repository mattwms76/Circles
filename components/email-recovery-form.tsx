import { type ReactNode, useState } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Button, C, Heading, Input, T } from "@/components/circles-ui";
import { StatusMessage } from "@/components/status-message";
import {
  requestPasswordReset,
  resendConfirmationEmail,
} from "@/lib/email-auth-client";
import {
  CONFIRMATION_REQUEST_MESSAGE,
  PASSWORD_RESET_REQUEST_MESSAGE,
  emailDeliveryInputError,
} from "@/lib/email-auth-recovery";
import {
  useEmailRecoveryRequest,
  useEmailResendCooldown,
} from "@/hooks/use-email-auth-recovery";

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
            gap: 18,
            maxWidth: 480,
            padding: 24,
            width: "100%",
          }}
        >
          <Heading
            accessibilityRole="header"
            style={{ fontSize: 25, fontWeight: "800" }}
          >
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
    kind === "reset" ? "Send a new reset link" : "Resend confirmation email";
  return (
    <View style={{ gap: 14 }}>
      <Input
        accessibilityLabel="Email address"
        label="EMAIL ADDRESS"
        autoCapitalize="none"
        autoComplete="email"
        autoCorrect={false}
        editable={!request.pending}
        keyboardType="email-address"
        textContentType="emailAddress"
        returnKeyType="done"
        placeholder="you@example.com"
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
              ? PASSWORD_RESET_REQUEST_MESSAGE
              : CONFIRMATION_REQUEST_MESSAGE
          }
        />
      )}
      {request.error && <StatusMessage tone="error" message={request.error} />}
      <Button
        title={
          cooldown.secondsRemaining
            ? `${action} (${cooldown.secondsRemaining}s)`
            : action
        }
        accessibilityLabel={action}
        disabled={request.pending || cooldown.secondsRemaining > 0}
        loading={request.pending}
        onPress={submit}
      />
      {request.pending && (
        <Button title="Cancel" secondary onPress={request.cancel} />
      )}
      <T style={{ color: C.secondary, fontSize: 12 }}>
        For your privacy, this message doesn’t confirm whether an account
        exists.
      </T>
    </View>
  );
}

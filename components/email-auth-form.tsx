import { controlAccessibilityProps } from "../lib/control-accessibility";
import {
  type ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  type TextInput,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Button, C, IconButton, Input, T } from "@/components/circles-ui";
import { SPACE, TYPE } from "../lib/ui-scales";
import { StatusMessage } from "./status-message";
import {
  connectEmailPassword,
  EmailAuthClientError,
  requestPasswordReset,
  resendConfirmationEmail,
  readEmailAuthStatus,
  requestPasswordReset,
  signInWithEmailPassword,
  signUpWithEmailPassword,
} from "@/lib/email-auth-client";
import {
  createEmailAuthAsyncGuard,
  resolveEmailAuthAvailability,
  type EmailAuthAsyncScope,
  type EmailAuthDialogMode,
} from "@/lib/email-auth-ui";
import type { CurrentAuthOperation } from "../lib/a26-auth-operation";
import {
  emailAuthFormFailure,
  emailAuthInputError,
} from "../lib/email-auth-feedback";

import {
  CONFIRMATION_REQUEST_MESSAGE,
  PASSWORD_RESET_REQUEST_MESSAGE,
  emailDeliveryInputError,
} from "../lib/email-auth-recovery";
import { useEmailResendCooldown } from "../hooks/use-email-auth-recovery";
import { keepHyphenatedWordsTogether } from "../lib/text-wrapping";

type EmailFormMode = "signIn" | "signUp" | "forgotPassword";

export type EmailAuthFormPresentation = "embedded" | "standalone";

type EmailAuthFormProps = {
  mode: EmailAuthDialogMode;
  onAuthenticated: (operation: CurrentAuthOperation) => Promise<boolean>;
  onClose: () => void;
  /**
   * The global guest modal owns its one dialog frame, keyboard scroll region,
   * and close control. The account route keeps the standalone presentation.
   */
  presentation?: EmailAuthFormPresentation;
  /**
   * Migration-only entry for a legacy Circles account that must prove its
   * existing identity before it can connect verified email credentials.
   */
  onConnectExisting?: () => void;
};

type SubmissionFlight = {
  scope: EmailAuthAsyncScope;
  controller: AbortController;
};

let nextDialogInstanceId = 0;

function dialogTitle(
  mode: EmailAuthDialogMode,
  formMode: EmailFormMode,
): string {
  if (formMode === "forgotPassword") return "Reset your password";
  if (mode === "connect") {
    return formMode === "signUp"
      ? "Create email credentials"
      : "Add email sign-in";
  }
  return formMode === "signUp" ? "Create your account" : "Sign in with email";
}

function submitTitle(
  mode: EmailAuthDialogMode,
  formMode: EmailFormMode,
): string {
  if (formMode === "forgotPassword") return "Send reset link";
  if (mode === "connect") {
    return formMode === "signUp"
      ? "Create email credentials"
      : "Verify and add email";
  }
  return formMode === "signUp" ? "Create account" : "Sign in";
}

function availabilityCopy(
  availability: ReturnType<typeof resolveEmailAuthAvailability>,
): { title: string; detail: string; retry: boolean } | null {
  switch (availability) {
    case "retry":
      return {
        title: "Email sign-in is unavailable",
        detail:
          "We couldn't check email sign-in right now. Check your connection and try again.",
        retry: true,
      };
    case "notReady":
      return {
        title: "Email sign-in isn't ready yet",
        detail:
          "This sign-in option still needs setup. Please try again later or use another available sign-in method.",
        retry: true,
      };
    case "disabled":
      return {
        title: "Email sign-in is unavailable",
        detail: "Email sign-in is not enabled for this Circles environment.",
        retry: false,
      };
    default:
      return null;
  }
}

function EmailAuthFormFrame({
  children,
  insets,
  presentation,
}: {
  children: ReactNode;
  insets: ReturnType<typeof useSafeAreaInsets>;
  presentation: EmailAuthFormPresentation;
}) {
  if (presentation === "embedded") {
    return <View style={{ gap: 16 }}>{children}</View>;
  }

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : "height"}
      style={{ flexGrow: 0, flexShrink: 1, width: "100%" }}
    >
      <ScrollView
        automaticallyAdjustKeyboardInsets
        keyboardDismissMode="interactive"
        keyboardShouldPersistTaps="handled"
        showsHorizontalScrollIndicator={false}
        showsVerticalScrollIndicator={false}
        style={{ flexShrink: 1, width: "100%" }}
        contentContainerStyle={{
          flexGrow: 1,
          justifyContent: "center",
          paddingHorizontal: 20,
          paddingTop: Math.max(20, insets.top + 12),
          paddingBottom: Math.max(24, insets.bottom + 20),
        }}
      >
        {children}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

/**
 * The legacy-account proof path is intentionally not a third ordinary sign-in
 * method. It is available only from the idle sign-in view, where it transfers
 * the user to the protected email-connection route.
 */
export function canOfferExistingCirclesAccountConnection(
  mode: EmailAuthDialogMode,
  formMode: EmailFormMode,
  onConnectExisting: (() => void) | undefined,
): boolean {
  return (
    mode === "signIn" &&
    formMode === "signIn" &&
    typeof onConnectExisting === "function"
  );
}

export function EmailAuthForm(props: EmailAuthFormProps) {
  // Changing the public dialog mode creates a new local instance. That gives
  // each mode an independent async scope, including an A→B→A transition.
  const presentation = props.presentation ?? "standalone";
  return (
    <EmailAuthDialog
      key={`${props.mode}:${presentation}`}
      {...props}
      presentation={presentation}
    />
  );
}

function EmailAuthDialog({
  mode,
  onAuthenticated,
  onClose,
  onConnectExisting,
  presentation = "standalone",
}: EmailAuthFormProps) {
  const insets = useSafeAreaInsets();
  const [dialogInstanceId] = useState(() => ++nextDialogInstanceId);
  const [statusGuard] = useState(() =>
    createEmailAuthAsyncGuard(dialogInstanceId),
  );
  const [submissionGuard] = useState(() =>
    createEmailAuthAsyncGuard(dialogInstanceId),
  );
  const passwordRef = useRef("");
  const passwordInputRef = useRef<TextInput>(null);
  const statusFlightRef = useRef<EmailAuthAsyncScope | null>(null);
  const submissionFlightRef = useRef<SubmissionFlight | null>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [formMode, setFormMode] = useState<EmailFormMode>("signIn");
  const [checkingStatus, setCheckingStatus] = useState(true);
  const [status, setStatus] = useState<Awaited<
    ReturnType<typeof readEmailAuthStatus>
  > | null>(null);
  const [statusFailed, setStatusFailed] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [resetNotice, setResetNotice] = useState<string | null>(null);
  const [signUpConfirmed, setSignUpConfirmed] = useState(false);
  const [resetRequested, setResetRequested] = useState(false);
  const [confirmationNeeded, setConfirmationNeeded] = useState(false);
  const [deliveryMessage, setDeliveryMessage] = useState<string | null>(null);

  const isCurrent = useCallback(
    (
      guard: ReturnType<typeof createEmailAuthAsyncGuard>,
      scope: EmailAuthAsyncScope,
    ) => guard.isCurrent(scope, mode),
    [mode],
  );

  const clearPassword = useCallback(() => {
    passwordRef.current = "";
    setPassword("");
  }, []);

  const loadStatus = useCallback(async () => {
    const currentFlight = statusFlightRef.current;
    if (currentFlight && isCurrent(statusGuard, currentFlight)) return;

    const scope = statusGuard.begin(mode);
    statusFlightRef.current = scope;

    try {
      const nextStatus = await readEmailAuthStatus();
      if (!isCurrent(statusGuard, scope)) return;
      setStatus(nextStatus);
      setStatusFailed(false);
    } catch {
      if (!isCurrent(statusGuard, scope)) return;
      setStatusFailed(true);
    } finally {
      if (statusFlightRef.current?.sequence === scope.sequence) {
        statusFlightRef.current = null;
      }
      if (!isCurrent(statusGuard, scope)) return;
      setCheckingStatus(false);
      statusGuard.clear(scope);
    }
  }, [isCurrent, mode, statusGuard]);

  const retryStatus = useCallback(() => {
    const currentFlight = statusFlightRef.current;
    if (currentFlight && isCurrent(statusGuard, currentFlight)) return;

    // A user-initiated retry may present its loader immediately. The initial
    // effect deliberately makes no synchronous state updates: checking starts
    // true and its request commits state only after its first await.
    setCheckingStatus(true);
    setStatus(null);
    setStatusFailed(false);
    void loadStatus();
  }, [isCurrent, loadStatus, statusGuard]);

  const abortSubmissionFlight = useCallback(() => {
    submissionFlightRef.current?.controller.abort();
    submissionFlightRef.current = null;
  }, []);

  useEffect(() => {
    statusGuard.activate();
    submissionGuard.activate();
    return () => {
      statusGuard.deactivate();
      submissionGuard.deactivate();
      abortSubmissionFlight();
      passwordRef.current = "";
    };
  }, [abortSubmissionFlight, statusGuard, submissionGuard]);

  useEffect(() => {
    // `checkingStatus` is initialized to true, so this startup path begins its
    // async scope without a deferred state-write workaround.
    void (async () => {
      await loadStatus();
    })();
    return () => {
      statusGuard.invalidate();
    };
  }, [loadStatus, statusGuard]);

  const cooldown = useEmailResendCooldown();

  const availability = resolveEmailAuthAvailability({
    checking: checkingStatus,
    status,
    failed: statusFailed,
  });
  const availabilityMessage = availabilityCopy(availability);
  const isAvailable = availability === "available";
  const hasPendingOperation = checkingStatus || submitting;

  const updateEmail = useCallback((value: string) => {
    setEmail(value);
    setFormError(null);
    setResetNotice(null);
  }, []);

  const updatePassword = useCallback((value: string) => {
    passwordRef.current = value;
    setPassword(value);
    setFormError(null);
  }, []);

  const focusPassword = useCallback(() => {
    passwordInputRef.current?.focus();
  }, []);

  const showSignIn = useCallback(() => {
    if (hasPendingOperation) return;
    clearPassword();
    setFormMode("signIn");
    setFormError(null);
    setSignUpConfirmed(false);
    setResetRequested(false);
    setConfirmationNeeded(false);
    setDeliveryMessage(null);
  }, [clearPassword, hasPendingOperation]);

  const showSignUp = useCallback(() => {
    if (hasPendingOperation) return;
    clearPassword();
    setFormMode("signUp");
    setFormError(null);
    setSignUpConfirmed(false);
    setResetRequested(false);
    setConfirmationNeeded(false);
    setDeliveryMessage(null);
  }, [clearPassword, hasPendingOperation]);

  const showForgotPassword = useCallback(() => {
    if (hasPendingOperation) return;
    clearPassword();
    setFormMode("forgotPassword");
    setFormError(null);
    setResetRequested(false);
    setConfirmationNeeded(false);
    setDeliveryMessage(null);
  }, [clearPassword, hasPendingOperation]);

  const close = useCallback(() => {
    statusGuard.invalidate();
    submissionGuard.invalidate();
    statusFlightRef.current = null;
    abortSubmissionFlight();
    clearPassword();
    onClose();
  }, [
    abortSubmissionFlight,
    clearPassword,
    onClose,
    statusGuard,
    submissionGuard,
  ]);

  const connectExistingCirclesAccount = useCallback(() => {
    if (hasPendingOperation || !onConnectExisting) return;
    // Close this credential dialog before navigating. Its cancellation and
    // password-clearing semantics are exactly the ordinary close path.
    close();
    onConnectExisting();
  }, [close, hasPendingOperation, onConnectExisting]);

  const submit = useCallback(async () => {
    const currentFlight = submissionFlightRef.current;
    if (currentFlight && isCurrent(submissionGuard, currentFlight.scope))
      return;
    if (!isAvailable) return;

    const emailToSubmit = email.trim();
    const passwordToSubmit = passwordRef.current;
    if (formMode === "forgotPassword" && !cooldown.canRequest()) return;
    const inputError =
      formMode === "forgotPassword"
        ? emailDeliveryInputError(emailToSubmit)
        : emailAuthInputError(
            emailToSubmit,
            passwordToSubmit,
            formMode === "signUp",
          );
    if (inputError) {
      setFormError(inputError);
      return;
    }

    const scope = submissionGuard.begin(mode);
    const controller = new AbortController();
    submissionFlightRef.current = { scope, controller };
    const requestOptions = {
      signal: controller.signal,
      isCurrent: () => isCurrent(submissionGuard, scope),
    };
    setSubmitting(true);
    setFormError(null);
    setResetNotice(null);
    setSignUpConfirmed(false);

    try {
      if (formMode === "forgotPassword") {
        cooldown.markRequested();
        await requestPasswordReset(emailToSubmit, requestOptions);
        if (!isCurrent(submissionGuard, scope)) return;
        setResetRequested(true);
        setDeliveryMessage(PASSWORD_RESET_REQUEST_MESSAGE);
        return;
      }
      if (formMode === "signUp") {
        await signUpWithEmailPassword(
          emailToSubmit,
          passwordToSubmit,
          requestOptions,
        );
        if (!isCurrent(submissionGuard, scope)) return;
        clearPassword();
        setFormMode("signUp");
        setSignUpConfirmed(true);
        cooldown.markRequested();
        return;
      }

      if (mode === "connect") {
        await connectEmailPassword(
          emailToSubmit,
          passwordToSubmit,
          requestOptions,
        );
      } else {
        await signInWithEmailPassword(
          emailToSubmit,
          passwordToSubmit,
          requestOptions,
        );
      }

      if (!isCurrent(submissionGuard, scope)) return;
      const confirmed = await onAuthenticated({
        isCurrent: () => isCurrent(submissionGuard, scope),
      });
      if (!isCurrent(submissionGuard, scope)) return;
      if (!confirmed) {
        setFormError(
          "We couldn't confirm your sign-in. Check your connection and try again.",
        );
      }
    } catch (error) {
      if (!isCurrent(submissionGuard, scope)) return;
      if (
        error instanceof EmailAuthClientError &&
        error.code === "EMAIL_NOT_CONFIRMED"
      )
        setConfirmationNeeded(true);
      // An undeliverable sign-up address is named back to the form directly.
      if (error.code === "email_auth_invalid_address") {
        setFormError(error.message);
        return;
      }
      setFormError(emailAuthFormFailure(error, formMode === "signUp"));
    } finally {
      if (submissionFlightRef.current?.scope.sequence === scope.sequence) {
        submissionFlightRef.current = null;
      }
      if (!isCurrent(submissionGuard, scope)) return;
      clearPassword();
      setSubmitting(false);
      submissionGuard.clear(scope);
    }
  }, [
    clearPassword,
    cooldown,
    email,
    formMode,
    isAvailable,
    isCurrent,
    mode,
    onAuthenticated,
    submissionGuard,
  ]);

  const resendConfirmation = useCallback(async () => {
    if (submissionFlightRef.current || !cooldown.canRequest()) return;
    const invalid = emailDeliveryInputError(email);
    if (invalid) {
      setFormError(invalid);
      return;
    }
    const scope = submissionGuard.begin(mode);
    const controller = new AbortController();
    submissionFlightRef.current = { scope, controller };
    setSubmitting(true);
    setFormError(null);
    cooldown.markRequested();
    try {
      await resendConfirmationEmail(email.trim(), {
        signal: controller.signal,
        isCurrent: () => isCurrent(submissionGuard, scope),
      });
      if (!isCurrent(submissionGuard, scope)) return;
      setDeliveryMessage(CONFIRMATION_REQUEST_MESSAGE);
    } catch (error) {
      if (!isCurrent(submissionGuard, scope)) return;
      setFormError(emailAuthFormFailure(error, false));
    } finally {
      if (submissionFlightRef.current?.scope.sequence === scope.sequence)
        submissionFlightRef.current = null;
      if (!isCurrent(submissionGuard, scope)) return;
      clearPassword();
      setSubmitting(false);
      submissionGuard.clear(scope);
    }
  }, [clearPassword, cooldown, email, isCurrent, mode, submissionGuard]);

  const resendControl = (
    <Button
      title={
        cooldown.secondsRemaining
          ? `Resend confirmation email (${cooldown.secondsRemaining}s)`
          : "Resend confirmation email"
      }
      accessibilityLabel="Resend confirmation email"
      secondary
      disabled={submitting || cooldown.secondsRemaining > 0}
      loading={submitting}
      onPress={() => void resendConfirmation()}
    />
  );

  const confirmedSignUp = formMode === "signUp" && signUpConfirmed;
  const isStandalone = presentation === "standalone";

  return (
    <EmailAuthFormFrame presentation={presentation} insets={insets}>
      <View
        style={
          isStandalone
            ? {
                alignSelf: "center",
                backgroundColor: C.paper,
                borderColor: C.border,
                borderRadius: 24,
                borderWidth: 1,
                gap: 16,
                maxWidth: 440,
                padding: 24,
                width: "100%",
              }
            : { gap: 16 }
        }
      >
        <View
          style={{
            alignItems: "flex-start",
            flexDirection: "row",
            justifyContent: "space-between",
            gap: SPACE[16],
          }}
        >
          <T
            accessibilityRole="header"
            {...{ "aria-level": isStandalone ? 1 : 2 }}
            style={{ ...TYPE.title, flex: 1, minWidth: 0 }}
          >
            {keepHyphenatedWordsTogether(dialogTitle(mode, formMode))}
          </T>
          {isStandalone && (
            <IconButton
              icon="close"
              label="Close email sign-in"
              onPress={close}
            />
          )}
        </View>
        <T variant="body" style={{ color: C.muted }}>
          {mode === "connect"
            ? formMode === "signUp"
              ? "Create credentials, confirm the email, then return here to add them to your Circles account."
              : "Use an email address you have already verified with Supabase."
            : formMode === "signUp"
              ? "Make your Circles account. We’ll email you a confirmation link."
              : formMode === "forgotPassword"
                ? "We’ll email you a link to choose a new password."
                : "Use your email and password to continue to Circles."}
        </T>
        {availability === "loading" ? (
          <View style={{ alignItems: "center", gap: 12, paddingVertical: 28 }}>
            <ActivityIndicator color={C.coral} />
            <StatusMessage message="Checking email sign-in…" tone="info" />
          </View>
        ) : availabilityMessage ? (
          <View
            style={{
              backgroundColor: C.sage,
              borderRadius: 16,
              gap: 10,
              padding: 18,
            }}
          >
            <StatusMessage
              message={availabilityMessage.title}
              tone="error"
              style={{ fontSize: 18, fontWeight: "700" }}
            />
            <T style={{ color: C.secondary }}>{availabilityMessage.detail}</T>
            {availabilityMessage.retry && (
              <Button
                title="Try again"
                accessibilityLabel="Retry email sign-in availability"
                secondary
                disabled={checkingStatus}
                loading={checkingStatus}
                onPress={retryStatus}
                style={{ alignSelf: "flex-start", marginTop: 4 }}
              />
            )}
          </View>
        ) : confirmedSignUp ? (
          <View
            style={{
              backgroundColor: C.sage,
              borderRadius: 16,
              gap: 10,
              padding: 18,
            }}
          >
            <StatusMessage
              message="Check your email"
              tone="success"
              style={{ fontSize: 19, fontWeight: "700" }}
            />
            <T style={{ color: C.secondary }}>
              {mode === "connect"
                ? "If credentials can be created for this address, check your email to confirm them. Then return to this screen and verify the confirmed password to add email sign-in. Your Circles session remains signed in."
                : "If an account can be created for this address, check your email to confirm it. Then return here to sign in."}
            </T>
            {resendControl}
            {deliveryMessage && (
              <StatusMessage message={deliveryMessage} tone="success" />
            )}
            {formError && <StatusMessage message={formError} tone="error" />}
            <Button
              title={
                mode === "connect"
                  ? "Back to add email sign-in"
                  : "Back to sign in"
              }
              accessibilityLabel={
                mode === "connect"
                  ? "Back to add email sign-in"
                  : "Back to email sign in"
              }
              secondary
              onPress={showSignIn}
              style={{ alignSelf: "flex-start", marginTop: 4 }}
            />
          </View>
        ) : (
          <View style={{ gap: 14 }}>
            {mode === "connect" && (
              <View
                style={{
                  backgroundColor: C.soft,
                  borderRadius: 14,
                  gap: 6,
                  padding: 14,
                }}
              >
                <T style={{ color: C.secondary, fontSize: 13 }}>
                  An email address alone cannot link an account. Verify this
                  password for your current Circles session, and confirm the
                  email with Supabase first.
                </T>
              </View>
            )}
            <Input
              accessibilityLabel="Email address"
              autoCapitalize="none"
              autoComplete="email"
              autoCorrect={false}
              autoFocus
              editable={!hasPendingOperation}
              keyboardType="email-address"
              label="EMAIL ADDRESS"
              onChangeText={updateEmail}
              onSubmitEditing={
                formMode === "forgotPassword"
                  ? () => void submit()
                  : focusPassword
              }
              placeholder="you@example.com"
              returnKeyType={formMode === "forgotPassword" ? "done" : "next"}
              textContentType="emailAddress"
              value={email}
            />
            {formMode !== "forgotPassword" && (
              <Input
                accessibilityLabel="Password"
                autoComplete={
                  formMode === "signUp" ? "new-password" : "current-password"
                }
                editable={!hasPendingOperation}
                label="PASSWORD"
                onChangeText={updatePassword}
                onSubmitEditing={() => void submit()}
                ref={passwordInputRef}
                returnKeyType="done"
                secureTextEntry
                textContentType={
                  formMode === "signUp" ? "newPassword" : "password"
                }
                value={password}
              />
            )}
            {formMode === "signUp" && (
              <T variant="body" style={{ color: C.secondary }}>
                Use at least 8 characters. You’ll confirm your email before
                signing in.
              </T>
            )}
            {deliveryMessage && (
              <StatusMessage message={deliveryMessage} tone="success" />
            )}
            {confirmationNeeded && resendControl}
            {formError && (
              <StatusMessage
                message={formError}
                tone="error"
                style={{ fontSize: 13 }}
              />
            )}
            {resetNotice && (
              <StatusMessage
                message={resetNotice}
                tone="success"
                style={{ fontSize: 13 }}
              />
            )}
            <Button
              title={
                submitting
                  ? "Working…"
                  : formMode === "forgotPassword" && resetRequested
                    ? cooldown.secondsRemaining
                      ? `Resend reset link (${cooldown.secondsRemaining}s)`
                      : "Resend reset link"
                    : submitTitle(mode, formMode)
              }
              accessibilityLabel={submitTitle(mode, formMode)}
              disabled={
                !isAvailable ||
                (formMode === "forgotPassword" && cooldown.secondsRemaining > 0)
              }
              loading={submitting}
              onPress={() => void submit()}
            />
            {formMode === "signIn" && mode === "signIn" && (
              <Button
                title="Forgot password?"
                accessibilityLabel="Forgot password?"
                secondary
                disabled={hasPendingOperation}
                onPress={showForgotPassword}
              />
            )}
            {formMode === "forgotPassword" && (
              <Button
                title="Back to sign in"
                secondary
                disabled={hasPendingOperation}
                onPress={showSignIn}
              />
            )}
            {formMode === "signIn" && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Send reset email"
                accessibilityState={{ disabled: hasPendingOperation }}
                disabled={hasPendingOperation}
                onPress={() => void sendReset()}
                style={{
                  alignItems: "center",
                  justifyContent: "center",
                  minHeight: 44,
                }}
              >
                <T style={{ color: C.secondary, fontWeight: "700" }}>
                  Send reset email
                </T>
              </Pressable>
            )}
            {formMode === "signIn" && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={
                  mode === "connect"
                    ? "Create email credentials"
                    : "Create an account with email"
                }
                {...controlAccessibilityProps({
                  disabled: hasPendingOperation,
                })}
                disabled={hasPendingOperation}
                onPress={showSignUp}
                style={{
                  alignItems: "center",
                  justifyContent: "center",
                  minHeight: 44,
                }}
              >
                <T
                  variant="bodyStrong"
                  style={{
                    color: C.secondary,
                    textAlign: "center",
                    width: "100%",
                  }}
                >
                  {mode === "connect"
                    ? "Create email credentials"
                    : "Create an account"}
                </T>
              </Pressable>
            )}
            {formMode === "signUp" && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={
                  mode === "connect"
                    ? "Back to add email sign-in"
                    : "Back to email sign in"
                }
                {...controlAccessibilityProps({
                  disabled: hasPendingOperation,
                })}
                disabled={hasPendingOperation}
                onPress={showSignIn}
                style={{
                  alignItems: "center",
                  justifyContent: "center",
                  minHeight: 44,
                }}
              >
                <T
                  variant="bodyStrong"
                  style={{
                    color: C.secondary,
                    textAlign: "center",
                    width: "100%",
                  }}
                >
                  {mode === "connect"
                    ? "Already have confirmed credentials? Add email sign-in"
                    : "Already have an account? Sign in"}
                </T>
              </Pressable>
            )}
            {canOfferExistingCirclesAccountConnection(
              mode,
              formMode,
              onConnectExisting,
            ) && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Connect existing Circles account"
                {...controlAccessibilityProps({
                  disabled: hasPendingOperation,
                })}
                disabled={hasPendingOperation}
                onPress={connectExistingCirclesAccount}
                style={{
                  alignItems: "center",
                  justifyContent: "center",
                  minHeight: 44,
                }}
              >
                <T
                  variant="bodyStrong"
                  style={{
                    color: C.secondary,
                    textAlign: "center",
                    width: "100%",
                  }}
                >
                  Have an existing Circles account? Link it to email
                </T>
              </Pressable>
            )}
          </View>
        )}
      </View>
    </EmailAuthFormFrame>
  );
}

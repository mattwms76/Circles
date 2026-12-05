import { cancelAndDrainGoogleAuth } from "../lib/google-auth-client";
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
  type TextInputInstance,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Button, C, IconButton, Input, T } from "@/components/circles-ui";
import { SPACE, TYPE } from "../lib/ui-scales";
import { StatusMessage } from "./status-message";
import {
  connectEmailPassword,
  EmailAuthClientError,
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
import type { CurrentAuthOperation } from "../lib/auth-operation";
import {
  emailAuthFormFailure,
  emailAuthInputError,
} from "../lib/email-auth-feedback";

import { emailDeliveryInputError } from "../lib/email-auth-recovery";
import { useEmailResendCooldown } from "../hooks/use-email-auth-recovery";
import { keepHyphenatedWordsTogether } from "../lib/text-wrapping";
import { EmailFormMode } from "./email-auth-form-mode";
import {
  availabilityCopy,
  dialogTitle,
  submitTitle,
} from "./email-auth-form-copy";
import { t, localizeFixedMessage } from "../lib/i18n";
import { useLocale } from "../lib/i18n/use-locale";

export type EmailAuthFormPresentation = "embedded" | "standalone";

type EmailAuthFormProps = {
  externalDisabled?: boolean;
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
  /**
   * Set when another sign-in method is offered alongside this form. An
   * unavailable email method is then left out rather than explained, so the
   * dialog never leads with a method nobody can use.
   */
  hideWhenUnavailable?: boolean;
  /** Rendered above the form only while the form itself is shown. */
  separator?: ReactNode;
};

type SubmissionFlight = {
  scope: EmailAuthAsyncScope;
  controller: AbortController;
};

let nextDialogInstanceId = 0;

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
  hideWhenUnavailable = false,
  separator,
  externalDisabled = false,
}: EmailAuthFormProps) {
  useLocale();
  const insets = useSafeAreaInsets();
  const [dialogInstanceId] = useState(() => ++nextDialogInstanceId);
  const [statusGuard] = useState(() =>
    createEmailAuthAsyncGuard(dialogInstanceId),
  );
  const [submissionGuard] = useState(() =>
    createEmailAuthAsyncGuard(dialogInstanceId),
  );
  const passwordRef = useRef("");
  const passwordInputRef = useRef<TextInputInstance>(null);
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
  const hasPendingOperation = checkingStatus || submitting || externalDisabled;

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
    if (!isAvailable || externalDisabled) return;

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
      await cancelAndDrainGoogleAuth();
      if (!isCurrent(submissionGuard, scope)) return;
      if (formMode === "forgotPassword") {
        cooldown.markRequested();
        await requestPasswordReset(emailToSubmit, requestOptions);
        if (!isCurrent(submissionGuard, scope)) return;
        setResetRequested(true);
        setDeliveryMessage(t("auth.ifAnAccountExistsForThat"));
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
        setFormError(t("auth.weCouldntConfirmYourSignIn"));
      }
    } catch (error) {
      if (!isCurrent(submissionGuard, scope)) return;
      if (
        error instanceof EmailAuthClientError &&
        error.code === "EMAIL_NOT_CONFIRMED"
      )
        setConfirmationNeeded(true);
      // An undeliverable sign-up address is named back to the form directly.
      if (
        error instanceof EmailAuthClientError &&
        error.code === "email_auth_invalid_address"
      ) {
        setFormError(t("auth.enterAValidEmailAddress"));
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
    externalDisabled,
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
      setDeliveryMessage(t("auth.ifConfirmationIsNeededForThat"));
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
          ? t("auth.resendConfirmationEmailS", {
              secondsRemaining: cooldown.secondsRemaining,
            })
          : t("auth.resendConfirmationEmail")
      }
      accessibilityLabel={t("auth.resendConfirmationEmail")}
      secondary
      disabled={submitting || cooldown.secondsRemaining > 0}
      loading={submitting}
      onPress={() => void resendConfirmation()}
    />
  );

  const confirmedSignUp = formMode === "signUp" && signUpConfirmed;
  const isStandalone = presentation === "standalone";

  if (hideWhenUnavailable && availability !== "available") {
    if (availability !== "retry") return null;
    // A failed check may be transient: offer a quiet retry, never an alarm.
    return (
      <View style={{ alignItems: "center", gap: SPACE[4] }}>
        <T variant="meta" style={{ color: C.muted, textAlign: "center" }}>
          {t("auth.emailSignInDidntLoad")}
        </T>
        <Button
          title={t("auth.tryEmailAgain")}
          accessibilityLabel={t("auth.retryEmailSignInAvailability")}
          secondary
          disabled={checkingStatus}
          loading={checkingStatus}
          onPress={retryStatus}
        />
      </View>
    );
  }

  return (
    <EmailAuthFormFrame presentation={presentation} insets={insets}>
      {separator}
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
            style={{
              ...(isStandalone ? TYPE.title : TYPE.sectionTitle),
              flex: 1,
              minWidth: 0,
            }}
          >
            {keepHyphenatedWordsTogether(dialogTitle(mode, formMode))}
          </T>
          {isStandalone && (
            <IconButton
              icon="close"
              label={t("auth.closeEmailSignIn")}
              onPress={close}
            />
          )}
        </View>
        <T variant="body" style={{ color: C.muted }}>
          {mode === "connect"
            ? formMode === "signUp"
              ? t("auth.createCredentialsConfirmTheEmailThen")
              : t("auth.useAnEmailAddressYouveAlready")
            : formMode === "signUp"
              ? t("auth.makeYourCirclesAccountWellEmail")
              : formMode === "forgotPassword"
                ? t("auth.wellEmailYouALinkTo")
                : t("auth.useYourEmailAndPasswordTo")}
        </T>
        {availability === "loading" ? (
          <View style={{ alignItems: "center", gap: 12, paddingVertical: 28 }}>
            <ActivityIndicator color={C.coral} />
            <StatusMessage
              message={t("auth.checkingEmailSignIn")}
              tone="info"
            />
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
              tone="info"
              style={TYPE.cardTitle}
            />
            <T style={{ color: C.secondary }}>{availabilityMessage.detail}</T>
            {availabilityMessage.retry && (
              <Button
                title={t("common.tryAgain")}
                accessibilityLabel={t("auth.retryEmailSignInAvailability")}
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
              message={t("auth.checkYourEmail")}
              tone="success"
              style={{ fontSize: 19, fontWeight: "700" }}
            />
            <T style={{ color: C.secondary }}>
              {mode === "connect"
                ? t("auth.ifCredentialsCanBeCreatedFor")
                : t("auth.ifAnAccountCanBeCreated")}
            </T>
            {resendControl}
            {deliveryMessage && (
              <StatusMessage
                message={localizeFixedMessage(deliveryMessage, [
                  "auth",
                  "account",
                ])}
                tone="success"
              />
            )}
            {formError && (
              <StatusMessage
                message={localizeFixedMessage(formError, ["auth", "account"])}
                tone="error"
              />
            )}
            <Button
              title={
                mode === "connect"
                  ? t("auth.backToAddEmailSignIn")
                  : t("auth.backToSignIn")
              }
              accessibilityLabel={
                mode === "connect"
                  ? t("auth.backToAddEmailSignIn")
                  : t("auth.backToEmailSignIn")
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
                  {t("auth.anEmailAddressAloneCannotLink")}
                </T>
              </View>
            )}
            <Input
              accessibilityLabel={t("auth.emailAddress")}
              autoCapitalize="none"
              autoComplete="email"
              autoCorrect={false}
              autoFocus
              editable={!hasPendingOperation}
              keyboardType="email-address"
              label={t("common.emailAddress")}
              onChangeText={updateEmail}
              onSubmitEditing={
                formMode === "forgotPassword"
                  ? () => void submit()
                  : focusPassword
              }
              placeholder={t("auth.youExampleCom")}
              returnKeyType={formMode === "forgotPassword" ? "done" : "next"}
              textContentType="emailAddress"
              value={email}
            />
            {formMode !== "forgotPassword" && (
              <Input
                accessibilityLabel={t("auth.password")}
                autoComplete={
                  formMode === "signUp" ? "new-password" : "current-password"
                }
                editable={!hasPendingOperation}
                label={t("auth.password2")}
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
                {t("auth.useAtLeast8CharactersYoull")}
              </T>
            )}
            {deliveryMessage && (
              <StatusMessage
                message={localizeFixedMessage(deliveryMessage, [
                  "auth",
                  "account",
                ])}
                tone="success"
              />
            )}
            {confirmationNeeded && resendControl}
            {formError && (
              <StatusMessage
                message={localizeFixedMessage(formError, ["auth", "account"])}
                tone="error"
                style={{ fontSize: 13 }}
              />
            )}
            {resetNotice && (
              <StatusMessage
                message={localizeFixedMessage(resetNotice, ["auth", "account"])}
                tone="success"
                style={{ fontSize: 13 }}
              />
            )}
            <Button
              title={
                submitting
                  ? t("auth.working")
                  : formMode === "forgotPassword" && resetRequested
                    ? cooldown.secondsRemaining
                      ? t("auth.resendResetLinkS", {
                          secondsRemaining: cooldown.secondsRemaining,
                        })
                      : t("auth.resendResetLink")
                    : submitTitle(mode, formMode)
              }
              accessibilityLabel={submitTitle(mode, formMode)}
              disabled={
                !isAvailable ||
                externalDisabled ||
                (formMode === "forgotPassword" && cooldown.secondsRemaining > 0)
              }
              loading={submitting}
              onPress={() => void submit()}
            />
            {formMode === "signIn" && mode === "signIn" && (
              <Button
                title={t("auth.forgotPassword")}
                accessibilityLabel={t("auth.forgotPassword")}
                secondary
                disabled={hasPendingOperation}
                onPress={showForgotPassword}
              />
            )}
            {formMode === "forgotPassword" && (
              <Button
                title={t("auth.backToSignIn")}
                secondary
                disabled={hasPendingOperation}
                onPress={showSignIn}
              />
            )}
            {formMode === "signIn" && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={
                  mode === "connect"
                    ? t("auth.createEmailCredentials")
                    : t("auth.createAnAccountWithEmail")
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
                    ? t("auth.createEmailCredentials")
                    : t("auth.createAnAccount")}
                </T>
              </Pressable>
            )}
            {formMode === "signUp" && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={
                  mode === "connect"
                    ? t("auth.backToAddEmailSignIn")
                    : t("auth.backToEmailSignIn")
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
                    ? t("auth.alreadyHaveConfirmedCredentialsAddEmail")
                    : t("auth.alreadyHaveAnAccountSignIn")}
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
                accessibilityLabel={t("auth.connectExistingCirclesAccount")}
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
                  {t("auth.haveAnExistingCirclesAccountLink")}
                </T>
              </Pressable>
            )}
          </View>
        )}
      </View>
    </EmailAuthFormFrame>
  );
}

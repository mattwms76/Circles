import { Platform } from "react-native";
import * as Api from "@/lib/_core/api";
import * as nativeAuth from "@/lib/_core/auth";
import { EMAIL_SIGN_UP_MESSAGES } from "./email-auth-feedback";

import {
  EMAIL_AUTH_ROUTES,
  type EmailAuthClientKind,
  type EmailAuthFailureCode,
  type EmailAuthStatus,
  type EmailDeliveryRequestBody,
  type EmailDeliveryRequestResult,
  type PasswordChangeBody,
  type PasswordResetCompleteBody,
  type PasswordUpdateResult,
} from "../shared/email-auth-contract";
import {
  EMAIL_AUTH_FAILURE_MESSAGES,
  isEmailAuthFailureCode,
} from "./email-auth-recovery";
export type { EmailAuthStatus } from "../shared/email-auth-contract";

type EmailAuthSuccess = {
  success: true;
  sessionToken?: string;
};

type EmailSignUpSuccess = {
  success: true;
  confirmationRequired: true;
};

export type EmailAuthRequestOptions = {
  signal?: AbortSignal;
  isCurrent?: () => boolean;
};

export type EmailAuthClientErrorCode =
  | "email_auth_status_unavailable"
  | "email_auth_failed"
  | "email_auth_link_required"
  | "email_auth_session_unavailable"
  | "email_auth_sign_up_failed"
  | keyof typeof EMAIL_SIGN_UP_MESSAGES
  | EmailAuthFailureCode
  | "email_auth_invalid_address";

/**
 * This error deliberately contains only a bounded, user-safe category. The API
 * client can receive provider failures, which must never become UI copy.
 */
export class EmailAuthClientError extends Error {
  readonly code: EmailAuthClientErrorCode;

  constructor(code: EmailAuthClientErrorCode) {
    super(emailAuthErrorMessage(code));
    this.name = "EmailAuthClientError";
    this.code = code;
  }
}

export function emailAuthErrorMessage(code: EmailAuthClientErrorCode): string {
  if (isEmailAuthFailureCode(code)) return EMAIL_AUTH_FAILURE_MESSAGES[code];
  if (Object.prototype.hasOwnProperty.call(EMAIL_SIGN_UP_MESSAGES, code)) {
    return EMAIL_SIGN_UP_MESSAGES[code as keyof typeof EMAIL_SIGN_UP_MESSAGES];
  }
  switch (code) {
    case "email_auth_status_unavailable":
      return "Email sign-in is unavailable right now. Please try again.";
    case "email_auth_session_unavailable":
      return "We couldn't complete sign-in. Please try again.";
    case "email_auth_sign_up_failed":
      return "We couldn't create that account. Please try again.";
    case "email_auth_invalid_address":
      return "Enter a valid email address.";
    case "email_auth_link_required":
      return "This verified email must be connected to your existing Circles account. While signed in to that account, open Profile → Connect email sign-in.";
    case "email_auth_failed":
      return "Email or password is incorrect, or sign-in is unavailable. Please try again.";
    default:
      return "Email authentication is unavailable. Please try again.";
  }
}

export function emailAuthClientKind(): EmailAuthClientKind {
  return Platform.OS === "web" ? "web" : "native";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function readStatus(value: unknown): EmailAuthStatus {
  if (
    !isRecord(value) ||
    typeof value.enabled !== "boolean" ||
    typeof value.ready !== "boolean" ||
    typeof value.emailEnabled !== "boolean" ||
    value.googleEnabled !== false ||
    value.confirmationRequired !== true
  ) {
    throw new EmailAuthClientError("email_auth_status_unavailable");
  }

  return {
    enabled: value.enabled,
    ready: value.ready,
    emailEnabled: value.emailEnabled,
    googleEnabled: false,
    confirmationRequired: true,
  };
}

function readAuthSuccess(value: unknown): EmailAuthSuccess {
  if (!isRecord(value) || value.success !== true) {
    throw new EmailAuthClientError("email_auth_failed");
  }

  return {
    success: true,
    ...(typeof value.sessionToken === "string"
      ? { sessionToken: value.sessionToken }
      : {}),
  };
}

function readSignUpSuccess(value: unknown): EmailSignUpSuccess {
  if (
    !isRecord(value) ||
    value.success !== true ||
    value.confirmationRequired !== true
  ) {
    throw new EmailAuthClientError("email_auth_sign_up_failed");
  }

  return { success: true, confirmationRequired: true };
}

type EmailAuthRequest = {
  signal: AbortSignal;
  isCurrent: () => boolean;
  dispose: () => void;
};

let requestGeneration = 0;
let latestRequestGeneration = 0;
const activeRequests = new Set<AbortController>();
let nativeWriteTail: Promise<void> = Promise.resolve();
// Transport bound only: password/email limits and resend policy stay shared.
const EMAIL_AUTH_REQUEST_TIMEOUT_MS = 15_000;

function beginEmailAuthRequest(
  options: EmailAuthRequestOptions = {},
): EmailAuthRequest {
  const controller = new AbortController();
  const generation = ++requestGeneration;
  latestRequestGeneration = generation;
  activeRequests.add(controller);
  const timeout = setTimeout(
    () => controller.abort(),
    EMAIL_AUTH_REQUEST_TIMEOUT_MS,
  );

  const abortFromCaller = () => controller.abort();
  if (options.signal?.aborted) {
    controller.abort();
  } else {
    options.signal?.addEventListener("abort", abortFromCaller, { once: true });
  }

  let disposed = false;
  return {
    signal: controller.signal,
    isCurrent: () => {
      if (controller.signal.aborted || generation !== latestRequestGeneration) {
        return false;
      }

      try {
        return options.isCurrent?.() ?? true;
      } catch {
        return false;
      }
    },
    dispose: () => {
      if (disposed) return;
      disposed = true;
      activeRequests.delete(controller);
      clearTimeout(timeout);
      options.signal?.removeEventListener("abort", abortFromCaller);
    },
  };
}

/**
 * Native storage is process-global. Queue writes so a newer active email
 * request can supersede an older queued request before the older token reaches
 * SecureStore. A write that has already entered SecureStore cannot be undone;
 * callers that preempt it must cancel and drain before their own transition.
 */
function enqueueNativeSessionTokenWrite(
  request: EmailAuthRequest,
  sessionToken: string,
): Promise<boolean> {
  const write = nativeWriteTail.then(async () => {
    if (!request.isCurrent()) return false;
    await nativeAuth.setSessionToken(sessionToken);
    return true;
  });

  nativeWriteTail = write.then(
    () => undefined,
    () => undefined,
  );
  return write;
}

/**
 * Abort all started email-auth HTTP requests and wait for a SecureStore write
 * that was already in progress. This deliberately never deletes a token: a
 * later non-email login may have stored a newer bearer while cancellation is
 * being coordinated by the caller.
 */
export async function cancelAndDrainEmailAuthRequests(): Promise<void> {
  latestRequestGeneration = ++requestGeneration;
  for (const controller of activeRequests) {
    controller.abort();
  }

  const writesBeforeCancellation = nativeWriteTail;
  await writesBeforeCancellation;
}

async function postEmailCredentials(
  endpoint: typeof EMAIL_AUTH_ROUTES.signIn | typeof EMAIL_AUTH_ROUTES.connect,
  email: string,
  password: string,
  options: EmailAuthRequestOptions,
): Promise<void> {
  const request = beginEmailAuthRequest(options);
  const client = emailAuthClientKind();

  try {
    let result: unknown;
    try {
      result = await Api.apiCall<unknown>(endpoint, {
        method: "POST",
        body: JSON.stringify({ email, password, client }),
        signal: request.signal,
      });
    } catch (error) {
      const code = readFailureCode(error);
      if (code) throw new EmailAuthClientError(code);
      if (
        error instanceof Error &&
        error.message === "Email identity requires account linking"
      ) {
        throw new EmailAuthClientError("email_auth_link_required");
      }
      throw new EmailAuthClientError("email_auth_failed");
    }

    const authenticated = readAuthSuccess(result);
    if (!request.isCurrent() || client !== "native") return;

    if (!authenticated.sessionToken) {
      throw new EmailAuthClientError("email_auth_session_unavailable");
    }

    try {
      await enqueueNativeSessionTokenWrite(request, authenticated.sessionToken);
    } catch {
      if (!request.isCurrent()) return;
      throw new EmailAuthClientError("email_auth_session_unavailable");
    }
  } finally {
    request.dispose();
  }
}

export async function readEmailAuthStatus(): Promise<EmailAuthStatus> {
  let result: unknown;

  try {
    result = await Api.apiCall<unknown>(EMAIL_AUTH_ROUTES.status);
  } catch {
    throw new EmailAuthClientError("email_auth_status_unavailable");
  }

  return readStatus(result);
}

export async function signInWithEmailPassword(
  email: string,
  password: string,
  options: EmailAuthRequestOptions = {},
): Promise<void> {
  await postEmailCredentials(
    EMAIL_AUTH_ROUTES.signIn,
    email,
    password,
    options,
  );
}

export async function signUpWithEmailPassword(
  email: string,
  password: string,
  options: EmailAuthRequestOptions = {},
): Promise<void> {
  const request = beginEmailAuthRequest(options);

  try {
    let result: unknown;
    try {
      result = await Api.apiCall<unknown>(EMAIL_AUTH_ROUTES.signUp, {
        method: "POST",
        body: JSON.stringify({
          email,
          password,
          ...(emailAuthClientKind() === "native" ? { client: "native" } : {}),
        }),
        signal: request.signal,
      });
    } catch (error) {
      const code = readFailureCode(error);
      if (code) throw new EmailAuthClientError(code);
      const message = error instanceof Error ? error.message : "";
      if (message === "Enter a valid email address.")
        throw new EmailAuthClientError("email_auth_invalid_address");
      if (message === "Use at least 8 characters for your password")
        throw new EmailAuthClientError("email_auth_weak_password");
      if (message === "Too many email authentication attempts")
        throw new EmailAuthClientError("email_auth_rate_limited");
      if (message === "Email authentication is temporarily unavailable")
        throw new EmailAuthClientError("email_auth_delivery_unavailable");
      throw new EmailAuthClientError("email_auth_sign_up_failed");
    }

    readSignUpSuccess(result);
  } finally {
    request.dispose();
  }
}

export async function requestPasswordReset(
  email: string,
  options: EmailAuthRequestOptions = {},
): Promise<void> {
  const request = beginEmailAuthRequest(options);

  try {
    let result: unknown;
    try {
      result = await Api.apiCall<unknown>("/api/auth/email/password-reset", {
        method: "POST",
        body: JSON.stringify({ email, client: emailAuthClientKind() }),
        signal: request.signal,
      });
    } catch {
      throw new EmailAuthClientError("email_auth_failed");
    }

    if (!isRecord(result) || result.success !== true) {
      throw new EmailAuthClientError("email_auth_failed");
    }
  } finally {
    request.dispose();
  }
}

export async function connectEmailPassword(
  email: string,
  password: string,
  options: EmailAuthRequestOptions = {},
): Promise<void> {
  await postEmailCredentials(
    EMAIL_AUTH_ROUTES.connect,
    email,
    password,
    options,
  );
}

function readFailureCode(error: unknown): EmailAuthFailureCode | null {
  return isRecord(error) && isEmailAuthFailureCode(error.code)
    ? error.code
    : null;
}

async function postRecoveryRequest<T>(
  endpoint: string,
  body:
    | EmailDeliveryRequestBody
    | PasswordResetCompleteBody
    | PasswordChangeBody,
  readResult: (value: unknown) => T,
  options: EmailAuthRequestOptions,
): Promise<T> {
  const request = beginEmailAuthRequest(options);
  try {
    let result: unknown;
    try {
      result = await Api.apiCall<unknown>(endpoint, {
        method: "POST",
        body: JSON.stringify(body),
        signal: request.signal,
      });
    } catch (error) {
      throw new EmailAuthClientError(readFailureCode(error) ?? "UNAVAILABLE");
    }
    if (!request.isCurrent())
      throw new EmailAuthClientError("REQUEST_NOT_ACCEPTED");
    return readResult(result);
  } finally {
    request.dispose();
  }
}

function readDeliveryResult(value: unknown): EmailDeliveryRequestResult {
  if (
    !isRecord(value) ||
    value.success !== true ||
    value.delivery !== "requested"
  )
    throw new EmailAuthClientError("UNAVAILABLE");
  return { success: true, delivery: "requested" };
}

function readPasswordUpdateResult(value: unknown): PasswordUpdateResult {
  if (
    !isRecord(value) ||
    value.success !== true ||
    value.signInRequired !== true ||
    typeof value.sessionsRevoked !== "boolean"
  )
    throw new EmailAuthClientError("UNAVAILABLE");
  return {
    success: true,
    signInRequired: true,
    sessionsRevoked: value.sessionsRevoked,
  };
}

export function resendConfirmationEmail(
  email: string,
  options: EmailAuthRequestOptions = {},
): Promise<EmailDeliveryRequestResult> {
  return postRecoveryRequest(
    EMAIL_AUTH_ROUTES.resendConfirmation,
    { email, client: emailAuthClientKind() },
    readDeliveryResult,
    options,
  );
}

export function requestPasswordReset(
  email: string,
  options: EmailAuthRequestOptions = {},
): Promise<EmailDeliveryRequestResult> {
  return postRecoveryRequest(
    EMAIL_AUTH_ROUTES.requestPasswordReset,
    { email, client: emailAuthClientKind() },
    readDeliveryResult,
    options,
  );
}

export function completePasswordReset(
  input: Omit<PasswordResetCompleteBody, "client">,
  options: EmailAuthRequestOptions = {},
): Promise<PasswordUpdateResult> {
  return postRecoveryRequest(
    EMAIL_AUTH_ROUTES.completePasswordReset,
    { ...input, client: emailAuthClientKind() },
    readPasswordUpdateResult,
    options,
  );
}

export function changePassword(
  input: Omit<PasswordChangeBody, "client">,
  options: EmailAuthRequestOptions = {},
): Promise<PasswordUpdateResult> {
  return postRecoveryRequest(
    EMAIL_AUTH_ROUTES.changePassword,
    { ...input, client: emailAuthClientKind() },
    readPasswordUpdateResult,
    options,
  );
}

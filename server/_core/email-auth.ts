import { beginSecurityChange, settleSecurityChange } from "./security-order";
import { isAuthInfrastructureError } from "./auth-errors";
import { TRPCError } from "@trpc/server";
import { getDb } from "../db";
import { assertPlatformFeature } from "../platform-settings";
import { securityControlsArmed } from "./strict-runtime";
import { removeAllPushTokensForUser } from "../push-notifications";
import {
  EMAIL_AUTH_ROUTES,
  EMAIL_AUTH_RETURN_PATHS,
  type EmailAuthStatus,
  type EmailDeliveryRequestResult,
  type PasswordUpdateResult,
} from "../../shared/email-auth-contract";
import type { Express, Request, Response as ExpressResponse } from "express";
import { APPLICATION_SESSION_TTL_MS } from "../../shared/const.js";
import {
  EmailIdentityLinkRequiredError,
  EmailIdentityUnavailableError,
  emailIdentityStore,
  type LinkedEmailIdentity,
  type VerifiedEmailIdentity,
} from "./email-identity";
import {
  canIssueSessionCookie,
  setSessionCookie,
  clearAcceptedSessionCookies,
} from "./cookies";

import { sdk } from "./sdk";
import {
  EmailAuthThrottle,
  SharedEmailAuthThrottle,
  emailAdmissionKeys,
  throttleKey,
} from "./email-auth-throttle";
import {
  AuthenticatedActor,
  EmailAuthIdentityStore,
  EmailAuthRouteDependencies,
  EmailAuthSdk,
  EmailAuthStatusDependencies,
} from "./email-auth-types";

import {
  EmailAuthRouteError,
  ProviderCredentialError,
  ProviderTransportError,
  emailError,
} from "./email-auth-errors";
import {
  enforceBrowserOrNativeRequest,
  normalizeEmail,
  parseChangeBody,
  parseCredentialBody,
  parseDeliveryBody,
  parseResetBody,
  passwordFrom,
} from "./email-auth-input";
import {
  authenticateSupabasePassword,
  configuredEmailAuth,
  emailRedirectOrigin,
  logoutProviderGlobally,
  providerEmailAvailability,
  providerRedirectPath,
  requestSupabaseDelivery,
  requestSupabaseSignup,
  requireProviderContinuation,
  updateProviderPassword,
  validateResetToken,
} from "./email-auth-provider";

// The constants and dependency types live in email-auth-types.ts; they stay
// importable from here because routes, the server entry point and tests use them.
export {
  EMAIL_AUTH_JSON_BODY_LIMIT,
  EMAIL_AUTH_TIMEOUT_MS,
  MAX_EMAIL_AUTH_BODY_BYTES,
  MAX_PROVIDER_RESPONSE_BYTES,
  SUPABASE_AUTH_URL,
} from "./email-auth-types";
export type { EmailAuthRouteDependencies } from "./email-auth-types";

export { EmailAuthThrottle };

/** Feature state alone; configuration/provider/storage readiness is checked separately. */
export function isEmailAuthEnabled(
  environment: NodeJS.ProcessEnv = process.env,
): boolean {
  return environment.CIRCLES_EMAIL_AUTH_ENABLED === "true";
}

/** Checks only the private mapping table through the restricted runtime role. */
async function checkEmailIdentityReadiness(
  identityStore: EmailAuthIdentityStore = emailIdentityStore,
): Promise<boolean> {
  try {
    return await identityStore.isReady();
  } catch {
    return false;
  }
}

/**
 * Exact public status DTO used by both the REST route and parent readiness code.
 * When disabled it performs no store/provider work, so existing readiness behavior
 * remains unchanged. When enabled every unavailable/misconfigured dependency is
 * fail-closed; the safe provider settings GET is bounded and short-TTL cached.
 */
export async function getEmailAuthStatus(
  dependencies: EmailAuthStatusDependencies = {},
): Promise<EmailAuthStatus> {
  const environment = dependencies.environment ?? process.env;
  const enabled = isEmailAuthEnabled(environment);
  const googleEnabled =
    environment.CIRCLES_GOOGLE_AUTH_ENABLED === "true"
      ? (await (await import("./google-auth")).getGoogleAuthStatus(environment))
          .ready
      : false;
  if (!enabled) {
    return {
      enabled: false,
      ready: false,
      emailEnabled: false,
      googleEnabled,
      confirmationRequired: true,
    };
  }

  const config = configuredEmailAuth(environment);
  if (!config) {
    return {
      enabled: true,
      ready: false,
      emailEnabled: false,
      googleEnabled,
      confirmationRequired: true,
    };
  }

  const fetchImpl = dependencies.fetchImpl ?? globalThis.fetch;
  const now = (dependencies.now ?? Date.now)();
  const [mappingReady, providerReady] = await Promise.all([
    checkEmailIdentityReadiness(
      dependencies.identityStore ?? emailIdentityStore,
    ),
    providerEmailAvailability(fetchImpl, config, now, dependencies.signal),
  ]);
  const ready = mappingReady && providerReady;
  return {
    enabled: true,
    ready,
    emailEnabled: ready,
    googleEnabled,
    confirmationRequired: true,
  };
}

function identityOnly(identity: VerifiedEmailIdentity): VerifiedEmailIdentity {
  return {
    subject: identity.subject,
    email: identity.email,
    name: identity.name,
  };
}

type PlatformSettingsDatabase = Parameters<typeof assertPlatformFeature>[0];

/**
 * Email sign-up registration gate over an explicit database getter. Production
 * uses the shared getDb; isolated drills pass their fixture database so they
 * exercise this exact gate and the real platform-settings reader.
 */
export function createEmailRegistrationGate(
  getDatabase: () => Promise<PlatformSettingsDatabase | null | undefined>,
): () => Promise<void> {
  return async () => {
    // Local development without the settings reader keeps the previous admission.
    // Production, and any process pointed at Supabase cloud, fails closed instead.
    if (
      process.env.CIRCLES_PLATFORM_SETTINGS_ENABLED !== "true" &&
      !securityControlsArmed()
    ) {
      return;
    }
    const database = await getDatabase();
    if (!database) throw emailError("UNAVAILABLE");
    try {
      await assertPlatformFeature(database, "registrationsOpen");
    } catch (error) {
      if (error instanceof TRPCError && error.code === "FORBIDDEN") {
        throw emailError("REGISTRATION_CLOSED");
      }
      throw emailError("UNAVAILABLE");
    }
  };
}

const assertEmailRegistrationsOpen = createEmailRegistrationGate(getDb);

/** Password updates succeed only after both durable revocation steps complete. */
async function revokeUpdatedAccount(
  sdkServer: EmailAuthSdk,
  resolveAccount: () => Promise<Pick<
    LinkedEmailIdentity,
    "userId" | "openId"
  > | null>,
): Promise<void> {
  const account = await resolveAccount();
  // A provider identity that has never been linked has no Circles devices or sessions.
  if (!account) return;
  try {
    // Stop admitting old sessions before removing their independent push authority.
    await sdkServer.revokeAllSessions(account.openId);
  } finally {
    // Even a failed watermark write must not prevent us from stopping private previews.
    // Neither failure is best-effort: let the route report unavailable, never success.
    await removeAllPushTokensForUser(account.userId);
  }
}

function sendFailure(res: ExpressResponse, error: unknown): void {
  if (res.destroyed) return;
  const routeError =
    error instanceof EmailAuthRouteError
      ? error
      : error instanceof EmailIdentityLinkRequiredError
        ? emailError("LINK_REQUIRED")
        : error instanceof ProviderCredentialError
          ? emailError("INVALID_CREDENTIALS")
          : error instanceof EmailIdentityUnavailableError ||
              error instanceof ProviderTransportError
            ? emailError("UNAVAILABLE")
            : emailError("UNAVAILABLE");
  res
    .status(routeError.status)
    .setHeader("Cache-Control", "no-store")
    .json({ error: routeError.publicMessage, code: routeError.code });
}

function setOwnBrowserSession(
  req: Request,
  res: ExpressResponse,
  sessionToken: string,
): void {
  if (!setSessionCookie(req, res, sessionToken, APPLICATION_SESSION_TTL_MS)) {
    throw emailError("REQUEST_NOT_ACCEPTED");
  }
}

async function issueOwnSession(
  sdkServer: EmailAuthSdk,
  identity: LinkedEmailIdentity,
  authenticatedAt: number,
  authOrder?: string,
): Promise<string> {
  return sdkServer.createSessionToken(identity.openId, {
    name: identity.name ?? "",
    userId: identity.userId,
    expiresInMs: APPLICATION_SESSION_TTL_MS,
    authenticatedAt,
    authOrder,
  });
}

function providerRequestLifetime(req: Request, res: ExpressResponse) {
  const controller = new AbortController();
  const abort = () => controller.abort();
  const onClose = () => {
    // Request 'close' also fires after a normal complete upload. Only an abort
    // or an unfinished outgoing response indicates loss of this caller.
    if (!res.writableEnded) abort();
  };
  req.once("aborted", abort);
  res.once("close", onClose);
  if (req.aborted || res.destroyed) abort();
  return {
    signal: controller.signal,
    dispose() {
      req.removeListener("aborted", abort);
      res.removeListener("close", onClose);
    },
  };
}

/**
 * Registers only the additive email/password REST interface. Parent-owned index
 * wiring installs `express.json({ limit: EMAIL_AUTH_JSON_BODY_LIMIT })` before
 * the general parser, then invokes this function after its OAuth routes.
 */
export function registerEmailAuthRoutes(
  app: Express,
  dependencies: EmailAuthRouteDependencies = {},
): void {
  const fetchImpl = dependencies.fetchImpl ?? globalThis.fetch;
  const identityStore = dependencies.identityStore ?? emailIdentityStore;
  const sdkServer = dependencies.sdkServer ?? sdk;
  const now = dependencies.now ?? Date.now;
  const throttle = dependencies.throttle ?? new SharedEmailAuthThrottle();
  const environment = dependencies.environment ?? process.env;

  app.get(EMAIL_AUTH_ROUTES.status, async (req, res) => {
    const lifetime = providerRequestLifetime(req, res);
    try {
      const status = await getEmailAuthStatus({
        fetchImpl,
        identityStore,
        now,
        environment,
        signal: lifetime.signal,
      });
      requireProviderContinuation(lifetime.signal);
      res.setHeader("Cache-Control", "no-store");
      res.json(status);
    } catch (error) {
      sendFailure(res, error);
    } finally {
      lifetime.dispose();
    }
  });

  app.post(EMAIL_AUTH_ROUTES.signIn, async (req, res) => {
    const lifetime = providerRequestLifetime(req, res);
    try {
      const config = configuredEmailAuth(environment);
      if (!config) throw emailError("UNAVAILABLE");
      const credentials = parseCredentialBody(req.body, true);
      enforceBrowserOrNativeRequest(req, credentials.client!);
      if (credentials.client === "web" && !canIssueSessionCookie(req)) {
        throw emailError("REQUEST_NOT_ACCEPTED");
      }
      if (
        !(await throttle.checkAndRecordAdmission(
          emailAdmissionKeys(req, credentials.email),
          now(),
        ))
      ) {
        throw emailError("RATE_LIMITED");
      }
      const authOrder = await sdkServer.beginAuthentication?.();
      const authenticatedAt = now();
      const verified = await authenticateSupabasePassword(
        fetchImpl,
        config,
        credentials.email,
        credentials.password,
        lifetime.signal,
      );
      requireProviderContinuation(lifetime.signal);
      const linked = await identityStore.resolveForSignIn(
        identityOnly(verified),
      );
      requireProviderContinuation(lifetime.signal);
      const sessionToken = await issueOwnSession(
        sdkServer,
        linked,
        authenticatedAt,
        authOrder,
      );
      requireProviderContinuation(lifetime.signal);
      res.setHeader("Cache-Control", "no-store");
      if (credentials.client === "web") {
        setOwnBrowserSession(req, res, sessionToken);
        res.json({ success: true });
        return;
      }
      res.json({ success: true, sessionToken });
    } catch (error) {
      sendFailure(res, error);
    } finally {
      lifetime.dispose();
    }
  });

  app.post(EMAIL_AUTH_ROUTES.signUp, async (req, res) => {
    const lifetime = providerRequestLifetime(req, res);
    try {
      const config = configuredEmailAuth(environment);
      if (!config) throw emailError("UNAVAILABLE");
      // Preserve the original browser contract while admitting explicit native
      // clients through the same metadata/origin checks used by sign-in.
      const hasClient =
        !!req.body && Object.prototype.hasOwnProperty.call(req.body, "client");
      const credentials = parseCredentialBody(req.body, hasClient);
      enforceBrowserOrNativeRequest(req, credentials.client ?? "web");
      if (
        !(await throttle.checkAndRecordAdmission(
          emailAdmissionKeys(req, credentials.email),
          now(),
        ))
      ) {
        throw emailError("RATE_LIMITED");
      }
      await (
        dependencies.assertRegistrationsOpen ?? assertEmailRegistrationsOpen
      )();
      requireProviderContinuation(lifetime.signal);
      await requestSupabaseSignup(
        fetchImpl,
        config,
        credentials.email,
        credentials.password,
        lifetime.signal,
        emailRedirectOrigin(req, credentials.client ?? "web", environment),
      );
      requireProviderContinuation(lifetime.signal);
      res.setHeader("Cache-Control", "no-store");
      res.json({ success: true, confirmationRequired: true });
    } catch (error) {
      sendFailure(res, error);
    } finally {
      lifetime.dispose();
    }
  });

  app.post(EMAIL_AUTH_ROUTES.connect, async (req, res) => {
    const lifetime = providerRequestLifetime(req, res);
    try {
      const config = configuredEmailAuth(environment);
      if (!config) throw emailError("UNAVAILABLE");
      const credentials = parseCredentialBody(req.body, true);
      enforceBrowserOrNativeRequest(req, credentials.client!);
      if (credentials.client === "web" && !canIssueSessionCookie(req)) {
        throw emailError("REQUEST_NOT_ACCEPTED");
      }
      if (
        !(await throttle.checkAndRecordAdmission(
          emailAdmissionKeys(req, credentials.email),
          now(),
        ))
      ) {
        throw emailError("RATE_LIMITED");
      }

      // The existing Circles actor is derived solely from the durable SDK session,
      // never a request-body user ID or a provider JWT presented by the caller.
      let actor: AuthenticatedActor;
      try {
        actor = await sdkServer.authenticateRequest(req);
      } catch (error) {
        if (isAuthInfrastructureError(error)) throw emailError("UNAVAILABLE");
        throw emailError("NOT_AUTHENTICATED");
      }
      if (!Number.isSafeInteger(actor.id) || actor.id < 1 || actor.isCron) {
        throw emailError("NOT_AUTHENTICATED");
      }

      requireProviderContinuation(lifetime.signal);
      const authOrder = await sdkServer.beginAuthentication?.();
      const authenticatedAt = now();
      const verified = await authenticateSupabasePassword(
        fetchImpl,
        config,
        credentials.email,
        credentials.password,
        lifetime.signal,
      );
      requireProviderContinuation(lifetime.signal);
      const linked = await identityStore.linkToExistingUser(
        identityOnly(verified),
        actor.id,
      );
      requireProviderContinuation(lifetime.signal);
      if (linked.userId !== actor.id || linked.openId !== actor.openId) {
        throw new EmailIdentityLinkRequiredError();
      }
      const sessionToken = await issueOwnSession(
        sdkServer,
        linked,
        authenticatedAt,
        authOrder,
      );
      requireProviderContinuation(lifetime.signal);
      res.setHeader("Cache-Control", "no-store");
      if (credentials.client === "web") {
        setOwnBrowserSession(req, res, sessionToken);
        res.json({ success: true });
        return;
      }
      res.json({ success: true, sessionToken });
    } catch (error) {
      sendFailure(res, error);
    } finally {
      lifetime.dispose();
    }
  });
  for (const [route, providerPath, signup, returnPath] of [
    [
      EMAIL_AUTH_ROUTES.resendConfirmation,
      "/auth/v1/resend",
      true,
      EMAIL_AUTH_RETURN_PATHS.confirmed,
    ],
    [
      EMAIL_AUTH_ROUTES.requestPasswordReset,
      "/auth/v1/recover",
      false,
      EMAIL_AUTH_RETURN_PATHS.reset,
    ],
  ] as const) {
    app.post(route, async (req, res) => {
      const lifetime = providerRequestLifetime(req, res);
      try {
        const config = configuredEmailAuth(environment);
        if (!config) throw emailError("UNAVAILABLE");
        const body = parseDeliveryBody(req.body);
        enforceBrowserOrNativeRequest(req, body.client);
        if (
          !(await throttle.checkAndRecordAdmission(
            emailAdmissionKeys(req, body.email),
            now(),
          ))
        )
          throw emailError("RATE_LIMITED");
        await requestSupabaseDelivery(
          fetchImpl,
          config,
          providerRedirectPath(
            providerPath,
            emailRedirectOrigin(req, body.client, environment),
            returnPath,
          ),
          body.email,
          signup,
          lifetime.signal,
        );
        requireProviderContinuation(lifetime.signal);
        const result: EmailDeliveryRequestResult = {
          success: true,
          delivery: "requested",
        };
        res.setHeader("Cache-Control", "no-store");
        res.json(result);
      } catch (error) {
        sendFailure(res, error);
      } finally {
        lifetime.dispose();
      }
    });
  }

  app.post(EMAIL_AUTH_ROUTES.completePasswordReset, async (req, res) => {
    const lifetime = providerRequestLifetime(req, res);
    try {
      const config = configuredEmailAuth(environment);
      if (!config) throw emailError("UNAVAILABLE");
      const body = parseResetBody(req.body);
      enforceBrowserOrNativeRequest(req, body.client);
      if (
        !(await throttle.checkAndRecordAdmission(
          emailAdmissionKeys(req, body.accessToken),
          now(),
        ))
      )
        throw emailError("RATE_LIMITED");
      const verified = await validateResetToken(
        fetchImpl,
        config,
        body.accessToken,
        lifetime.signal,
      );
      const resetAccount = await identityStore.findLinkedUserBySubject(
        verified.subject,
      );
      const resetIntent = resetAccount
        ? await beginSecurityChange(resetAccount.openId)
        : null;
      await updateProviderPassword(
        fetchImpl,
        config,
        body.accessToken,
        body.password,
        lifetime.signal,
        true,
      );
      // The durable generation/intent was committed before provider mutation.
      // An ambiguous provider outcome leaves old sessions denied until trusted reconciliation.
      await logoutProviderGlobally(
        fetchImpl,
        config,
        body.accessToken,
        lifetime.signal,
      );
      try {
        await revokeUpdatedAccount(sdkServer, () =>
          Promise.resolve(resetAccount),
        );
      } finally {
        if (body.client === "web") clearAcceptedSessionCookies(req, res);
      }
      if (resetIntent) await settleSecurityChange(resetIntent);
      const result: PasswordUpdateResult = {
        success: true,
        signInRequired: true,
        sessionsRevoked: true,
      };
      if (!res.destroyed) {
        res.setHeader("Cache-Control", "no-store");
        res.json(result);
      }
    } catch (error) {
      sendFailure(res, error);
    } finally {
      lifetime.dispose();
    }
  });

  app.post(EMAIL_AUTH_ROUTES.changePassword, async (req, res) => {
    const lifetime = providerRequestLifetime(req, res);
    try {
      const config = configuredEmailAuth(environment);
      if (!config) throw emailError("UNAVAILABLE");
      const body = parseChangeBody(req.body);
      enforceBrowserOrNativeRequest(req, body.client);
      let actor: AuthenticatedActor;
      try {
        actor = await sdkServer.authenticateRequest(req);
      } catch (error) {
        if (isAuthInfrastructureError(error)) throw emailError("UNAVAILABLE");
        throw emailError("NOT_AUTHENTICATED");
      }
      if (!Number.isSafeInteger(actor.id) || actor.id < 1 || actor.isCron)
        throw emailError("NOT_AUTHENTICATED");
      if (
        !(await throttle.checkAndRecordAdmission(
          emailAdmissionKeys(req, `user:${actor.id}`),
          now(),
        ))
      )
        throw emailError("RATE_LIMITED");
      const subjects = await identityStore.listSubjectsForUser(actor.id);
      if (subjects.length === 0) throw emailError("EMAIL_NOT_LINKED");
      if (body.newPassword === body.currentPassword)
        throw emailError("SAME_PASSWORD");
      const verified = await authenticateSupabasePassword(
        fetchImpl,
        config,
        body.email,
        body.currentPassword,
        lifetime.signal,
      );
      if (!subjects.includes(verified.subject))
        throw emailError("INVALID_CREDENTIALS");
      const changeIntent = await beginSecurityChange(actor.openId);
      await updateProviderPassword(
        fetchImpl,
        config,
        verified.accessToken,
        body.newPassword,
        lifetime.signal,
        false,
      );
      await logoutProviderGlobally(
        fetchImpl,
        config,
        verified.accessToken,
        lifetime.signal,
      );
      try {
        await revokeUpdatedAccount(sdkServer, async () => ({
          userId: actor.id,
          openId: actor.openId,
        }));
      } finally {
        if (body.client === "web") clearAcceptedSessionCookies(req, res);
      }
      await settleSecurityChange(changeIntent);
      const result: PasswordUpdateResult = {
        success: true,
        signInRequired: true,
        sessionsRevoked: true,
      };
      if (!res.destroyed) {
        res.setHeader("Cache-Control", "no-store");
        res.json(result);
      }
    } catch (error) {
      sendFailure(res, error);
    } finally {
      lifetime.dispose();
    }
  });
}

export const emailAuthInternals = {
  configuredEmailAuth,
  enforceBrowserOrNativeRequest,
  normalizeEmail,
  passwordFrom,
  parseCredentialBody,
  authenticateSupabasePassword,
  requestSupabaseSignup,
  providerEmailAvailability,
  requestSupabaseDelivery,
  validateResetToken,
  updateProviderPassword,
  emailAdmissionKeys,
  throttleKey,
};

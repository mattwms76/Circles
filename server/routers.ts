import { clearAcceptedSessionCookies } from "./_core/cookies";
import { authorizeLogoutRequest } from "./_core/oauth";
import {
  EmailIdentityUnavailableError,
  emailIdentityStore,
} from "./_core/email-identity";
import { getEmailAuthStatus } from "./_core/email-auth";
import { sdk } from "./_core/sdk";
import { systemRouter } from "./_core/systemRouter";
import {
  protectedProcedure,
  publicProcedure,
  router,
  SERVICE_UNAVAILABLE_MESSAGE,
} from "./_core/trpc";
import { errorKind, logWarning } from "./log";
import { removeAllPushTokensForUser } from "./push-notifications";
import { TRPCError } from "@trpc/server";
import {
  EMAIL_AUTH_SESSION_LIFETIME_HOURS,
  type AccountSecurityStatus,
  type LogoutAllResult,
} from "../shared/email-auth-contract";
import { socialRouter } from "./social-router";
import { liveRouter } from "./live-router";
import { onboardingRouter } from "./onboarding-router";
import { circleHomeRouter } from "./circle-home-router";
import { activityRouter } from "./activity-router";
import { moderationRouter } from "./moderation-router";
import { pushRouter } from "./push-router";
import { platformRouter } from "./platform-router";
import { storiesRouter } from "./stories-router";
import { safetyRouter } from "./safety-router";
import { accountRouter } from "./account-router";

export const appRouter = router({
  stories: storiesRouter,
  platform: platformRouter,
  moderation: moderationRouter,
  push: pushRouter,
  activity: activityRouter,
  circleHome: circleHomeRouter,
  onboarding: onboardingRouter,
  social: socialRouter,
  live: liveRouter,
  safety: safetyRouter,
  account: accountRouter,
  // if you need to use socket.io, read and register route in server/_core/index.ts, all api should start with '/api/' so that the gateway can route correctly
  system: systemRouter,
  auth: router({
    me: publicProcedure.query((opts) => {
      // "Could not check" must not look like "signed out": the client keeps its error
      // state (and the person signed in) instead of dropping to the guest experience.
      if (!opts.ctx.user && opts.ctx.authUnavailable) {
        throw new TRPCError({
          code: "SERVICE_UNAVAILABLE",
          message: SERVICE_UNAVAILABLE_MESSAGE,
        });
      }
      return opts.ctx.user;
    }),
    logout: publicProcedure.mutation(async ({ ctx }) => {
      try {
        try {
          await authorizeLogoutRequest(ctx.req);
        } catch {
          throw new TRPCError({
            code: "FORBIDDEN",
            message: "Logout request was not accepted",
          });
        }
        await sdk.revokeRequestSessions(ctx.req);
        return {
          success: true,
        } as const;
      } finally {
        // Browser authority is removed even when persistent revocation fails;
        // the thrown failure prevents a false successful logout response.
        clearAcceptedSessionCookies(ctx.req, ctx.res);
      }
    }),
    security: protectedProcedure.query(
      async ({ ctx }): Promise<AccountSecurityStatus> => {
        // The identity store is optional while email sign-in is disabled or not
        // ready (for example before the circles_identity migration is applied).
        // Settle the lookup so that case degrades only the email details instead
        // of failing the whole query.
        const [status, lookup] = await Promise.all([
          getEmailAuthStatus(),
          emailIdentityStore.listSubjectsForUser(ctx.user.id).then(
            (subjects) => ({ ok: true as const, subjects }),
            (error: unknown) => ({ ok: false as const, error }),
          ),
        ]);
        if (
          !lookup.ok &&
          // A ready integration must never report "not linked" from a failed
          // lookup, and unexpected errors are never hidden.
          (status.ready ||
            !(lookup.error instanceof EmailIdentityUnavailableError))
        )
          throw lookup.error;
        const linked = lookup.ok && lookup.subjects.length > 0;
        return {
          emailAuthAvailable: status.ready,
          emailSignInLinked: linked,
          accountEmail: ctx.user.email ?? null,
          canChangePassword: status.ready && linked,
          sessionLifetimeHours: EMAIL_AUTH_SESSION_LIFETIME_HOURS,
        };
      },
    ),
    logoutAll: protectedProcedure.mutation(
      async ({ ctx }): Promise<LogoutAllResult> => {
        try {
          try {
            await authorizeLogoutRequest(ctx.req);
          } catch {
            throw new TRPCError({
              code: "FORBIDDEN",
              message: "Logout request was not accepted",
            });
          }
          // Signing out everywhere also stops alerts reaching the person's devices. Token
          // removal runs first (the account is still identifiable) but is best-effort and
          // logged: it must never stand between the person and session revocation.
          try {
            await removeAllPushTokensForUser(ctx.user.id);
          } catch (error) {
            logWarning("auth.logout_all_push_cleanup_failed", {
              kind: errorKind(error),
            });
          }
          await sdk.revokeAllSessions(ctx.user.openId);
          return { success: true };
        } finally {
          clearAcceptedSessionCookies(ctx.req, ctx.res);
        }
      },
    ),
  }),
});

export type AppRouter = typeof appRouter;

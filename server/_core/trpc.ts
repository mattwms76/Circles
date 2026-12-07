import { NOT_ADMIN_ERR_MSG, UNAUTHED_ERR_MSG } from "../../shared/const.js";
import { initTRPC, TRPCError } from "@trpc/server";
import superjson from "superjson";
import { ApiErrorReasonCause } from "../api-error";
import { DatabaseUnavailableError } from "../db-errors";
import type { TrpcContext } from "./context";

const UNEXPECTED_ERROR_MESSAGE = "The service is temporarily unavailable.";

const t = initTRPC.context<TrpcContext>().create({
  transformer: superjson,
  errorFormatter({ shape, error }) {
    // Explicit TRPC business/validation errors remain actionable. Everything that tRPC classified
    // as internal is an operational boundary and must not serialize upstream, driver, or storage
    // detail to an authenticated client.
    const reason =
      error.cause instanceof ApiErrorReasonCause
        ? error.cause.reason
        : undefined;
    if (error.code !== "INTERNAL_SERVER_ERROR")
      return { ...shape, data: { ...shape.data, reason } };
    return {
      ...shape,
      message: UNEXPECTED_ERROR_MESSAGE,
      data: {
        ...shape.data,
        reason: undefined,
        stack: undefined,
      },
    };
  },
});

export const router = t.router;

export const SERVICE_UNAVAILABLE_MESSAGE =
  "Circles is temporarily unavailable. Please try again in a moment.";

/**
 * The single place a "database unavailable" failure becomes an HTTP 503. Services throw
 * the typed DatabaseUnavailableError (see `requireDb`) and never invent their own wording
 * or status for it.
 */
const databaseFailureToUnavailable = t.middleware(async (opts) => {
  const result = await opts.next();
  if (
    !result.ok &&
    (result.error.cause instanceof DatabaseUnavailableError ||
      result.error.cause?.name === "AuthInfrastructureError")
  ) {
    throw new TRPCError({
      code: "SERVICE_UNAVAILABLE",
      message: SERVICE_UNAVAILABLE_MESSAGE,
      cause: result.error.cause,
    });
  }
  return result;
});

const baseProcedure = t.procedure.use(databaseFailureToUnavailable);
export const publicProcedure = baseProcedure;

const requireUser = t.middleware(async (opts) => {
  const { ctx, next } = opts;

  if (!ctx.user) {
    if (ctx.authUnavailable) {
      // Sign-in could not be checked: fail closed, but do not claim the person is signed out.
      throw new TRPCError({
        code: "SERVICE_UNAVAILABLE",
        message: SERVICE_UNAVAILABLE_MESSAGE,
      });
    }
    throw new TRPCError({ code: "UNAUTHORIZED", message: UNAUTHED_ERR_MSG });
  }
  // Platform cron callbacks authenticate as a synthetic actor (id -1). They are
  // not a user: without this gate every protected procedure admitted them as
  // user id -1. No procedure consumes cron sessions, so reject them here.
  if (ctx.user.isCron) {
    throw new TRPCError({ code: "UNAUTHORIZED", message: UNAUTHED_ERR_MSG });
  }

  return next({
    ctx: {
      ...ctx,
      user: ctx.user,
    },
  });
});

export const protectedProcedure = baseProcedure.use(requireUser);

export const adminProcedure = baseProcedure.use(
  t.middleware(async (opts) => {
    const { ctx, next } = opts;

    if (!ctx.user && ctx.authUnavailable) {
      throw new TRPCError({
        code: "SERVICE_UNAVAILABLE",
        message: SERVICE_UNAVAILABLE_MESSAGE,
      });
    }
    if (!ctx.user || ctx.user.role !== "admin" || ctx.user.isCron) {
      throw new TRPCError({ code: "FORBIDDEN", message: NOT_ADMIN_ERR_MSG });
    }

    return next({
      ctx: {
        ...ctx,
        user: ctx.user,
      },
    });
  }),
);

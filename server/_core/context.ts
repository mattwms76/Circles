import type { CreateExpressContextOptions } from "@trpc/server/adapters/express";
import type { AuthenticatedUser } from "./sdk";
import type { User } from "../../drizzle/schema";
import { logWarning, errorKind } from "../log";
import { isAuthInfrastructureError } from "./auth-errors";
import { sdk } from "./sdk";

export type TrpcContext = {
  req: CreateExpressContextOptions["req"];
  res: CreateExpressContextOptions["res"];
  user: AuthenticatedUser | null;
  /**
   * True when the session/identity infrastructure (database) failed while authenticating.
   * That is NOT "not signed in": protected procedures answer 503 instead of 401 so clients
   * keep the person signed in and retry, and nothing silently falls back to anonymous.
   */
  authUnavailable?: boolean;
};

export async function createContext(
  opts: CreateExpressContextOptions,
): Promise<TrpcContext> {
  let user: AuthenticatedUser | null = null;
  let authUnavailable = false;

  try {
    user = await sdk.authenticateRequest(opts.req);
  } catch (error) {
    // An invalid or expired session simply means "not signed in" (public procedures stay
    // usable). An infrastructure failure is remembered so protected procedures fail closed
    // with a 503 rather than reporting the caller as signed out.
    user = null;
    if (isAuthInfrastructureError(error)) {
      authUnavailable = true;
      logWarning("auth.infrastructure_unavailable", { kind: errorKind(error) });
    }
  }

  return {
    req: opts.req,
    res: opts.res,
    user,
    authUnavailable,
  };
}

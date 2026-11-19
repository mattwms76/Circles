import { TRPCError } from "@trpc/server";

/**
 * The single way request-path server code rejects a call. Replaces the former mix of
 * `socialError(...)` and inline `throw new TRPCError({ code, message })`. Errors that must carry
 * a `cause`, or that are not request failures (startup/config validation), are the only
 * exceptions.
 */
export function apiError(code: TRPCError["code"], message: string): never {
  throw new TRPCError({ code, message });
}

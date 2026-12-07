import { TRPCError } from "@trpc/server";
import type { ApiErrorReason } from "../shared/error-reasons";

/** Carries a stable client-facing reason on a TRPCError until the error formatter reads it. */
export class ApiErrorReasonCause extends Error {
  constructor(readonly reason: ApiErrorReason) {
    super(reason);
    this.name = "ApiErrorReasonCause";
  }
}

/**
 * The single way request-path server code rejects a call. Replaces the former mix of
 * `socialError(...)` and inline `throw new TRPCError({ code, message })`. Errors that must carry
 * a `cause`, or that are not request failures (startup/config validation), are the only
 * exceptions.
 */
export function apiError(
  code: TRPCError["code"],
  message: string,
  reason?: ApiErrorReason,
): never {
  throw new TRPCError({
    code,
    message,
    ...(reason ? { cause: new ApiErrorReasonCause(reason) } : {}),
  });
}

/**
 * The host of a stream. Stream history outlives a deleted host account (the column is cleared), and
 * such a stream is gone for everyone.
 */
export function liveHostId(stream: { hostId: number | null }): number {
  if (stream.hostId === null) apiError("NOT_FOUND", "Live stream not found.");
  return stream.hostId;
}

/** Rejects a request whose client-cached viewerScope no longer matches the signed-in session. */
export function assertViewerScope(
  viewerId: number,
  viewerScope: unknown,
): void {
  if (viewerScope !== viewerId) {
    apiError("CONFLICT", "Account changed. Please try again.");
  }
}

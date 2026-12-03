/**
 * Pluggable client error and crash reporter.
 *
 * Captures sanitized UI boundary crashes and unhandled client errors without retaining user
 * identifiers, tokens, or message bodies. An external crash reporter (such as Sentry) can be
 * attached at startup via `setClientErrorReporter`.
 */

export type ClientErrorReport = {
  errorName: string;
  boundary: string;
  fatal: boolean;
  at: string;
};

export type ClientErrorReporter = (
  report: ClientErrorReport,
  rawError: unknown,
) => void;

const MAX_RECENT_CLIENT_ERRORS = 20;
const recentErrors: ClientErrorReport[] = [];
let externalReporter: ClientErrorReporter | null = null;

function sanitizeErrorName(error: unknown): string {
  if (error instanceof Error && typeof error.name === "string" && error.name) {
    return error.name.slice(0, 64);
  }
  return typeof error;
}

export function setClientErrorReporter(
  reporter: ClientErrorReporter | null,
): void {
  externalReporter = reporter;
}

export function reportClientError(
  error: unknown,
  context: { boundary?: string; fatal?: boolean } = {},
): ClientErrorReport {
  const report: ClientErrorReport = {
    errorName: sanitizeErrorName(error),
    boundary: (context.boundary || "unknown").slice(0, 64),
    fatal: Boolean(context.fatal),
    at: new Date().toISOString(),
  };
  recentErrors.push(report);
  if (recentErrors.length > MAX_RECENT_CLIENT_ERRORS) {
    recentErrors.splice(0, recentErrors.length - MAX_RECENT_CLIENT_ERRORS);
  }
  try {
    externalReporter?.(report, error);
  } catch {
    // Reporting must never throw inside an error boundary.
  }
  return report;
}

export function getRecentClientErrors(): readonly ClientErrorReport[] {
  return [...recentErrors];
}

export function clearRecentClientErrors(): void {
  recentErrors.length = 0;
}

/**
 * Creates a non-blocking HTTPS client crash reporter that posts sanitized `ClientErrorReport`
 * objects (never raw error messages, user IDs, or tokens) to a collector endpoint.
 */
export function createHttpClientErrorReporter(
  endpointUrl: string,
  fetchImpl: typeof fetch = fetch,
): ClientErrorReporter {
  const parsed = new URL(endpointUrl);
  if (parsed.protocol !== "https:") {
    throw new Error("Client error collector must use https:");
  }
  return (report) => {
    void fetchImpl(parsed.toString(), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(report),
    }).catch(() => undefined);
  };
}

/**
 * Minimal structured server logging.
 *
 * One JSON line per event on stderr. Only a fixed event name and primitive fields are
 * accepted, and nothing here ever receives a token, message body, credential or connection
 * string: callers pass categories (an error class name, an HTTP status, a count), never raw
 * error messages. That keeps logs useful for operations without becoming a privacy leak.
 */

type LogFields = Record<string, string | number | boolean | null>;

export type ServerErrorReporter = (event: string, fields?: LogFields) => void;

let errorReporter: ServerErrorReporter | null = null;

/** Registers an external error sink (for example Sentry or Datadog) for server error events. */
export function setServerErrorReporter(
  reporter: ServerErrorReporter | null,
): void {
  errorReporter = reporter;
}

function emit(
  level: "info" | "warn" | "error",
  event: string,
  fields?: LogFields,
) {
  try {
    const line = JSON.stringify({
      level,
      event,
      at: new Date().toISOString(),
      ...fields,
    });
    if (level === "error") {
      console.error(line);
      errorReporter?.(event, fields);
    } else if (level === "warn") {
      console.warn(line);
    } else {
      process.stdout.write(`${line}\n`);
    }
  } catch {
    // Logging must never become the reason a request fails.
  }
}

export function logWarning(event: string, fields?: LogFields): void {
  emit("warn", event, fields);
}

export function logError(event: string, fields?: LogFields): void {
  emit("error", event, fields);
}

/** Safe category for an unknown thrown value: its class name only, never its message. */
export function errorKind(error: unknown): string {
  if (error instanceof Error) {
    const code = (error as { code?: unknown }).code;
    return typeof code === "string" && /^[A-Za-z0-9_]{1,40}$/.test(code)
      ? `${error.name}:${code}`
      : error.name;
  }
  return typeof error;
}

export function logInfo(event: string, fields?: LogFields): void {
  emit("info", event, fields);
}

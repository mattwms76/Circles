/**
 * Minimal structured server logging.
 *
 * One JSON line per event on stderr. Only a fixed event name and primitive fields are
 * accepted, and nothing here ever receives a token, message body, credential or connection
 * string: callers pass categories (an error class name, an HTTP status, a count), never raw
 * error messages. That keeps logs useful for operations without becoming a privacy leak.
 */

export type LogFields = Record<string, string | number | boolean | null>;

function emit(level: "warn" | "error", event: string, fields?: LogFields) {
  try {
    const line = JSON.stringify({
      level,
      event,
      at: new Date().toISOString(),
      ...fields,
    });
    if (level === "error") console.error(line);
    else console.warn(line);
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

const databaseShutdownHooks = new Set<() => Promise<void> | void>();

/** Register long-lived users of the database pool for graceful teardown. */
export function registerDatabaseShutdownHook(
  hook: () => Promise<void> | void,
): () => void {
  databaseShutdownHooks.add(hook);
  return () => databaseShutdownHooks.delete(hook);
}

/** Run each consumer hook independently; one failure must not block pool shutdown. */
export async function runDatabaseShutdownHooks(): Promise<void> {
  for (const hook of [...databaseShutdownHooks]) {
    try {
      await hook();
    } catch {
      // The caller still owns pool teardown if a long-lived consumer fails to stop.
    }
  }
}

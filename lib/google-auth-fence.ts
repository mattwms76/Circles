const invalidators = new Set<() => Promise<void>>();
/** Client adapters register their owned cancellation/drain once when loaded. */
export function registerGoogleAuthInvalidator(
  invalidate: () => Promise<void>,
): () => void {
  invalidators.add(invalidate);
  return () => invalidators.delete(invalidate);
}
/** Calls each invalidator synchronously before waiting for storage/provider continuations. */
export async function invalidateGoogleAuthWork(): Promise<void> {
  const work = [...invalidators].map((invalidate) => invalidate());
  await Promise.all(work);
}

import {
  WRITE_OPERATION_ID,
  type WriteKind,
  type WriteReceipt,
} from "../shared/write-operations";
/** Actor/mount owner creates one tracker; it never survives an account boundary. */
export function createWriteAttemptTracker<T>(
  kind: WriteKind,
  canonicalize: (payload: T) => T,
) {
  let attempt: { operationId: string; payload: T } | null = null;
  let unsettled = false;
  return {
    prepare(payload: T, createId: () => string) {
      const canonical = canonicalize(payload);
      if (
        attempt &&
        JSON.stringify(attempt.payload) === JSON.stringify(canonical)
      )
        return attempt;
      if (unsettled)
        throw new Error(
          "Reconcile the original operation before changing the draft",
        );
      const operationId = createId();
      if (!WRITE_OPERATION_ID.test(operationId))
        throw new Error("Secure operation identity is unavailable");
      attempt = { operationId, payload: canonical };
      return attempt;
    },
    markSubmitted() {
      if (!attempt) throw new Error("No operation was prepared");
      unsettled = true;
    },
    isUnsettled: () => unsettled,
    current: () => attempt,
    /** Absence never settles an ambiguous/concurrent send; keep the same ID and immutable payload. */
    settle(receipt: WriteReceipt) {
      if (
        !attempt ||
        receipt.kind !== kind ||
        receipt.operationId !== attempt.operationId
      )
        return false;
      if (receipt.status === "absent") return false;
      if (
        receipt.status === "committed"
          ? !Number.isSafeInteger(receipt.entityId) ||
            Number(receipt.entityId) <= 0
          : receipt.entityId !== null
      )
        return false;
      unsettled = false;
      return true;
    },
    /** Explicit discard/account eviction, not a claim of remote cancellation. */
    clear() {
      attempt = null;
      unsettled = false;
    },
  };
}

import { WRITE_OPERATION_ID } from "../shared/write-operations";
/** Native resolves the .native adapter; browser requires Web Crypto, never a time/counter fallback. */
export function createSecureWriteOperationId(): string {
  const id = globalThis.crypto?.randomUUID?.();
  if (!id || !WRITE_OPERATION_ID.test(id))
    throw new Error("Secure write operation IDs are unavailable");
  return id;
}

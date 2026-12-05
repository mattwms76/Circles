import { randomUUID } from "expo-crypto";
import { WRITE_OPERATION_ID } from "../shared/write-operations";
/** Uses ExpoCrypto.randomUUID directly, not getRandomBytes' development fallback. */
export function createSecureWriteOperationId(): string {
  const id = randomUUID();
  if (!WRITE_OPERATION_ID.test(id))
    throw new Error("Secure write operation IDs are unavailable");
  return id;
}

import { useSyncExternalStore } from "react";
import { credentialAdmission } from "../lib/credential-admission";

const snapshot = () => credentialAdmission.getSnapshot().generation;
/** Credential transitions synchronously detach mounted live work, including A → B → A. */
export function useLiveCredentialGeneration(): number {
  return useSyncExternalStore(
    credentialAdmission.subscribe,
    snapshot,
    snapshot,
  );
}

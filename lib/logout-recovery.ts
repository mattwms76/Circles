/** Stored only in native SecureStore, never web localStorage or normal headers. */
export type ProtectedLogoutRecoveryRecord = {
  version: 2;
  credential: string | null;
  remoteConfirmed: boolean;
};

export function parseProtectedLogoutRecoveryRecord(
  value: string,
): ProtectedLogoutRecoveryRecord | null {
  if (value.length > 24_000) return null;
  try {
    const record = JSON.parse(value);
    if (
      record?.version !== 2 ||
      typeof record.remoteConfirmed !== "boolean" ||
      (record.credential !== null &&
        (typeof record.credential !== "string" ||
          record.credential.length === 0 ||
          record.credential.length > 16_384)) ||
      (record.remoteConfirmed && record.credential !== null)
    )
      return null;
    return record;
  } catch {
    return null;
  }
}

function decodedPayload(token: string): Record<string, unknown> | null {
  if (token.length > 16_384) return null;
  try {
    const parts = token.split(".");
    if (parts.length !== 3 || parts.some((part) => !part)) return null;
    const payload = JSON.parse(
      atob(parts[1]!.replace(/-/g, "+").replace(/_/g, "/")),
    );
    return payload && typeof payload === "object" && !Array.isArray(payload)
      ? payload
      : null;
  } catch {
    return null;
  }
}

/**
 * Decoding confers no trust: only the logout endpoint verifies the signature.
 * Never substitute an original application JWT for a narrow recovery proof.
 * Legacy clients must obtain received revocation confirmation before purge;
 * offline failure keeps their ordinary bearer in its original, fenced store.
 */
export function logoutCredentialFromSession(token: string): string | null {
  const payload = decodedPayload(token);
  if (payload?.tokenUse === "logout-only") return token;
  const nested = payload?.logoutCredential;
  return typeof nested === "string" &&
    decodedPayload(nested)?.tokenUse === "logout-only"
    ? nested
    : null;
}

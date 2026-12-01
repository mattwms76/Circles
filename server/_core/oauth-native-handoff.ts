import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  randomBytes,
} from "node:crypto";
import { ENV } from "./env";

export const NATIVE_OAUTH_HANDOFF_TTL_MS = 2 * 60 * 1000;
export const MAX_NATIVE_OAUTH_HANDOFF_LENGTH = 8_192;
const HANDOFF_DOMAIN = "circles.oauth.native-handoff.v1";
const IV_BYTES = 12;
const TAG_BYTES = 16;

export type NativeOAuthHandoffSession = {
  sessionToken: string;
  userId: number;
  openId: string;
};

type HandoffPayload = NativeOAuthHandoffSession & {
  v: 1;
  issuedAt: number;
  expiresAt: number;
};

function handoffKey(flowTokenFingerprint: string): Buffer {
  if (!ENV.cookieSecret || !/^[0-9a-f]{64}$/.test(flowTokenFingerprint)) {
    throw new Error("OAuth handoff is unavailable");
  }
  // A fingerprint alone cannot decrypt a ticket: the server secret is also
  // required. Domain separation keeps this key distinct from cookie/JWT keys.
  return createHmac("sha256", ENV.cookieSecret)
    .update(`${HANDOFF_DOMAIN}.key\0`, "utf8")
    .update(flowTokenFingerprint, "ascii")
    .digest();
}

function validPayload(value: unknown, now: number): value is HandoffPayload {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const payload = value as Record<string, unknown>;
  return (
    payload.v === 1 &&
    typeof payload.sessionToken === "string" &&
    payload.sessionToken.length > 0 &&
    payload.sessionToken.length <= 4_096 &&
    !/\s/.test(payload.sessionToken) &&
    typeof payload.userId === "number" &&
    Number.isSafeInteger(payload.userId) &&
    payload.userId > 0 &&
    typeof payload.openId === "string" &&
    payload.openId.length > 0 &&
    payload.openId.length <= 64 &&
    typeof payload.issuedAt === "number" &&
    Number.isSafeInteger(payload.issuedAt) &&
    payload.issuedAt > 0 &&
    payload.issuedAt <= now &&
    typeof payload.expiresAt === "number" &&
    Number.isSafeInteger(payload.expiresAt) &&
    payload.expiresAt > now &&
    payload.expiresAt > payload.issuedAt &&
    payload.expiresAt - payload.issuedAt <= NATIVE_OAUTH_HANDOFF_TTL_MS
  );
}

/** Only this opaque ciphertext may travel through the fixed custom scheme. */
export function createNativeOAuthHandoff(
  session: NativeOAuthHandoffSession,
  flowTokenFingerprint: string,
  now = Date.now(),
): string {
  const payload: HandoffPayload = {
    ...session,
    v: 1,
    issuedAt: now,
    expiresAt: now + NATIVE_OAUTH_HANDOFF_TTL_MS,
  };
  if (!validPayload(payload, now)) throw new Error("Invalid OAuth handoff");
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv(
    "aes-256-gcm",
    handoffKey(flowTokenFingerprint),
    iv,
  );
  cipher.setAAD(Buffer.from(HANDOFF_DOMAIN, "utf8"));
  const ciphertext = Buffer.concat([
    cipher.update(JSON.stringify(payload), "utf8"),
    cipher.final(),
  ]);
  const ticket = `v1.${Buffer.concat([iv, cipher.getAuthTag(), ciphertext]).toString("base64url")}`;
  if (ticket.length > MAX_NATIVE_OAUTH_HANDOFF_LENGTH) {
    throw new Error("Invalid OAuth handoff");
  }
  return ticket;
}

/** Invalid, expired, or differently flow-bound tickets are indistinguishable. */
export function readNativeOAuthHandoff(
  ticket: unknown,
  flowTokenFingerprint: string,
  now = Date.now(),
): NativeOAuthHandoffSession | null {
  if (
    typeof ticket !== "string" ||
    ticket.length > MAX_NATIVE_OAUTH_HANDOFF_LENGTH ||
    !/^v1\.[A-Za-z0-9_-]+$/.test(ticket)
  )
    return null;
  try {
    const encoded = ticket.slice(3);
    const bytes = Buffer.from(encoded, "base64url");
    if (
      bytes.toString("base64url") !== encoded ||
      bytes.length <= IV_BYTES + TAG_BYTES
    )
      return null;
    const decipher = createDecipheriv(
      "aes-256-gcm",
      handoffKey(flowTokenFingerprint),
      bytes.subarray(0, IV_BYTES),
    );
    decipher.setAuthTag(bytes.subarray(IV_BYTES, IV_BYTES + TAG_BYTES));
    decipher.setAAD(Buffer.from(HANDOFF_DOMAIN, "utf8"));
    const plaintext = Buffer.concat([
      decipher.update(bytes.subarray(IV_BYTES + TAG_BYTES)),
      decipher.final(),
    ]);
    const payload: unknown = JSON.parse(plaintext.toString("utf8"));
    if (!validPayload(payload, now)) return null;
    return {
      sessionToken: payload.sessionToken,
      userId: payload.userId,
      openId: payload.openId,
    };
  } catch {
    return null;
  }
}

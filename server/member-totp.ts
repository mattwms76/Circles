/**
 * Opt-in TOTP for Circles member accounts (migration 0075). Probes for the table and refuses
 * enroll/verify/disable until it exists. Secrets stay server-side; only the enrollment response
 * ever returns the base32 secret.
 */
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { eq, sql } from "drizzle-orm";

import { memberTotp } from "../drizzle/member-totp-schema";
import {
  MEMBER_TOTP_DIGITS,
  MEMBER_TOTP_ISSUER,
  MEMBER_TOTP_PERIOD_SECONDS,
  MEMBER_TOTP_WINDOW,
  type MemberTotpEnrollment,
  type MemberTotpStatus,
} from "../shared/member-totp";
import { apiError } from "./api-error";
import type { CirclesDatabase, CirclesTransaction } from "./db";
import { consumeRateLimit } from "./rate-limit";
import { requireDb } from "./require-db";

type TotpDatabase = CirclesDatabase | CirclesTransaction;

const MISSING_SCHEMA_RECHECK_MS = 60_000;
const MEMBER_TOTP_ATTEMPT_LIMIT = 5;
const MEMBER_TOTP_ATTEMPT_WINDOW_MS = 15 * 60 * 1000;
let readyProbe: { ready: boolean; checkedAt: number } | null = null;

export function resetMemberTotpSchemaProbe(): void {
  readyProbe = null;
}

/**
 * Enrollment stays opt-in behind CIRCLES_MEMBER_TOTP_ENABLED=true until sign-in step-up challenges
 * are wired, so accounts are never shown an active 2FA badge without sign-in enforcement.
 */
export function memberTotpFeatureEnabled(
  env: Record<string, string | undefined> = process.env,
): boolean {
  return env.CIRCLES_MEMBER_TOTP_ENABLED === "true";
}

async function enforceMemberTotpRateLimit(userId: number): Promise<void> {
  const decision = await consumeRateLimit({
    scope: "member-totp-verify",
    key: String(userId),
    limit: MEMBER_TOTP_ATTEMPT_LIMIT,
    windowMs: MEMBER_TOTP_ATTEMPT_WINDOW_MS,
  });
  if (!decision.allowed) {
    apiError(
      "TOO_MANY_REQUESTS",
      "Too many verification attempts. Please wait before trying again.",
    );
  }
}

export async function memberTotpReady(db: TotpDatabase): Promise<boolean> {
  const now = Date.now();
  if (readyProbe?.ready) return true;
  if (readyProbe && now - readyProbe.checkedAt < MISSING_SCHEMA_RECHECK_MS)
    return false;
  const result = await db.execute<{ ready: boolean }>(sql`
    select pg_catalog.to_regclass('circles_app."memberTotp"') is not null as ready
  `);
  const ready = result.rows[0]?.ready === true;
  readyProbe = { ready, checkedAt: now };
  return ready;
}

const NOT_AVAILABLE = "Two-factor authentication is not available yet";
const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export function generateTotpSecret(bytes = 20): string {
  const raw = randomBytes(bytes);
  let bits = 0;
  let value = 0;
  let output = "";
  for (const byte of raw) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  return output;
}

function decodeBase32(secret: string): Buffer {
  const cleaned = secret.replace(/=+$/g, "").toUpperCase();
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (const char of cleaned) {
    const idx = BASE32_ALPHABET.indexOf(char);
    if (idx < 0) throw new Error("Invalid base32");
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

function hotp(secret: Buffer, counter: number): string {
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64BE(BigInt(counter));
  const digest = createHmac("sha1", secret).update(buf).digest();
  const offset = digest[digest.length - 1]! & 0xf;
  const code =
    ((digest[offset]! & 0x7f) << 24) |
    ((digest[offset + 1]! & 0xff) << 16) |
    ((digest[offset + 2]! & 0xff) << 8) |
    (digest[offset + 3]! & 0xff);
  return String(code % 10 ** MEMBER_TOTP_DIGITS).padStart(
    MEMBER_TOTP_DIGITS,
    "0",
  );
}

/** Verifies a 6-digit code against the secret within ±MEMBER_TOTP_WINDOW steps. */
export function verifyTotpCode(
  secret: string,
  code: string,
  atMs: number = Date.now(),
): boolean {
  if (!/^\d{6}$/.test(code)) return false;
  let key: Buffer;
  try {
    key = decodeBase32(secret);
  } catch {
    return false;
  }
  const step = Math.floor(atMs / 1000 / MEMBER_TOTP_PERIOD_SECONDS);
  const expected = Buffer.from(code);
  for (let drift = -MEMBER_TOTP_WINDOW; drift <= MEMBER_TOTP_WINDOW; drift++) {
    const candidate = Buffer.from(hotp(key, step + drift));
    if (
      candidate.length === expected.length &&
      timingSafeEqual(candidate, expected)
    ) {
      return true;
    }
  }
  return false;
}

export function otpauthUrl(secret: string, accountLabel: string): string {
  const label = encodeURIComponent(`${MEMBER_TOTP_ISSUER}:${accountLabel}`);
  const params = new URLSearchParams({
    secret,
    issuer: MEMBER_TOTP_ISSUER,
    algorithm: "SHA1",
    digits: String(MEMBER_TOTP_DIGITS),
    period: String(MEMBER_TOTP_PERIOD_SECONDS),
  });
  return `otpauth://totp/${label}?${params.toString()}`;
}

export async function getMemberTotpStatus(
  userId: number,
): Promise<MemberTotpStatus> {
  if (!memberTotpFeatureEnabled()) return { enabled: false, pending: false };
  const db = await requireDb();
  if (!(await memberTotpReady(db))) return { enabled: false, pending: false };
  const rows = await db
    .select({
      verifiedAt: memberTotp.verifiedAt,
    })
    .from(memberTotp)
    .where(eq(memberTotp.userId, userId))
    .limit(1);
  const row = rows[0];
  if (!row) return { enabled: false, pending: false };
  return {
    enabled: row.verifiedAt != null,
    pending: row.verifiedAt == null,
  };
}

export async function beginMemberTotpEnrollment(
  userId: number,
  accountLabel: string,
): Promise<MemberTotpEnrollment> {
  if (!memberTotpFeatureEnabled()) {
    apiError("PRECONDITION_FAILED", NOT_AVAILABLE);
  }
  const db = await requireDb();
  return db.transaction(async (tx) => {
    if (!(await memberTotpReady(tx))) {
      apiError("PRECONDITION_FAILED", NOT_AVAILABLE);
    }
    const existing = await tx
      .select()
      .from(memberTotp)
      .where(eq(memberTotp.userId, userId))
      .limit(1)
      .for("update");
    if (existing[0]?.verifiedAt) {
      apiError(
        "CONFLICT",
        "Two-factor authentication is already enabled. Disable it first to replace the authenticator.",
      );
    }
    const secret = generateTotpSecret();
    const now = new Date();
    if (existing[0]) {
      await tx
        .update(memberTotp)
        .set({ secret, verifiedAt: null, updatedAt: now })
        .where(eq(memberTotp.userId, userId));
    } else {
      await tx.insert(memberTotp).values({
        userId,
        secret,
        verifiedAt: null,
        createdAt: now,
        updatedAt: now,
      });
    }
    return { secret, otpauthUrl: otpauthUrl(secret, accountLabel) };
  });
}

export async function verifyMemberTotpEnrollment(
  userId: number,
  code: string,
): Promise<MemberTotpStatus> {
  if (!memberTotpFeatureEnabled()) {
    apiError("PRECONDITION_FAILED", NOT_AVAILABLE);
  }
  await enforceMemberTotpRateLimit(userId);
  const db = await requireDb();
  return db.transaction(async (tx) => {
    if (!(await memberTotpReady(tx))) {
      apiError("PRECONDITION_FAILED", NOT_AVAILABLE);
    }
    const rows = await tx
      .select()
      .from(memberTotp)
      .where(eq(memberTotp.userId, userId))
      .limit(1)
      .for("update");
    const row = rows[0];
    if (!row) apiError("BAD_REQUEST", "Start enrollment before verifying");
    if (row.verifiedAt) {
      return { enabled: true, pending: false };
    }
    if (!verifyTotpCode(row.secret, code.trim())) {
      apiError("BAD_REQUEST", "That code was not accepted. Try again.");
    }
    await tx
      .update(memberTotp)
      .set({ verifiedAt: new Date(), updatedAt: new Date() })
      .where(eq(memberTotp.userId, userId));
    return { enabled: true, pending: false };
  });
}

export async function disableMemberTotp(
  userId: number,
  code: string,
): Promise<MemberTotpStatus> {
  if (!memberTotpFeatureEnabled()) {
    apiError("PRECONDITION_FAILED", NOT_AVAILABLE);
  }
  await enforceMemberTotpRateLimit(userId);
  const db = await requireDb();
  return db.transaction(async (tx) => {
    if (!(await memberTotpReady(tx))) {
      apiError("PRECONDITION_FAILED", NOT_AVAILABLE);
    }
    const rows = await tx
      .select()
      .from(memberTotp)
      .where(eq(memberTotp.userId, userId))
      .limit(1)
      .for("update");
    const row = rows[0];
    if (!row) return { enabled: false, pending: false };
    if (row.verifiedAt && !verifyTotpCode(row.secret, code.trim())) {
      apiError("BAD_REQUEST", "That code was not accepted. Try again.");
    }
    await tx.delete(memberTotp).where(eq(memberTotp.userId, userId));
    return { enabled: false, pending: false };
  });
}

/** For sign-in step-up once wired: returns whether a verified factor exists. */
export async function memberHasVerifiedTotp(userId: number): Promise<boolean> {
  const status = await getMemberTotpStatus(userId);
  return status.enabled;
}

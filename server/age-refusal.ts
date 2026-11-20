import { createHash } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { users } from "../drizzle/schema";
import { userAgeRecords } from "../drizzle/safety-schema";
import type { CirclesTransaction } from "./db";

/**
 * Under-16 refusals follow the sign-in email as well as the user id, so a refused person cannot
 * get a clean account by signing in again through another method with the same email. Only a
 * SHA-256 of the normalized address is stored, on the refused account's age record (which the
 * account keeps as a shell when it is deleted).
 *
 * This module deliberately does not import `./db` (tests replace that module), so the email
 * normalization and lock key below must stay identical to `normalizedUserEmail` and
 * `lockUserEmailAllocation` there.
 */
type Tx = Pick<CirclesTransaction, "execute" | "select" | "insert">;

function normalized(email: string): string {
  return email.toLowerCase();
}

export function ageRefusalEmailHash(email: string): string {
  return createHash("sha256").update(normalized(email)).digest("hex");
}

/** Same advisory lock as user allocation, so sign-up and the age step serialize per email. */
export async function lockAgeRefusalEmail(
  tx: Pick<CirclesTransaction, "execute">,
  email: string | null | undefined,
): Promise<void> {
  if (typeof email !== "string" || !email) return;
  await tx.execute(
    sql`SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('circles.user-email:' || ${normalized(email)}, 0))`,
  );
}

export async function isEmailAgeRefused(
  tx: Tx,
  email: string | null | undefined,
): Promise<boolean> {
  if (typeof email !== "string" || !email) return false;
  // The age schema (0037) is optional at the database layer; sign-in must work without it.
  const present = await tx.execute(
    sql`select pg_catalog.to_regclass('circles_app."userAgeRecords"') is not null as present`,
  );
  if ((present.rows[0] as { present?: boolean } | undefined)?.present !== true)
    return false;
  const rows = await tx
    .select({ one: sql<number>`1` })
    .from(userAgeRecords)
    .where(
      and(
        eq(userAgeRecords.emailHash, ageRefusalEmailHash(email)),
        eq(userAgeRecords.status, "refused_under_minimum"),
      ),
    )
    .limit(1);
  return rows.length > 0;
}

/** Records the under-16 refusal for this user, bound to their email when known. */
export async function recordAgeRefusal(
  tx: Tx,
  userId: number,
  email: string | null | undefined,
): Promise<void> {
  await tx
    .insert(userAgeRecords)
    .values({
      userId,
      dateOfBirth: null,
      status: "refused_under_minimum",
      verificationMethod: "self_declared",
      verificationStatus: "self_declared",
      emailHash:
        typeof email === "string" && email ? ageRefusalEmailHash(email) : null,
    })
    .onConflictDoNothing({ target: userAgeRecords.userId });
}

/** Reads a user's email (null when absent) for the refusal checks. */
export async function readUserEmail(
  tx: Tx,
  userId: number,
): Promise<string | null> {
  const rows = await tx
    .select({ email: users.email })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  return rows[0]?.email ?? null;
}

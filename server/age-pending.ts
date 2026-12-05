import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { assessDateOfBirth, type AgeBand } from "../shared/age";
import type { AgeVerificationProgress } from "../shared/auth-lifecycle";
import { authRows, type AuthExecutor } from "./_core/security-order";
import { requireDb } from "./require-db";
import { getAgeVerifier, type AgeVerifier } from "./age-verification";
import { apiError } from "./api-error";
export async function createAgeVerificationRequest(
  tx: AuthExecutor,
  userId: number,
  method: string,
  band: AgeBand,
): Promise<void> {
  await tx.execute(sql`INSERT INTO circles_auth.age_verification_requests(request_id,user_id,method,band)
    VALUES (${randomUUID()}::uuid,${userId},${method},${band})`);
}
export async function getAgeVerificationProgress(
  userId: number,
): Promise<AgeVerificationProgress> {
  const db = await requireDb();
  const [row] = await authRows<{
    status: "pending" | "verified" | "rejected";
    method: string;
    attempts: number;
    wait: number;
    leased: boolean;
  }>(
    db,
    sql`SELECT status,method,attempts,
    GREATEST(0,extract(epoch FROM next_attempt_at-clock_timestamp()))::integer AS wait,
    lease_until>clock_timestamp() AS leased FROM circles_auth.age_verification_requests WHERE user_id=${userId} LIMIT 1`,
  );
  return row
    ? {
        state: row.status,
        method: row.method,
        retryAvailable:
          row.status === "pending" &&
          row.attempts < 12 &&
          !row.leased &&
          row.wait === 0,
        retryAfterSeconds:
          row.status === "pending" && row.attempts < 12
            ? Math.max(row.wait, row.leased ? 30 : 0)
            : null,
      }
    : {
        state: "none",
        method: null,
        retryAvailable: false,
        retryAfterSeconds: null,
      };
}
/** The client can request a retry, NEVER a result. Only the configured server verifier can supply it. */
export async function retryAgeVerification(
  userId: number,
  verifier: AgeVerifier = getAgeVerifier(),
): Promise<AgeVerificationProgress> {
  const db = await requireDb();
  // Upgrade only an accepted pending declaration with no correlated request. The server-selected
  // method is authority; the client supplies neither method nor result and DOB is never updated.
  await db.transaction(async (tx) => {
    await tx.execute(
      sql`SELECT id FROM circles_app.users WHERE id=${userId} LIMIT 1 FOR UPDATE`,
    );
    const [legacy] = await authRows<{
      dateOfBirth: string;
      declaredAt: Date;
      method: string;
    }>(
      tx,
      sql`SELECT a."dateOfBirth"::text AS "dateOfBirth",a."declaredAt" AS "declaredAt",a."verificationMethod" AS method
      FROM circles_app."userAgeRecords" a WHERE a."userId"=${userId} AND a.status='accepted' AND a."verificationStatus"='pending'
      AND NOT EXISTS (SELECT 1 FROM circles_auth.age_verification_requests r WHERE r.user_id=a."userId" LIMIT 1) LIMIT 1`,
    );
    if (!legacy) return;
    if (legacy.method !== verifier.method && legacy.method !== "self_declared")
      return;
    const original = assessDateOfBirth(
      legacy.dateOfBirth,
      new Date(legacy.declaredAt),
    );
    if (original.kind !== "band") return;
    if (legacy.method !== verifier.method)
      await tx.execute(sql`UPDATE circles_app."userAgeRecords" SET "verificationMethod"=${verifier.method}
      WHERE "userId"=${userId} AND status='accepted' AND "verificationStatus"='pending' AND "verificationMethod"='self_declared'`);
    await createAgeVerificationRequest(
      tx,
      userId,
      verifier.method,
      original.band,
    );
  });
  const lease = randomUUID();
  const [request] = await authRows<{
    requestId: string;
    method: string;
    band: AgeBand;
    dateOfBirth: string;
  }>(
    db,
    sql`WITH due AS MATERIALIZED (
    SELECT r.request_id FROM circles_auth.age_verification_requests r JOIN circles_app."userAgeRecords" a ON a."userId"=r.user_id
    WHERE r.user_id=${userId} AND r.status='pending' AND r.method=${verifier.method} AND r.attempts<12
      AND a.status='accepted' AND a."verificationStatus"='pending' AND a."verificationMethod"=r.method
      AND r.next_attempt_at<=clock_timestamp() AND (r.lease_until IS NULL OR r.lease_until<=clock_timestamp())
    LIMIT 1 FOR UPDATE OF r SKIP LOCKED
  ) UPDATE circles_auth.age_verification_requests r SET lease_id=${lease}::uuid,lease_until=clock_timestamp()+interval '30 seconds',attempts=r.attempts+1
    FROM due,circles_app."userAgeRecords" a WHERE r.request_id=due.request_id AND a."userId"=r.user_id
    RETURNING r.request_id AS "requestId",r.method,r.band,a."dateOfBirth"::text AS "dateOfBirth"`,
  );
  if (!request) return getAgeVerificationProgress(userId);
  const assessment = assessDateOfBirth(request.dateOfBirth);
  if (assessment.kind !== "band")
    apiError("PRECONDITION_FAILED", "Age verification unavailable.");
  // Request's original band binds provider response even if the actor has a birthday while pending.
  let outcome;
  try {
    outcome = await verifier.verify({
      userId,
      dateOfBirth: request.dateOfBirth,
      band: request.band,
      requestId: request.requestId,
    });
  } catch {
    outcome = { status: "pending" as const };
  }
  await db.transaction(async (tx) => {
    // Same user-first lock ordering as declaration/deletion. No provider I/O under locks.
    await tx.execute(
      sql`SELECT id FROM circles_app.users WHERE id=${userId} LIMIT 1 FOR UPDATE`,
    );
    const [current] = await authRows<{ requestId: string }>(
      tx,
      sql`SELECT request_id AS "requestId" FROM circles_auth.age_verification_requests
      WHERE request_id=${request.requestId}::uuid AND user_id=${userId} AND method=${request.method} AND band=${request.band}
      AND status='pending' AND lease_id=${lease}::uuid LIMIT 1 FOR UPDATE`,
    );
    if (!current) return;
    if (outcome.status === "verified") {
      const updated = await authRows<{ userId: number }>(
        tx,
        sql`UPDATE circles_app."userAgeRecords" SET "verificationStatus"='verified'
        WHERE "userId"=${userId} AND status='accepted' AND "verificationStatus"='pending' AND "verificationMethod"=${request.method}
        AND "dateOfBirth"=${request.dateOfBirth}::date RETURNING "userId"`,
      );
      if (!updated.length) return;
    }
    await tx.execute(sql`UPDATE circles_auth.age_verification_requests SET status=${outcome.status === "verified" ? "verified" : outcome.status === "rejected" ? "rejected" : "pending"},
      lease_id=NULL,lease_until=NULL,next_attempt_at=clock_timestamp()+interval '1 minute' WHERE request_id=${request.requestId}::uuid AND lease_id=${lease}::uuid`);
  });
  return getAgeVerificationProgress(userId);
}
/** Bounded maintenance completion for configured-provider pending records. */
export async function reconcilePendingAgeVerifications(
  limit = 8,
): Promise<number> {
  const db = await requireDb();
  const verifier = getAgeVerifier();
  const legacy = await authRows<{ userId: number }>(
    db,
    sql`SELECT a."userId" AS "userId" FROM circles_app."userAgeRecords" a
    WHERE a.status='accepted' AND a."verificationStatus"='pending' AND a."verificationMethod" IN (${verifier.method},'self_declared')
    AND NOT EXISTS (SELECT 1 FROM circles_auth.age_verification_requests r WHERE r.user_id=a."userId" LIMIT 1)
    ORDER BY a."userId" LIMIT ${Math.max(1, Math.min(limit, 16))}`,
  );
  for (const row of legacy) await retryAgeVerification(row.userId, verifier);
  const due = await authRows<{ userId: number }>(
    db,
    sql`SELECT user_id AS "userId" FROM circles_auth.age_verification_requests
    WHERE method=${verifier.method} AND status='pending' AND attempts<12 AND next_attempt_at<=clock_timestamp()
    AND (lease_until IS NULL OR lease_until<=clock_timestamp()) ORDER BY next_attempt_at,user_id LIMIT ${Math.max(1, Math.min(limit, 16))}`,
  );
  for (const row of due) await retryAgeVerification(row.userId, verifier);
  return due.length + legacy.length;
}

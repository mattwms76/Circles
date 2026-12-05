import { createHash, randomBytes, randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import {
  AUTH_CAPABILITY_PATTERN,
  type ProviderErasureProgress,
  type ProviderErasureReceipt,
} from "../shared/auth-lifecycle";
import { apiError } from "./api-error";
import {
  authDatabase,
  authRows,
  type AuthExecutor,
} from "./_core/security-order";
import { configuredEmailAuth } from "./_core/email-auth-provider";

export type ImmutableProviderSubject = {
  provider: "supabase" | "google";
  issuer: string;
  subject: string;
};
export const fingerprintAuthCapability = (value: string) =>
  createHash("sha256").update(value).digest("hex");
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
/** Called under the deletion's user lock BEFORE mappings cascade. Never selects targets by email. */
export async function captureLinkedProviderSubjects(
  tx: AuthExecutor,
  userId: number,
  openId: string,
): Promise<ImmutableProviderSubject[]> {
  const config = configuredEmailAuth();
  const emailRows = await authRows<{ subject: string }>(
    tx,
    sql`SELECT provider_subject::text AS subject
    FROM circles_identity.provider_links WHERE user_id=${userId} ORDER BY provider_subject LIMIT 16`,
  );
  const googleRows = await authRows<{ issuer: string; subject: string }>(
    tx,
    sql`SELECT issuer,subject
    FROM circles_identity.google_subjects WHERE user_id=${userId} ORDER BY issuer,subject LIMIT 16`,
  );
  const supabase = emailRows.map((row) => row.subject);
  const fallback = openId.startsWith("supabase:") ? openId.slice(9) : "";
  if (UUID_PATTERN.test(fallback) && !supabase.includes(fallback))
    supabase.push(fallback);
  return [
    ...supabase.map((subject) => ({
      provider: "supabase" as const,
      issuer: config?.authUrl ?? "supabase:unconfigured",
      subject,
    })),
    ...googleRows.map((row) => ({ provider: "google" as const, ...row })),
  ];
}
export function assertDeletionProofSubject(
  subjects: ImmutableProviderSubject[],
  proof: ImmutableProviderSubject,
): void {
  if (
    !subjects.some(
      (subject) =>
        subject.provider === proof.provider &&
        subject.issuer === proof.issuer &&
        subject.subject === proof.subject,
    )
  )
    apiError(
      "PRECONDITION_FAILED",
      "That sign-in proof does not belong to this account.",
    );
}
/** Commits a minimal subject snapshot and capability fingerprint with local deletion. */
export async function enqueueProviderErasure(
  tx: AuthExecutor,
  subjects: ImmutableProviderSubject[],
  options: { unsupportedIdentity?: boolean } = {},
): Promise<string> {
  const receipt = randomBytes(32).toString("base64url");
  const fingerprint = fingerprintAuthCapability(receipt);
  await tx.execute(
    sql`INSERT INTO circles_auth.provider_erasure_receipts(receipt_fingerprint,upstream_unavailable) VALUES (${fingerprint},${options.unsupportedIdentity === true || subjects.length === 0})`,
  );
  for (const subject of subjects)
    await tx.execute(sql`INSERT INTO circles_auth.provider_erasure_jobs
    (id,receipt_fingerprint,provider,issuer,subject,status) VALUES (${randomUUID()}::uuid,${fingerprint},${subject.provider},${subject.issuer},${subject.subject},${subject.provider === "google" ? "unavailable" : "pending"})`);
  return receipt;
}
export async function getProviderErasureProgress(
  receipt: string,
): Promise<ProviderErasureProgress> {
  if (!AUTH_CAPABILITY_PATTERN.test(receipt))
    apiError("NOT_FOUND", "Receipt unavailable.");
  const db = await authDatabase();
  const fingerprint = fingerprintAuthCapability(receipt);
  const [exists] = await authRows<{ unavailable: boolean }>(
    db,
    sql`SELECT upstream_unavailable AS unavailable FROM circles_auth.provider_erasure_receipts WHERE receipt_fingerprint=${fingerprint} LIMIT 1`,
  );
  if (!exists) apiError("NOT_FOUND", "Receipt unavailable.");
  const jobs = await authRows<{
    status: string;
    attempts: number;
    wait: number;
    provider: string;
  }>(
    db,
    sql`SELECT status,attempts,provider,
    GREATEST(0,extract(epoch FROM next_attempt_at-clock_timestamp()))::integer AS wait
    FROM circles_auth.provider_erasure_jobs WHERE receipt_fingerprint=${fingerprint} ORDER BY id LIMIT 32`,
  );
  const incomplete = jobs.filter((job) => job.status !== "complete");
  const retryable = incomplete.filter(
    (job) => job.provider === "supabase" && job.attempts < 12,
  );
  return {
    localDeleted: true,
    upstream: incomplete.some((job) => job.status === "pending")
      ? "pending"
      : exists.unavailable || incomplete.length
        ? "unavailable"
        : "complete",
    retryAvailable: retryable.some((job) => job.wait === 0),
    retryAfterSeconds: retryable.length
      ? Math.min(...retryable.map((job) => job.wait))
      : null,
  };
}
export async function providerErasureReceipt(
  receipt: string,
): Promise<ProviderErasureReceipt> {
  return { receipt, ...(await getProviderErasureProgress(receipt)) };
}
/** Leased before external I/O, settled by exact lease. Optional receipt confines user retries. */
export async function reconcileProviderErasures(
  options: { receipt?: string; limit?: number; fetchImpl?: typeof fetch } = {},
): Promise<number> {
  if (options.receipt) await getProviderErasureProgress(options.receipt);
  const db = await authDatabase();
  const fingerprint = options.receipt
    ? fingerprintAuthCapability(options.receipt)
    : null;
  const lease = randomUUID();
  const jobs = await authRows<{
    id: string;
    issuer: string;
    subject: string;
    attempts: number;
  }>(
    db,
    sql`WITH due AS MATERIALIZED (
    SELECT id FROM circles_auth.provider_erasure_jobs WHERE provider='supabase' AND status IN ('pending','unavailable') AND attempts<12
      AND next_attempt_at<=clock_timestamp() AND (lease_until IS NULL OR lease_until<=clock_timestamp())
      AND (${fingerprint}::text IS NULL OR receipt_fingerprint=${fingerprint})
    ORDER BY next_attempt_at,id LIMIT ${Math.max(1, Math.min(options.limit ?? 8, 16))} FOR UPDATE SKIP LOCKED
  ) UPDATE circles_auth.provider_erasure_jobs j SET lease_id=${lease}::uuid,lease_until=clock_timestamp()+interval '30 seconds',attempts=j.attempts+1
    FROM due WHERE j.id=due.id RETURNING j.id,j.issuer,j.subject,j.attempts`,
  );
  const config = configuredEmailAuth();
  const key = process.env.CIRCLES_SUPABASE_SERVICE_ROLE_KEY?.trim();
  for (const job of jobs) {
    let status: "complete" | "pending" | "unavailable" = "unavailable";
    let error = "configuration";
    if (
      config &&
      key &&
      job.issuer === config.authUrl &&
      UUID_PATTERN.test(job.subject)
    ) {
      try {
        const response = await (options.fetchImpl ?? fetch)(
          `${config.authUrl}/auth/v1/admin/users/${encodeURIComponent(job.subject)}`,
          {
            method: "DELETE",
            headers: { authorization: `Bearer ${key}`, apikey: key },
            redirect: "error",
            signal: AbortSignal.timeout(8_000),
          },
        );
        await response.body?.cancel();
        status =
          response.ok || response.status === 404 ? "complete" : "pending";
        error = status === "complete" ? "none" : "provider";
      } catch {
        status = "pending";
        error = "transport";
      }
    }
    await db.execute(sql`UPDATE circles_auth.provider_erasure_jobs SET status=${status},lease_id=NULL,lease_until=NULL,last_error=${error},
      subject=${status === "complete" ? fingerprintAuthCapability(job.subject) : job.subject},
      next_attempt_at=clock_timestamp()+(${Math.min(3600, 30 * 2 ** job.attempts)} * interval '1 second')
      WHERE id=${job.id}::uuid AND lease_id=${lease}::uuid`);
  }
  return jobs.length;
}

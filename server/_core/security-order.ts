import { randomUUID } from "node:crypto";
import { sql, type SQL } from "drizzle-orm";
import { getDb } from "../db";
import { ENV } from "./env";
import { fingerprintSessionWatermark } from "./application-sessions";

export type AuthExecutor = {
  execute(query: SQL): Promise<{ rows: unknown[] }>;
};
export async function authRows<T>(
  executor: AuthExecutor,
  query: SQL,
): Promise<T[]> {
  return (await executor.execute(query)).rows as T[];
}
export async function authDatabase() {
  const db = await getDb();
  if (!db) throw new Error("Durable authentication authority unavailable");
  return db;
}
export async function nextAuthenticationOrder(
  executor?: AuthExecutor,
): Promise<string> {
  const db = executor ?? (await authDatabase());
  const [row] = await authRows<{ value: string }>(
    db,
    sql`SELECT nextval('circles_auth.security_order_seq')::text AS value LIMIT 1`,
  );
  if (!row || !/^[1-9][0-9]{0,18}$/.test(row.value))
    throw new Error("Authentication order unavailable");
  return row.value;
}
export type SecurityChangeIntent = {
  accountFingerprint: string;
  intentId: string;
};
/** Persisted before irreversible provider I/O. Pending intent denies ALL existing/new sessions. */
export async function beginSecurityChange(
  openId: string,
): Promise<SecurityChangeIntent> {
  const db = await authDatabase();
  const accountFingerprint = fingerprintSessionWatermark({
    openId,
    appId: ENV.appId,
  });
  const intentId = randomUUID();
  await db.transaction(async (tx) => {
    await tx.execute(sql`INSERT INTO circles_auth.security_authorities(account_fingerprint)
      VALUES (${accountFingerprint}) ON CONFLICT DO NOTHING`);
    const [row] = await authRows<{ pending: boolean }>(
      tx,
      sql`SELECT intent_id IS NOT NULL AS pending
      FROM circles_auth.security_authorities WHERE account_fingerprint=${accountFingerprint} LIMIT 1 FOR UPDATE`,
    );
    if (!row || row.pending)
      throw new Error("Security change pending reconciliation");
    const generation = await nextAuthenticationOrder(tx);
    await tx.execute(sql`UPDATE circles_auth.security_authorities SET generation=${generation}::bigint,
      intent_id=${intentId}::uuid, pending_until=clock_timestamp()+interval '2 minutes'
      WHERE account_fingerprint=${accountFingerprint}`);
  });
  return { accountFingerprint, intentId };
}
/** Clears only the initiating intent; the generation is NEVER rolled back on provider failure. */
export async function settleSecurityChange(
  intent: SecurityChangeIntent,
): Promise<void> {
  const db = await authDatabase();
  await db.execute(sql`UPDATE circles_auth.security_authorities SET
    generation=nextval('circles_auth.security_order_seq'),intent_id=NULL,pending_until=NULL
    WHERE account_fingerprint=${intent.accountFingerprint} AND intent_id=${intent.intentId}::uuid`);
}
/** A crashed/ambiguous provider call is never retried with stored credentials. Revocation remains. */
export async function reconcileSecurityChanges(limit = 16): Promise<number> {
  const db = await authDatabase();
  const settled = await authRows<{ account: string }>(
    db,
    sql`WITH due AS MATERIALIZED (
    SELECT account_fingerprint FROM circles_auth.security_authorities
    WHERE intent_id IS NOT NULL AND pending_until <= clock_timestamp()
    ORDER BY pending_until,account_fingerprint LIMIT ${Math.max(1, Math.min(limit, 32))} FOR UPDATE SKIP LOCKED
  ) UPDATE circles_auth.security_authorities AS a SET
    generation=nextval('circles_auth.security_order_seq'),intent_id=NULL,pending_until=NULL FROM due
    WHERE a.account_fingerprint=due.account_fingerprint RETURNING a.account_fingerprint AS account`,
  );
  return settled.length;
}

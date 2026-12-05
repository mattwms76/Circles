import { createHash } from "node:crypto";
import { and, eq, gt, isNull, sql } from "drizzle-orm";
import { applicationSessions } from "../../drizzle/session-schema";
import { getDb } from "../db";
import { authRows, nextAuthenticationOrder } from "./security-order";

export type ApplicationSessionAccount = { openId: string; appId: string };
export type ApplicationSessionBinding = ApplicationSessionAccount & {
  sessionId: string;
};
export type NewApplicationSession = ApplicationSessionBinding & {
  createdAt: Date;
  expiresAt: Date;
  authOrder?: string;
};
export type ActiveApplicationSession = NewApplicationSession & {
  revokedAt: Date | null;
};
class ApplicationSessionStoreUnavailableError extends Error {
  constructor() {
    super("Application session store is unavailable");
    this.name = "ApplicationSessionStoreUnavailableError";
  }
}
export function fingerprintApplicationSession(sessionId: string): string {
  return createHash("sha256").update(sessionId, "utf8").digest("hex");
}
export function fingerprintSessionWatermark(
  account: ApplicationSessionAccount,
): string {
  return fingerprintApplicationSession(
    `circles.session-watermark\0${account.openId}\0${account.appId}`,
  );
}
export interface ApplicationSessionStore {
  /** Optional only for existing in-memory test adapters. The production store always implements it. */
  beginAuthentication?(): Promise<string>;
  create(session: NewApplicationSession): Promise<void>;
  findActive(
    binding: ApplicationSessionBinding,
    now: Date,
  ): Promise<ActiveApplicationSession | null>;
  revoke(binding: ApplicationSessionBinding, revokedAt: Date): Promise<void>;
  revokeAll(account: ApplicationSessionAccount, revokedAt: Date): Promise<void>;
}
export class DrizzleApplicationSessionStore implements ApplicationSessionStore {
  constructor(private readonly getDatabase: typeof getDb = getDb) {}
  private async requireDb() {
    const db = await this.getDatabase();
    if (!db) throw new ApplicationSessionStoreUnavailableError();
    return db;
  }
  async beginAuthentication(): Promise<string> {
    return nextAuthenticationOrder(await this.requireDb());
  }
  async create(session: NewApplicationSession): Promise<void> {
    if (!session.authOrder || !/^[1-9][0-9]{0,18}$/.test(session.authOrder))
      throw new ApplicationSessionStoreUnavailableError();
    const db = await this.requireDb();
    await db.transaction(async (tx) => {
      const fingerprint = fingerprintSessionWatermark(session);
      await tx.execute(sql`INSERT INTO circles_auth.security_authorities(account_fingerprint)
        VALUES (${fingerprint}) ON CONFLICT DO NOTHING`);
      const [authority] = await authRows<{
        generation: string;
        pending: boolean;
      }>(
        tx,
        sql`SELECT generation::text,
        intent_id IS NOT NULL AS pending FROM circles_auth.security_authorities
        WHERE account_fingerprint=${fingerprint} LIMIT 1 FOR UPDATE`,
      );
      if (
        !authority ||
        authority.pending ||
        BigInt(session.authOrder!) <= BigInt(authority.generation)
      )
        throw new Error("Authentication superseded by security change");
      await tx.insert(applicationSessions).values({
        sessionFingerprint: fingerprintApplicationSession(session.sessionId),
        userOpenId: session.openId,
        appId: session.appId,
        createdAt: session.createdAt,
        expiresAt: session.expiresAt,
        authOrder: BigInt(session.authOrder!),
      });
    });
  }
  async findActive(
    binding: ApplicationSessionBinding,
    now: Date,
  ): Promise<ActiveApplicationSession | null> {
    const db = await this.requireDb();
    const [row] = await db
      .select({
        createdAt: applicationSessions.createdAt,
        expiresAt: applicationSessions.expiresAt,
        revokedAt: applicationSessions.revokedAt,
        authOrder: applicationSessions.authOrder,
      })
      .from(applicationSessions)
      .where(
        and(
          eq(
            applicationSessions.sessionFingerprint,
            fingerprintApplicationSession(binding.sessionId),
          ),
          eq(applicationSessions.userOpenId, binding.openId),
          eq(applicationSessions.appId, binding.appId),
          isNull(applicationSessions.revokedAt),
          gt(applicationSessions.expiresAt, now),
          sql`${applicationSessions.authOrder} > 0 AND EXISTS (
        SELECT 1 FROM circles_auth.security_authorities a WHERE a.account_fingerprint=${fingerprintSessionWatermark(binding)}
        AND a.intent_id IS NULL AND a.generation < ${applicationSessions.authOrder} LIMIT 1)`,
        ),
      )
      .limit(1);
    return row
      ? {
          ...binding,
          createdAt: row.createdAt,
          expiresAt: row.expiresAt,
          revokedAt: row.revokedAt,
          authOrder: row.authOrder.toString(),
        }
      : null;
  }
  async revoke(
    binding: ApplicationSessionBinding,
    revokedAt: Date,
  ): Promise<void> {
    const db = await this.requireDb();
    await db
      .update(applicationSessions)
      .set({ revokedAt })
      .where(
        and(
          eq(
            applicationSessions.sessionFingerprint,
            fingerprintApplicationSession(binding.sessionId),
          ),
          eq(applicationSessions.userOpenId, binding.openId),
          eq(applicationSessions.appId, binding.appId),
          isNull(applicationSessions.revokedAt),
        ),
      );
  }
  async revokeAll(
    account: ApplicationSessionAccount,
    revokedAt: Date,
  ): Promise<void> {
    const db = await this.requireDb();
    await db.transaction(async (tx) => {
      const fingerprint = fingerprintSessionWatermark(account);
      await tx.execute(
        sql`INSERT INTO circles_auth.security_authorities(account_fingerprint) VALUES (${fingerprint}) ON CONFLICT DO NOTHING`,
      );
      await tx.execute(
        sql`SELECT account_fingerprint FROM circles_auth.security_authorities WHERE account_fingerprint=${fingerprint} LIMIT 1 FOR UPDATE`,
      );
      const generation = await nextAuthenticationOrder(tx);
      await tx.execute(
        sql`UPDATE circles_auth.security_authorities SET generation=${generation}::bigint WHERE account_fingerprint=${fingerprint}`,
      );
      await tx
        .update(applicationSessions)
        .set({ revokedAt })
        .where(
          and(
            eq(applicationSessions.userOpenId, account.openId),
            eq(applicationSessions.appId, account.appId),
            isNull(applicationSessions.revokedAt),
          ),
        );
    });
  }
}
export const applicationSessionStore = new DrizzleApplicationSessionStore();

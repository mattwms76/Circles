import { createHash } from "node:crypto";
import { and, eq, gt, isNull, sql } from "drizzle-orm";
import { applicationSessions } from "../../drizzle/session-schema";
import { APPLICATION_SESSION_TTL_MS } from "../../shared/const";
import { getDb } from "../db";

export type ApplicationSessionAccount = { openId: string; appId: string };
export type ApplicationSessionBinding = ApplicationSessionAccount & {
  sessionId: string;
};
export type NewApplicationSession = ApplicationSessionBinding & {
  createdAt: Date;
  expiresAt: Date;
};
export type ActiveApplicationSession = NewApplicationSession & {
  revokedAt: Date | null;
};

/** Raised when persistent session authority cannot be consulted. */
export class ApplicationSessionStoreUnavailableError extends Error {
  constructor() {
    super("Application session store is unavailable");
    this.name = "ApplicationSessionStoreUnavailableError";
  }
}

/** Hashes a random JWT jti before storage; never log either form. */
export function fingerprintApplicationSession(sessionId: string): string {
  return createHash("sha256").update(sessionId, "utf8").digest("hex");
}

/** Deterministic, permanently revoked account marker, not a session credential. */
export function fingerprintSessionWatermark(
  account: ApplicationSessionAccount,
): string {
  return fingerprintApplicationSession(
    `circles.session-watermark\0${account.openId}\0${account.appId}`,
  );
}

export interface ApplicationSessionStore {
  create(session: NewApplicationSession): Promise<void>;
  findActive(
    binding: ApplicationSessionBinding,
    now: Date,
  ): Promise<ActiveApplicationSession | null>;
  revoke(binding: ApplicationSessionBinding, revokedAt: Date): Promise<void>;
  revokeAll(account: ApplicationSessionAccount, revokedAt: Date): Promise<void>;
}

/** Durable, fail-closed authority binding each random jti to its user and app. */
export class DrizzleApplicationSessionStore implements ApplicationSessionStore {
  constructor(private readonly getDatabase: typeof getDb = getDb) {}

  private async requireDb() {
    const db = await this.getDatabase();
    if (!db) throw new ApplicationSessionStoreUnavailableError();
    return db;
  }

  async create(session: NewApplicationSession): Promise<void> {
    const db = await this.requireDb();
    await db.insert(applicationSessions).values({
      sessionFingerprint: fingerprintApplicationSession(session.sessionId),
      userOpenId: session.openId,
      appId: session.appId,
      createdAt: session.createdAt,
      expiresAt: session.expiresAt,
    });
  }

  async findActive(
    binding: ApplicationSessionBinding,
    now: Date,
  ): Promise<ActiveApplicationSession | null> {
    const db = await this.requireDb();
    const rows = await db
      .select({
        userOpenId: applicationSessions.userOpenId,
        appId: applicationSessions.appId,
        createdAt: applicationSessions.createdAt,
        expiresAt: applicationSessions.expiresAt,
        revokedAt: applicationSessions.revokedAt,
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
          sql`NOT EXISTS (
        SELECT 1 FROM circles_app."applicationSessions" AS watermark
        WHERE watermark."sessionFingerprint" = ${fingerprintSessionWatermark(binding)}
          AND watermark."revokedAt" >= ${applicationSessions.createdAt}
      )`,
        ),
      )
      .limit(1);
    const row = rows[0];
    if (!row) return null;
    return {
      ...binding,
      openId: row.userOpenId,
      appId: row.appId,
      createdAt: row.createdAt,
      expiresAt: row.expiresAt,
      revokedAt: row.revokedAt,
    };
  }

  /** Missing, already-revoked or expired exact bindings are idempotent successes. */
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
    // Serialize revocations on the marker's primary key. An old-password check
    // can insert later, but cannot bypass admission against this durable clock.
    await db.transaction(async (transaction) => {
      await transaction
        .insert(applicationSessions)
        .values({
          sessionFingerprint: fingerprintSessionWatermark(account),
          userOpenId: account.openId,
          appId: account.appId,
          createdAt: revokedAt,
          revokedAt,
          expiresAt: new Date(
            revokedAt.getTime() + APPLICATION_SESSION_TTL_MS + 60 * 60 * 1000,
          ),
        })
        .onConflictDoUpdate({
          target: applicationSessions.sessionFingerprint,
          set: {
            createdAt: sql`GREATEST(${applicationSessions.createdAt}, excluded."createdAt")`,
            revokedAt: sql`GREATEST(${applicationSessions.revokedAt}, excluded."revokedAt")`,
            expiresAt: sql`GREATEST(${applicationSessions.expiresAt}, excluded."expiresAt")`,
          },
        });
      await transaction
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

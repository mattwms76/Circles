import { createHash } from "node:crypto";
import { sql } from "drizzle-orm";
import {
  getDb,
  lockUserEmailAllocation,
  upsertUserInTransaction,
  type CirclesTransaction,
} from "../db";
import { authRows, type AuthExecutor } from "./security-order";
import { EmailIdentityLinkRequiredError } from "./email-identity";
import type { VerifiedGoogleIdentity } from "./google-provider";
import { ENV } from "./env";
import { fingerprintSessionWatermark } from "./application-sessions";
export type GoogleActor = {
  userId: number;
  openId: string;
  name: string | null;
};
export type GoogleActorProof = { userId: number; sessionFingerprint: string };
/** Must be called in a transaction holding the user row. Original application session is rechecked at commit. */
export async function assertGoogleActorProof(
  tx: AuthExecutor,
  actor: GoogleActorProof,
  openId: string,
): Promise<void> {
  const fingerprint = fingerprintSessionWatermark({ openId, appId: ENV.appId });
  await tx.execute(
    sql`SELECT account_fingerprint FROM circles_auth.security_authorities WHERE account_fingerprint=${fingerprint} LIMIT 1 FOR UPDATE`,
  );
  const [valid] = await authRows<{ one: number }>(
    tx,
    sql`SELECT 1 AS one FROM circles_app."applicationSessions" s
    JOIN circles_auth.security_authorities a ON a.account_fingerprint=${fingerprint}
    WHERE s."sessionFingerprint"=${actor.sessionFingerprint} AND s."userOpenId"=${openId} AND s."appId"=${ENV.appId}
      AND s."revokedAt" IS NULL AND s."expiresAt">clock_timestamp() AND s."authOrder">a.generation AND a.intent_id IS NULL
    LIMIT 1 FOR SHARE OF s`,
  );
  if (!valid) throw new Error("Google actor proof superseded");
}
export async function resolveGoogleIdentityInTransaction(
  tx: CirclesTransaction,
  identity: VerifiedGoogleIdentity,
  actor?: GoogleActorProof,
  registrationsOpen?: () => Promise<void>,
): Promise<GoogleActor> {
  await tx.execute(
    sql`SELECT pg_advisory_xact_lock(hashtextextended(${`circles.google.subject:${identity.issuer}:${identity.subject}`},0)) LIMIT 1`,
  );
  await lockUserEmailAllocation(tx, identity.email);
  const [linked] = await authRows<GoogleActor>(
    tx,
    sql`SELECT u.id AS "userId",u."openId",u.name FROM circles_identity.google_subjects g
    JOIN circles_app.users u ON u.id=g.user_id WHERE g.issuer=${identity.issuer} AND g.subject=${identity.subject} LIMIT 1`,
  );
  if (actor) {
    const [user] = await authRows<GoogleActor>(
      tx,
      sql`SELECT id AS "userId","openId",name FROM circles_app.users WHERE id=${actor.userId} LIMIT 1 FOR UPDATE`,
    );
    if (!user) throw new Error("Google actor unavailable");
    await assertGoogleActorProof(tx, actor, user.openId);
    if (linked && linked.userId !== actor.userId)
      throw new EmailIdentityLinkRequiredError();
    if (linked) return linked;
    const [existing] = await authRows<{ subject: string }>(
      tx,
      sql`SELECT subject FROM circles_identity.google_subjects WHERE user_id=${actor.userId} LIMIT 1`,
    );
    if (existing) throw new EmailIdentityLinkRequiredError();
    await tx.execute(
      sql`INSERT INTO circles_identity.google_subjects(issuer,subject,user_id) VALUES (${identity.issuer},${identity.subject},${actor.userId})`,
    );
    return user;
  }
  if (linked) return linked;
  const [collision] = await authRows<{ one: number }>(
    tx,
    sql`SELECT 1 AS one FROM circles_app.users WHERE lower(email)=${identity.email.toLowerCase()} LIMIT 1 FOR UPDATE`,
  );
  if (collision) throw new EmailIdentityLinkRequiredError();
  if (registrationsOpen) await registrationsOpen();
  else {
    const { createEmailRegistrationGate } = await import("./email-auth");
    await createEmailRegistrationGate(getDb)();
  }
  const openId = `google:${createHash("sha256").update(`${identity.issuer}\0${identity.subject}`).digest("base64url")}`;
  await upsertUserInTransaction(tx, {
    openId,
    email: identity.email,
    name: identity.name,
    loginMethod: "google",
  });
  const [user] = await authRows<GoogleActor>(
    tx,
    sql`SELECT id AS "userId","openId",name FROM circles_app.users WHERE "openId"=${openId} LIMIT 1 FOR UPDATE`,
  );
  if (!user) throw new Error("Google actor unavailable");
  await tx.execute(
    sql`INSERT INTO circles_identity.google_subjects(issuer,subject,user_id) VALUES (${identity.issuer},${identity.subject},${user.userId})`,
  );
  return user;
}
export async function resolveGoogleIdentity(
  identity: VerifiedGoogleIdentity,
  actor?: GoogleActorProof,
): Promise<GoogleActor> {
  const db = await getDb();
  if (!db) throw new Error("Google mapping unavailable");
  return db.transaction((tx) =>
    resolveGoogleIdentityInTransaction(tx, identity, actor),
  );
}

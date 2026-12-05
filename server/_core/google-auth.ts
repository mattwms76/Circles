import { randomBytes } from "node:crypto";
import { parseCookie } from "cookie";
import { sql } from "drizzle-orm";
import type { Express, Request, Response } from "express";
import { z } from "zod";
import {
  AUTH_CAPABILITY_PATTERN,
  GOOGLE_AUTH_ROUTES,
  GOOGLE_AUTH_RETURN_PATH,
  GOOGLE_FLOW_TTL_MS,
  GOOGLE_NATIVE_RETURN_URI,
  type GoogleAuthAvailability,
  type GoogleAuthPurpose,
} from "../../shared/auth-lifecycle";
import { APPLICATION_SESSION_TTL_MS } from "../../shared/const";
import { getDb } from "../db";
import { fingerprintAuthCapability } from "../provider-erasure";
import {
  authDatabase,
  authRows,
  nextAuthenticationOrder,
} from "./security-order";
import { fingerprintApplicationSession } from "./application-sessions";
import {
  currentSessionCookie,
  isSecureRequest,
  setSessionCookie,
} from "./cookies";
import {
  enforceBrowserOrNativeRequest,
  requestHeader,
} from "./email-auth-input";
import { createEmailRegistrationGate } from "./email-auth";
import { EmailIdentityLinkRequiredError } from "./email-identity";
import {
  assertGoogleActorProof,
  resolveGoogleIdentityInTransaction,
  type GoogleActor,
} from "./google-identity";
import {
  configuredGoogleProvider,
  exchangeGoogleCode,
  googleAuthorizationUrl,
  type GoogleProviderConfig,
  type VerifiedGoogleIdentity,
} from "./google-provider";
import { sdk } from "./sdk";
import {
  SharedEmailAuthThrottle,
  emailAdmissionKeys,
} from "./email-auth-throttle";
import { emailError } from "./email-auth-errors";

const COOKIE = "__Host-circles_google_flow";
const cookieOptions = {
  httpOnly: true,
  secure: true,
  sameSite: "lax" as const,
  path: "/",
};
const startBody = z
  .object({
    client: z.enum(["web", "native"]),
    purpose: z.enum(["sign_in", "link", "delete"]),
  })
  .strict();
const redeemBody = z
  .object({
    client: z.literal("native"),
    handoff: z.string().regex(AUTH_CAPABILITY_PATTERN),
    deviceSecret: z.string().regex(AUTH_CAPABILITY_PATTERN),
  })
  .strict();
const token = () => randomBytes(32).toString("base64url");
type Flow = {
  client: "web" | "native";
  purpose: GoogleAuthPurpose;
  deviceFingerprint: string | null;
  actorId: number | null;
  sessionFingerprint: string | null;
  authOrder: string;
};
const assertRegistrationsOpen = createEmailRegistrationGate(getDb);

export async function getGoogleAuthStatus(
  environment: NodeJS.ProcessEnv = process.env,
): Promise<GoogleAuthAvailability> {
  const enabled = environment.CIRCLES_GOOGLE_AUTH_ENABLED === "true";
  const config = configuredGoogleProvider(environment);
  if (!config)
    return {
      enabled,
      ready: false,
      protocol: "google_oidc",
      reason: enabled ? "configuration" : "disabled",
    };
  try {
    const db = await authDatabase();
    // Column-level probes fail closed on partial migrations, not a table-count floor.
    await db.execute(
      sql`SELECT state_fingerprint,client_kind,purpose,binding_fingerprint,device_fingerprint,actor_id,session_fingerprint,auth_order,expires_at FROM circles_auth.google_flows LIMIT 0`,
    );
    await db.execute(
      sql`SELECT ticket_fingerprint,device_fingerprint,purpose,user_id,auth_order,expires_at FROM circles_auth.google_handoffs LIMIT 0`,
    );
    await db.execute(
      sql`SELECT issuer,subject,user_id,created_at FROM circles_identity.google_subjects LIMIT 0`,
    );
    await db.execute(
      sql`SELECT proof_fingerprint,user_id,issuer,subject,expires_at FROM circles_auth.google_deletion_proofs LIMIT 0`,
    );
    await db.execute(
      sql`SELECT account_fingerprint,generation,intent_id,pending_until FROM circles_auth.security_authorities LIMIT 0`,
    );
    await db.execute(
      sql`SELECT "sessionFingerprint","authOrder","userOpenId","appId","expiresAt","revokedAt" FROM circles_app."applicationSessions" LIMIT 0`,
    );
    const [row] = await authRows<{ ready: boolean }>(
      db,
      sql`SELECT has_sequence_privilege(current_user,'circles_auth.security_order_seq','USAGE')
      AND NOT EXISTS (SELECT 1 FROM (VALUES
        ('circles_auth.google_flows','SELECT'),('circles_auth.google_flows','INSERT'),('circles_auth.google_flows','UPDATE'),('circles_auth.google_flows','DELETE'),
        ('circles_auth.google_handoffs','SELECT'),('circles_auth.google_handoffs','INSERT'),('circles_auth.google_handoffs','DELETE'),
        ('circles_identity.google_subjects','SELECT'),('circles_identity.google_subjects','INSERT'),
        ('circles_auth.google_deletion_proofs','SELECT'),('circles_auth.google_deletion_proofs','INSERT'),('circles_auth.google_deletion_proofs','DELETE'),
        ('circles_auth.security_authorities','SELECT'),('circles_auth.security_authorities','INSERT'),('circles_auth.security_authorities','UPDATE'),
        ('circles_app.applicationSessions','SELECT'),('circles_app.applicationSessions','INSERT'),('circles_app.applicationSessions','UPDATE')
      ) required(table_name,privilege) WHERE NOT has_table_privilege(current_user,CASE WHEN required.table_name='circles_app.applicationSessions' THEN 'circles_app."applicationSessions"' ELSE required.table_name END,required.privilege) LIMIT 1) AS ready LIMIT 1`,
    );
    return {
      enabled: true,
      ready: row?.ready === true,
      protocol: "google_oidc",
      reason: row?.ready === true ? null : "schema",
    };
  } catch {
    return {
      enabled: true,
      ready: false,
      protocol: "google_oidc",
      reason: "schema",
    };
  }
}
function requireCallbackHost(req: Request, config: GoogleProviderConfig): void {
  if (
    !isSecureRequest(req) ||
    req.hostname !== new URL(config.callbackUri).hostname
  )
    throw new Error("Google callback unavailable");
}
function failure(res: Response, error: unknown): void {
  res.setHeader("Cache-Control", "no-store");
  res.status(error instanceof EmailIdentityLinkRequiredError ? 409 : 503).json({
    code:
      error instanceof EmailIdentityLinkRequiredError
        ? "LINK_REQUIRED"
        : "UNAVAILABLE",
    error: "Google authentication could not be completed. Start again.",
  });
}
export type GoogleAuthDependencies = {
  environment?: NodeJS.ProcessEnv;
  exchangeCode?: (
    config: GoogleProviderConfig,
    code: string,
    state: string,
  ) => Promise<VerifiedGoogleIdentity>;
};
/** Parent-owned entrypoint registers this after its bounded JSON parser. No provider activation occurs here. */
export function registerGoogleAuthRoutes(
  app: Express,
  dependencies: GoogleAuthDependencies = {},
): void {
  const environment = dependencies.environment ?? process.env;
  const exchange = dependencies.exchangeCode ?? exchangeGoogleCode;
  const throttle = new SharedEmailAuthThrottle();
  async function admission(req: Request, scope: string) {
    if (
      !(await throttle.checkAndRecordAdmission(
        emailAdmissionKeys(req, scope),
        Date.now(),
      ))
    )
      throw emailError("RATE_LIMITED");
  }
  async function requireConfig() {
    const config = configuredGoogleProvider(environment);
    if (!config || !(await getGoogleAuthStatus(environment)).ready)
      throw new Error("Google unavailable");
    return config;
  }
  app.get(GOOGLE_AUTH_ROUTES.status, async (_req, res) =>
    res
      .setHeader("Cache-Control", "no-store")
      .json(await getGoogleAuthStatus(environment)),
  );
  app.post(GOOGLE_AUTH_ROUTES.start, async (req, res) => {
    try {
      const config = await requireConfig();
      if (!isSecureRequest(req))
        throw new Error("Google transport unavailable");
      const input = startBody.parse(req.body);
      enforceBrowserOrNativeRequest(req, input.client);
      await admission(req, `google:start:${req.ip}`);
      if (
        input.client === "web" &&
        requestHeader(req, "origin") !== config.frontendOrigin
      )
        throw new Error("Google origin unavailable");
      const db = await authDatabase();
      let actorId: number | null = null;
      let sessionFingerprint: string | null = null;
      if (input.purpose !== "sign_in") {
        const actor = await sdk.authenticateRequest(req);
        if (actor.isCron) throw new Error("Google actor unavailable");
        const bearer = requestHeader(req, "authorization");
        const credential = bearer?.startsWith("Bearer ")
          ? bearer.slice(7)
          : currentSessionCookie(req);
        const binding = await sdk.verifyLogoutCredential(credential);
        if (!binding || binding.openId !== actor.openId)
          throw new Error("Google actor unavailable");
        actorId = actor.id;
        sessionFingerprint = fingerprintApplicationSession(binding.sessionId);
      }
      const state = token();
      const binding = input.client === "web" ? token() : null;
      const device = input.client === "native" ? token() : null;
      const authOrder = await nextAuthenticationOrder(db);
      await db.execute(sql`INSERT INTO circles_auth.google_flows(state_fingerprint,client_kind,purpose,binding_fingerprint,device_fingerprint,actor_id,session_fingerprint,auth_order,expires_at)
        VALUES (${fingerprintAuthCapability(state)},${input.client},${input.purpose},${binding ? fingerprintAuthCapability(binding) : null},${device ? fingerprintAuthCapability(device) : null},${actorId},${sessionFingerprint},${authOrder}::bigint,clock_timestamp()+interval '5 minutes')`);
      if (binding)
        res.cookie(COOKIE, binding, {
          ...cookieOptions,
          maxAge: GOOGLE_FLOW_TTL_MS,
        });
      res.setHeader("Cache-Control", "no-store").json({
        authorizationUrl:
          input.client === "web"
            ? googleAuthorizationUrl(config, state)
            : `${new URL(config.callbackUri).origin}${GOOGLE_AUTH_ROUTES.authorize}?state=${state}`,
        authorizationOrigin: new URL(config.callbackUri).origin,
        ...(device ? { deviceSecret: device } : {}),
      });
    } catch (error) {
      failure(res, error);
    }
  });
  // Opens the system browser for a native initiator. The eventual ticket still requires its separate device secret.
  app.get(GOOGLE_AUTH_ROUTES.authorize, async (req, res) => {
    try {
      const config = await requireConfig();
      requireCallbackHost(req, config);
      const state = z
        .string()
        .regex(AUTH_CAPABILITY_PATTERN)
        .parse(req.query.state);
      const binding = token();
      const db = await authDatabase();
      const rows = await authRows<{ one: number }>(
        db,
        sql`UPDATE circles_auth.google_flows SET binding_fingerprint=${fingerprintAuthCapability(binding)}
        WHERE state_fingerprint=${fingerprintAuthCapability(state)} AND client_kind='native' AND binding_fingerprint IS NULL
          AND expires_at>clock_timestamp() RETURNING 1 AS one`,
      );
      if (!rows.length) throw new Error("Google browser flow unavailable");
      res.cookie(COOKIE, binding, {
        ...cookieOptions,
        maxAge: GOOGLE_FLOW_TTL_MS,
      });
      res
        .setHeader("Cache-Control", "no-store")
        .redirect(303, googleAuthorizationUrl(config, state));
    } catch (error) {
      failure(res, error);
    }
  });
  app.get(GOOGLE_AUTH_ROUTES.callback, async (req, res) => {
    try {
      const config = await requireConfig();
      requireCallbackHost(req, config);
      const state = z
        .string()
        .regex(AUTH_CAPABILITY_PATTERN)
        .parse(req.query.state);
      const binding = parseCookie(req.headers.cookie ?? "")[COOKIE];
      if (!binding) throw new Error("Google cookie unavailable");
      const db = await authDatabase();
      // Consumed once BEFORE exchange; replay/wrong browser cannot initiate provider I/O.
      const [flow] = await authRows<Flow>(
        db,
        sql`DELETE FROM circles_auth.google_flows WHERE state_fingerprint=${fingerprintAuthCapability(state)}
        AND binding_fingerprint=${fingerprintAuthCapability(binding)} AND expires_at>clock_timestamp()
        RETURNING client_kind AS client,purpose,device_fingerprint AS "deviceFingerprint",actor_id AS "actorId",session_fingerprint AS "sessionFingerprint",auth_order::text AS "authOrder"`,
      );
      res.clearCookie(COOKIE, cookieOptions);
      if (!flow || req.query.error) throw new Error("Google flow unavailable");
      const code = z.string().min(1).max(4096).parse(req.query.code);
      const identity = await exchange(config, code, state);
      const capability = token();
      const actor = await db.transaction(async (tx) => {
        let mapped: GoogleActor;
        if (flow.purpose === "delete") {
          const [user] = await authRows<GoogleActor>(
            tx,
            sql`SELECT id AS "userId","openId",name FROM circles_app.users WHERE id=${flow.actorId} LIMIT 1 FOR UPDATE`,
          );
          if (!user || !flow.sessionFingerprint)
            throw new Error("Google deletion proof unavailable");
          await assertGoogleActorProof(
            tx,
            {
              userId: user.userId,
              sessionFingerprint: flow.sessionFingerprint,
            },
            user.openId,
          );
          const [linked] = await authRows<{ one: number }>(
            tx,
            sql`SELECT 1 AS one FROM circles_identity.google_subjects WHERE issuer=${identity.issuer} AND subject=${identity.subject} AND user_id=${user.userId} LIMIT 1`,
          );
          if (!linked) throw new Error("Google deletion proof unavailable");
          await tx.execute(sql`INSERT INTO circles_auth.google_deletion_proofs(proof_fingerprint,user_id,issuer,subject,expires_at)
            VALUES (${fingerprintAuthCapability(capability)},${user.userId},${identity.issuer},${identity.subject},clock_timestamp()+interval '5 minutes')`);
          mapped = user;
        } else {
          mapped = await resolveGoogleIdentityInTransaction(
            tx,
            identity,
            flow.actorId && flow.sessionFingerprint
              ? {
                  userId: flow.actorId,
                  sessionFingerprint: flow.sessionFingerprint,
                }
              : undefined,
            assertRegistrationsOpen,
          );
        }
        if (flow.client === "native")
          await tx.execute(sql`INSERT INTO circles_auth.google_handoffs(ticket_fingerprint,device_fingerprint,purpose,user_id,auth_order,expires_at)
          VALUES (${fingerprintAuthCapability(capability)},${flow.deviceFingerprint},${flow.purpose},${mapped.userId},${flow.authOrder}::bigint,clock_timestamp()+interval '2 minutes')`);
        return mapped;
      });
      res.setHeader("Cache-Control", "no-store");
      res.setHeader("Referrer-Policy", "no-referrer");
      if (flow.client === "native") {
        res.redirect(303, `${GOOGLE_NATIVE_RETURN_URI}?handoff=${capability}`);
        return;
      }
      if (flow.purpose === "sign_in") {
        const session = await sdk.createSessionToken(actor.openId, {
          userId: actor.userId,
          name: actor.name ?? "",
          authOrder: flow.authOrder,
        });
        if (!setSessionCookie(req, res, session, APPLICATION_SESSION_TTL_MS))
          throw new Error("Google browser session unavailable");
      }
      res.redirect(
        303,
        `${config.frontendOrigin}${GOOGLE_AUTH_RETURN_PATH}#${new URLSearchParams({ purpose: flow.purpose, state, actorId: String(actor.userId), ...(flow.purpose === "delete" ? { deletionProof: capability } : { success: "1" }) })}`,
      );
    } catch (error) {
      failure(res, error);
    }
  });
  app.post(GOOGLE_AUTH_ROUTES.redeem, async (req, res) => {
    try {
      await requireConfig();
      if (!isSecureRequest(req))
        throw new Error("Google transport unavailable");
      const input = redeemBody.parse(req.body);
      enforceBrowserOrNativeRequest(req, "native");
      await admission(req, "google:redeem");
      const db = await authDatabase();
      const [handoff] = await authRows<
        GoogleActor & { purpose: GoogleAuthPurpose; authOrder: string }
      >(
        db,
        sql`WITH used AS (
        DELETE FROM circles_auth.google_handoffs WHERE ticket_fingerprint=${fingerprintAuthCapability(input.handoff)}
          AND device_fingerprint=${fingerprintAuthCapability(input.deviceSecret)} AND expires_at>clock_timestamp()
        RETURNING user_id,purpose,auth_order
      ) SELECT u.id AS "userId",u."openId",u.name,used.purpose,used.auth_order::text AS "authOrder" FROM used JOIN circles_app.users u ON u.id=used.user_id LIMIT 1`,
      );
      if (!handoff) throw new Error("Google handoff unavailable");
      res.setHeader("Cache-Control", "no-store");
      if (handoff.purpose === "sign_in") {
        const sessionToken = await sdk.createSessionToken(handoff.openId, {
          userId: handoff.userId,
          name: handoff.name ?? "",
          authOrder: handoff.authOrder,
        });
        res.json({ purpose: "sign_in", sessionToken, userId: handoff.userId });
      } else if (handoff.purpose === "delete")
        res.json({ purpose: "delete", deletionProof: input.handoff });
      else res.json({ purpose: "link", linked: true });
    } catch (error) {
      failure(res, error);
    }
  });
}
/** Existing jobs call this once per bounded maintenance run; pending flows have no authority. */
export async function cleanupGoogleFlows(limit = 32): Promise<void> {
  const db = await authDatabase();
  const bounded = Math.max(1, Math.min(limit, 64));
  await db.execute(
    sql`DELETE FROM circles_auth.google_flows WHERE state_fingerprint IN (SELECT state_fingerprint FROM circles_auth.google_flows WHERE expires_at<=clock_timestamp() ORDER BY expires_at LIMIT ${bounded})`,
  );
  await db.execute(
    sql`DELETE FROM circles_auth.google_handoffs WHERE ticket_fingerprint IN (SELECT ticket_fingerprint FROM circles_auth.google_handoffs WHERE expires_at<=clock_timestamp() ORDER BY expires_at LIMIT ${bounded})`,
  );
  await db.execute(
    sql`DELETE FROM circles_auth.google_deletion_proofs WHERE proof_fingerprint IN (SELECT proof_fingerprint FROM circles_auth.google_deletion_proofs WHERE expires_at<=clock_timestamp() ORDER BY expires_at LIMIT ${bounded})`,
  );
}

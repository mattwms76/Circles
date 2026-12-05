import { describe, expect, it, vi } from "vitest";

import { appRouter } from "../server/routers";
import { AGE_STEP_REQUIRED_MESSAGE } from "../shared/age";
import { NOT_ADMIN_ERR_MSG } from "../shared/const";

/**
 * Second line of defence for the Teen Space / Adult Space rule.
 *
 * The rule itself lives in server/age-space.ts, but it only protects people if every
 * procedure that reads or writes social data goes through `spaceProcedure`. This test calls
 * EVERY procedure on the app router in three situations and classifies it from behaviour:
 *   - as a guest: must be rejected, unless on the reviewed PUBLIC list;
 *   - as a signed-in person with no age record: must be stopped by the age step
 *     (a space procedure), refused as non-admin (an admin procedure), or be on the reviewed
 *     SIGNED_IN_WITHOUT_AGE_STEP list.
 * Adding a procedure that is none of these makes this test fail until a human classifies it.
 */

const fake = vi.hoisted(() => ({
  db: {
    // An account with no age record: exists(suspension)=false and a null age row.
    execute: async () => ({
      rows: [
        {
          suspended: false,
          status: null,
          verificationStatus: null,
          band: null,
        },
      ],
    }),
    select: () => {
      throw new Error("blocked: no data access in the classification test");
    },
  } as unknown,
}));
vi.mock("../server/db", () => ({ getDb: async () => fake.db }));

/** Reviewed: callable without signing in. */
const PUBLIC = new Set([
  "auth.me",
  "auth.logout",
  "platform.status",
  "system.health",
  "account.erasureStatus",
  "account.retryErasure",
  "social.previewInvite",
]);

/**
 * Reviewed: signed-in procedures that deliberately work before the age step is complete
 * (the age step itself, the person's own account/security/data, and device alerts), or that
 * enforce their own space rules and were reviewed individually.
 */
const SIGNED_IN_WITHOUT_AGE_STEP = new Set([
  "auth.security",
  "auth.logoutAll",
  "age.status",
  "age.confirm",
  "push.register",
  "push.unregister",
  "account.exportData",
  "account.delete",
  // Onboarding runs before the person has a profile or an age record, by design.
  "onboarding.status",
  "onboarding.ageStatus",
  "onboarding.confirmAge",
  "onboarding.ageVerification",
  "onboarding.retryAgeVerification",
  "account.googleSecurity",
  // Receipt-first operations reconcile minimal actor-owned outcomes before new-write age checks.
  "social.publishOperation",
  "social.commentOperation",
  "social.sendMessageOperation",
  "social.reconcileOperation",
  "social.createPost",
  "social.comment",
  "social.sendMessage",
]);

type Caller = Record<string, unknown>;
function resolveProcedure(caller: Caller, path: string) {
  return path
    .split(".")
    .reduce<unknown>((node, key) => (node as Caller)[key], caller) as (
    input?: unknown,
  ) => Promise<unknown>;
}

async function codeOf(call: () => Promise<unknown>) {
  try {
    await call();
    return { code: "OK", message: "" };
  } catch (error) {
    const e = error as { code?: string; message?: string };
    return { code: e.code ?? "UNKNOWN", message: e.message ?? "" };
  }
}

const paths = Object.keys(
  (appRouter as unknown as { _def: { procedures: Record<string, unknown> } })
    ._def.procedures,
).sort();

const baseContext = { req: { headers: {} }, res: {} } as never;

describe("every procedure is classified by who may call it", () => {
  const guest = appRouter.createCaller({
    ...(baseContext as object),
    user: null,
  } as never);
  const person = appRouter.createCaller({
    ...(baseContext as object),
    user: { id: 99, openId: "p", role: "user" },
  } as never);

  it("finds the procedures (guards against an empty or truncated scan)", () => {
    expect(paths.length).toBeGreaterThan(100);
  });

  it.each(paths)("%s", async (path) => {
    const asGuest = await codeOf(() =>
      resolveProcedure(guest as Caller, path)(),
    );
    // Admin procedures answer a guest with the same "not an admin" refusal as a normal user.
    if (asGuest.code === "FORBIDDEN" && asGuest.message === NOT_ADMIN_ERR_MSG) {
      expect(
        PUBLIC.has(path) || SIGNED_IN_WITHOUT_AGE_STEP.has(path),
        `${path} is an admin procedure but is listed as exempt`,
      ).toBe(false);
      return;
    }
    if (asGuest.code !== "UNAUTHORIZED") {
      expect(
        PUBLIC.has(path),
        `${path} is callable without signing in (${asGuest.code}); add it to PUBLIC only after review`,
      ).toBe(true);
      return;
    }
    expect(
      PUBLIC.has(path),
      `${path} is listed PUBLIC but rejects guests`,
    ).toBe(false);
    const asPerson = await codeOf(() =>
      resolveProcedure(person as Caller, path)(),
    );
    const isSpace =
      asPerson.code === "PRECONDITION_FAILED" &&
      asPerson.message === AGE_STEP_REQUIRED_MESSAGE;
    const isAdmin =
      asPerson.code === "FORBIDDEN" && asPerson.message === NOT_ADMIN_ERR_MSG;
    if (isSpace || isAdmin) {
      expect(
        SIGNED_IN_WITHOUT_AGE_STEP.has(path),
        `${path} is guarded but listed as exempt`,
      ).toBe(false);
      return;
    }
    expect(
      SIGNED_IN_WITHOUT_AGE_STEP.has(path),
      `${path} lets a signed-in person without a completed age step through (${asPerson.code}). ` +
        "Build it on spaceProcedure, or add it to SIGNED_IN_WITHOUT_AGE_STEP after review.",
    ).toBe(true);
  });
});

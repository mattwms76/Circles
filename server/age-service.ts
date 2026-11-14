import { TRPCError } from "@trpc/server";
import { and, eq, isNull } from "drizzle-orm";
import { circles } from "../drizzle/schema";
import { userAgeRecords } from "../drizzle/safety-schema";
import {
  assessDateOfBirth,
  UNDER_MINIMUM_AGE_MESSAGE,
  type AgeStatus,
} from "../shared/age";
import { getDb, type CirclesDatabase } from "./db";
import { isAccountSuspended, readViewerAgeState } from "./age-space";
import { getAgeVerifier, type AgeVerifier } from "./age-verification";

async function requireDb(): Promise<CirclesDatabase> {
  const db = await getDb();
  if (!db) {
    throw new TRPCError({
      code: "SERVICE_UNAVAILABLE",
      message: "Database is unavailable",
    });
  }
  return db;
}

export async function getAgeStatus(userId: number): Promise<AgeStatus> {
  const db = await requireDb();
  if (await isAccountSuspended(db, userId)) return { state: "suspended" };
  const state = await readViewerAgeState(db, userId);
  if (state.status === "accepted" && state.band) {
    return { state: "accepted", band: state.band };
  }
  if (state.status === "accepted") return { state: "refused" };
  return { state: state.status };
}

/**
 * The age step. A date of birth can be set once; it cannot be changed through the app (the
 * runtime database role has no UPDATE grant on age records). Under-16 declarations are refused
 * and remembered without storing the child's date of birth, so retrying with another date does
 * not work. Changing a stored date needs an operator (see docs/phase1-safety.md).
 */
export async function confirmAge(
  userId: number,
  dateOfBirth: string,
  options: { now?: Date; verifier?: AgeVerifier } = {},
): Promise<AgeStatus> {
  const assessment = assessDateOfBirth(dateOfBirth, options.now ?? new Date());
  if (assessment.kind === "invalid") {
    throw new TRPCError({ code: "BAD_REQUEST", message: assessment.reason });
  }
  const db = await requireDb();

  const existing = await db
    .select({ status: userAgeRecords.status })
    .from(userAgeRecords)
    .where(eq(userAgeRecords.userId, userId))
    .limit(1);
  if (existing[0]?.status === "refused_under_minimum") {
    throw new TRPCError({
      code: "FORBIDDEN",
      message: UNDER_MINIMUM_AGE_MESSAGE,
    });
  }
  if (existing[0]) {
    throw new TRPCError({
      code: "CONFLICT",
      message:
        "Your date of birth is already confirmed. Contact support if it is wrong.",
    });
  }

  if (assessment.kind === "under_minimum") {
    // Commit the refusal before reporting it, so it survives the thrown error.
    await db
      .insert(userAgeRecords)
      .values({
        userId,
        dateOfBirth: null,
        status: "refused_under_minimum",
        verificationMethod: "self_declared",
        verificationStatus: "self_declared",
      })
      .onConflictDoNothing({ target: userAgeRecords.userId });
    throw new TRPCError({
      code: "FORBIDDEN",
      message: UNDER_MINIMUM_AGE_MESSAGE,
    });
  }

  const verifier = options.verifier ?? getAgeVerifier();
  const normalizedDateOfBirth = dateOfBirth.trim();
  const outcome = await verifier.verify({
    userId,
    dateOfBirth: normalizedDateOfBirth,
    band: assessment.band,
  });
  if (outcome.status === "rejected") {
    throw new TRPCError({ code: "FORBIDDEN", message: outcome.message });
  }

  await db.transaction(async (tx) => {
    const inserted = await tx
      .insert(userAgeRecords)
      .values({
        userId,
        dateOfBirth: normalizedDateOfBirth,
        status: "accepted",
        verificationMethod: verifier.method,
        verificationStatus: outcome.status,
      })
      .onConflictDoNothing({ target: userAgeRecords.userId })
      .returning({ userId: userAgeRecords.userId });
    if (!inserted.length) {
      throw new TRPCError({
        code: "CONFLICT",
        message:
          "Your date of birth is already confirmed. Contact support if it is wrong.",
      });
    }
    // Circles this person created before age spaces existed join their creator's space now.
    await tx
      .update(circles)
      .set({ space: assessment.band })
      .where(and(eq(circles.ownerId, userId), isNull(circles.space)));
  });
  return getAgeStatus(userId);
}

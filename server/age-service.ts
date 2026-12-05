import {
  createAgeVerificationRequest,
  retryAgeVerification,
} from "./age-pending";
import { and, eq, isNull } from "drizzle-orm";
import { circles, users } from "../drizzle/schema";
import { userAgeRecords } from "../drizzle/safety-schema";
import {
  assessDateOfBirth,
  UNDER_MINIMUM_AGE_MESSAGE,
  type AgeStatus,
} from "../shared/age";
import { requireDb } from "./require-db";
import { readViewerAccess } from "./age-space";
import { getAgeVerifier, type AgeVerifier } from "./age-verification";
import { apiError } from "./api-error";
import {
  isEmailAgeRefused,
  lockAgeRefusalEmail,
  readUserEmail,
  recordAgeRefusal,
} from "./age-refusal";
import type { CirclesTransaction } from "./db";

/** Takes the email lock first (same order as sign-up), then the user row lock. */
async function lockUserAndEmail(
  tx: CirclesTransaction,
  userId: number,
): Promise<string | null> {
  const email = await readUserEmail(tx, userId);
  await lockAgeRefusalEmail(tx, email);
  const locked = await tx
    .select({ email: users.email })
    .from(users)
    .where(eq(users.id, userId))
    .for("update")
    .limit(1);
  const current = locked[0]?.email ?? null;
  if (current !== email) await lockAgeRefusalEmail(tx, current);
  return current;
}

export async function getAgeStatus(userId: number): Promise<AgeStatus> {
  const db = await requireDb();
  const state = await readViewerAccess(db, userId);
  if (state.suspended) return { state: "suspended" };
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
    apiError("BAD_REQUEST", assessment.reason);
  }
  const db = await requireDb();

  // Check and record under one lock per email and one row lock per user, so two concurrent
  // age steps (or a sign-up racing this one) cannot both slip past the refusal check.
  const precheck = await db.transaction(async (tx) => {
    const email = await lockUserAndEmail(tx, userId);
    const existing = await tx
      .select({ status: userAgeRecords.status })
      .from(userAgeRecords)
      .where(eq(userAgeRecords.userId, userId))
      .limit(1);
    if (existing[0]?.status === "refused_under_minimum") return "refused";
    if (existing[0]) return "confirmed";
    if (
      assessment.kind === "under_minimum" ||
      (await isEmailAgeRefused(tx, email))
    ) {
      // Committed with this transaction, so it survives the error reported below.
      await recordAgeRefusal(tx, userId, email);
      return "refused";
    }
    return "open";
  });
  if (precheck === "refused") {
    apiError("FORBIDDEN", UNDER_MINIMUM_AGE_MESSAGE);
  }
  if (precheck === "confirmed" || assessment.kind !== "band") {
    apiError(
      "CONFLICT",
      "Your date of birth is already confirmed. Contact support if it is wrong.",
    );
  }

  const verifier = options.verifier ?? getAgeVerifier();
  const normalizedDateOfBirth = dateOfBirth.trim();
  // Provider request/age record commits before external I/O so process loss is recoverable.
  const outcome =
    verifier.method === "self_declared"
      ? await verifier.verify({
          userId,
          dateOfBirth: normalizedDateOfBirth,
          band: assessment.band,
        })
      : { status: "pending" as const };
  if (outcome.status === "rejected") apiError("FORBIDDEN", outcome.message);

  const refusedMeanwhile = await db.transaction(async (tx) => {
    const email = await lockUserAndEmail(tx, userId);
    if (await isEmailAgeRefused(tx, email)) {
      await recordAgeRefusal(tx, userId, email);
      return true;
    }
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
      apiError(
        "CONFLICT",
        "Your date of birth is already confirmed. Contact support if it is wrong.",
      );
    }
    if (outcome.status === "pending")
      await createAgeVerificationRequest(
        tx,
        userId,
        verifier.method,
        assessment.band,
      );
    // Circles this person created before age spaces existed join their creator's space now.
    await tx
      .update(circles)
      .set({ space: assessment.band })
      .where(and(eq(circles.ownerId, userId), isNull(circles.space)));
    return false;
  });
  if (refusedMeanwhile) apiError("FORBIDDEN", UNDER_MINIMUM_AGE_MESSAGE);
  if (outcome.status === "pending" && verifier.method !== "self_declared")
    await retryAgeVerification(userId, verifier);
  return getAgeStatus(userId);
}

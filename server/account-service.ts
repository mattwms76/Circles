import {
  and,
  asc,
  eq,
  exists,
  inArray,
  ne,
  notExists,
  or,
  sql,
} from "drizzle-orm";
import {
  circles,
  conversationParticipants,
  conversations,
  memberships,
  profiles,
  socialUploads,
  users,
} from "../drizzle/schema";
import { circlePrompts } from "../drizzle/member-features-schema";
import { applicationSessions } from "../drizzle/session-schema";
import {
  accountSuspensions,
  safetyReports,
  userAgeRecords,
  userBlockCutoffs,
  userBlocks,
} from "../drizzle/safety-schema";
import { apiError } from "./api-error";
import { pgErrorCode } from "./db-errors";
import { logWarning } from "./log";
import { assertCircleDeletionRetentionReleased } from "./circle-deletion-retention";
import {
  prepareAccountLiveDeletionInTransaction,
  finalizeAccountLiveDeletionPostCommit,
  type AccountLiveDeletion,
} from "./account-live-deletion";
import { endLiveStreamsInTransaction } from "./live-stream-ending";
import { consumeRateLimit, resetRateLimitsForTests } from "./rate-limit";
import { enqueueMediaDeletion } from "./media-deletion";
import {
  EXPORT_PAGE_SIZE,
  EXPORT_SECTIONS,
  findSection,
  type ExportSection,
  type SectionResult,
  NOT_INCLUDED_NOTES,
  shellScrubPlan,
  tableId,
} from "./account-data-registry";
import type { PgTable } from "drizzle-orm/pg-core";
import {
  activeHostLeases,
  liveChat,
  liveSignals,
  liveViewers,
  streams,
} from "../drizzle/live-schema";
import { managedSocialMediaKeyFromUrl } from "../shared/media";
import { requireDb } from "./social-core";
import { ageBandSql, eligibleAgeRecord } from "./age-space";
import type { CirclesTransaction } from "./db";
import {
  authenticateSupabasePassword,
  configuredEmailAuth,
} from "./_core/email-auth-provider";
import { emailIdentityStore } from "./_core/email-identity";
import {
  assertDeletionProofSubject,
  captureLinkedProviderSubjects,
  enqueueProviderErasure,
  fingerprintAuthCapability,
  providerErasureReceipt,
  reconcileProviderErasures,
  type ImmutableProviderSubject,
} from "./provider-erasure";
import {
  AUTH_CAPABILITY_PATTERN,
  type ProviderErasureReceipt,
} from "../shared/auth-lifecycle";
import { authRows } from "./_core/security-order";

/** Version 2: complete registry-driven export (adds hosted streams, appeals, inbox, devices, receipts) with pagination. */
const ACCOUNT_EXPORT_VERSION = 2;
/** Exporting scans every table the person appears in, so it is limited per person. */
export const EXPORTS_PER_HOUR = 3;
/** Continuation pages are cheap and bounded, but still limited per person. */
const EXPORT_PAGES_PER_HOUR = 600;
const EXPORT_WINDOW_MS = 60 * 60 * 1000;

/** Test hook: the in-memory fallback store is process-wide, so tests start from a clean slate. */
export function resetAccountExportLimiter(): void {
  resetRateLimitsForTests();
}

async function assertExportPageAllowed(userId: number): Promise<void> {
  const decision = await consumeRateLimit({
    scope: "account-export-page",
    key: String(userId),
    limit: EXPORT_PAGES_PER_HOUR,
    windowMs: EXPORT_WINDOW_MS,
  });
  if (!decision.allowed) {
    apiError(
      "TOO_MANY_REQUESTS",
      "Too many download requests. Try again in an hour.",
    );
  }
}

async function assertExportAllowed(userId: number): Promise<void> {
  const decision = await consumeRateLimit({
    scope: "account-export",
    key: String(userId),
    limit: EXPORTS_PER_HOUR,
    windowMs: EXPORT_WINDOW_MS,
  });
  if (!decision.allowed) {
    apiError(
      "TOO_MANY_REQUESTS",
      "You've downloaded your data a few times already. Try again in an hour.",
    );
  }
}

/**
 * Rows become plain JSON: dates as ISO text, bigint ids as text, and the internal ordering
 * column used by the inbox (`inboxCreatedXid`) left out.
 */
type AccountExportRow = {
  id: number;
  text: string;
  [key: string]: unknown;
};
export type AccountExportPayload = {
  account: Record<string, unknown> | null;
  pagination: {
    pageSize: number;
    truncated: Record<string, number | string | null>;
  };
  ageRecord: { dateOfBirth?: string; [key: string]: unknown } | null;
  posts: AccountExportRow[];
  comments: AccountExportRow[];
  messagesSent: AccountExportRow[];
  blockedPeople: AccountExportRow[];
  uploads: AccountExportRow[];
  stories: AccountExportRow[];
  [section: string]: unknown;
};

// JSON round trip of rows whose shape the section registry owns (and
// tests/account-export-coverage.test.ts checks), typed without `any`.
function jsonSafe<T>(value: T): T & AccountExportPayload {
  return JSON.parse(
    JSON.stringify(value, (key, item) =>
      key === "inboxCreatedXid"
        ? undefined
        : typeof item === "bigint"
          ? item.toString()
          : item,
    ),
  );
}

/**
 * PostgreSQL `undefined_table` / `undefined_column`: a section's migration has not been applied to
 * this database (or the schema has drifted). Only these two codes skip a section.
 */
const MISSING_SCHEMA_CODES = new Set(["42P01", "42703"]);

/**
 * Loads one section inside a savepoint so a missing optional table skips only that section
 * (returns null) rather than aborting the whole export transaction. Any other failure is real.
 */
async function loadSectionSafely(
  tx: CirclesTransaction,
  entry: ExportSection,
  userId: number,
  pageSize: number,
): Promise<SectionResult | null> {
  try {
    return await tx.transaction((savepoint) =>
      entry.load(savepoint, userId, { afterId: null, limit: pageSize }),
    );
  } catch (error) {
    const code = pgErrorCode(error);
    if (code && MISSING_SCHEMA_CODES.has(code)) {
      logWarning("account.export_section_unavailable", {
        section: entry.key,
        code,
      });
      return null;
    }
    throw error;
  }
}

type AccountExportRequest = {
  section?: string;
  afterId?: number | string;
};

/**
 * Everything the app holds about one person, as plain JSON, for "Download my data".
 *
 * What is exported is decided by one registry (server/account-data-registry.ts): every table with
 * a user column is either an export section or an explicit, reasoned exclusion, and a test fails
 * when a new table is neither. Sections are read in pages of `EXPORT_PAGE_SIZE`; a section that has
 * more rows is listed under `pagination.truncated` with the cursor to continue from, and the
 * client fetches the rest with `{ section, afterId }` (see lib/account-export.ts).
 */
export async function exportAccountData(
  userId: number,
  request: AccountExportRequest = {},
  /** Rows per section per request. Tests lower it to exercise paging. */
  pageSize: number = EXPORT_PAGE_SIZE,
) {
  const db = await requireDb();
  if (request.section !== undefined) {
    const target = findSection(request.section);
    if (!target) apiError("NOT_FOUND", "Unknown export section");
    // Section requests are continuation pages only, charged to the cheap page bucket. Without a
    // cursor they would restart every section from the top and bypass the full-export limit.
    if (request.afterId === undefined) {
      apiError(
        "BAD_REQUEST",
        "A section request needs the cursor to continue from",
      );
    }
    const expectedCursorType = target.cursorType ?? "number";
    if (
      (expectedCursorType === "string" &&
        typeof request.afterId !== "string") ||
      (expectedCursorType === "number" && typeof request.afterId !== "number")
    ) {
      apiError("BAD_REQUEST", "Invalid export continuation cursor");
    }
    await assertExportPageAllowed(userId);
    return db.transaction(async (tx) => {
      const result = await target.load(tx, userId, {
        afterId: request.afterId ?? null,
        limit: pageSize,
      });
      return jsonSafe({
        exportVersion: ACCOUNT_EXPORT_VERSION,
        section: target.key,
        rows: result.rows,
        nextAfterId: result.nextAfterId,
      });
    });
  }

  await assertExportAllowed(userId);
  return db.transaction(async (tx) => {
    const exported: Record<string, unknown> = {};
    const truncated: Record<string, number | string | null> = {};
    const unavailable: string[] = [];
    for (const entry of EXPORT_SECTIONS) {
      const result = await loadSectionSafely(tx, entry, userId, pageSize);
      if (!result) {
        // The section's table is not installed in this database (a migration that has not
        // been applied yet). Say so instead of failing the whole download.
        unavailable.push(entry.key);
        continue;
      }
      if (entry.key === "account" && result.rows.length === 0) {
        apiError("NOT_FOUND", "Account not found");
      }
      exported[entry.key] = entry.single
        ? (result.rows[0] ?? null)
        : result.rows;
      if (result.truncated) truncated[entry.key] = result.nextAfterId;
    }
    return jsonSafe({
      exportVersion: ACCOUNT_EXPORT_VERSION,
      generatedAt: new Date().toISOString(),
      ...exported,
      pagination: { pageSize, truncated },
      ...(unavailable.length ? { unavailableSections: unavailable } : {}),
      notIncluded: [...NOT_INCLUDED_NOTES],
    });
  });
}

/**
 * Hands each circle the person owns to its longest-standing moderator, else longest-standing
 * member, so `circles.ownerId` (ON DELETE RESTRICT) never blocks the deletion. A circle nobody
 * else belongs to is deleted with the account. Returns how many circles were handed over and how
 * many were removed.
 */
async function releaseOwnedCircles(
  tx: CirclesTransaction,
  userId: number,
  liveDeletion: AccountLiveDeletion,
): Promise<{ transferred: number; deleted: number }> {
  const owned = await tx
    .select({ id: circles.id, space: circles.space })
    .from(circles)
    .where(eq(circles.ownerId, userId))
    .orderBy(asc(circles.id))
    .limit(1_001)
    .for("update");
  if (owned.length > 1_000)
    apiError(
      "PRECONDITION_FAILED",
      "Too many owned circles to safely delete this account at once. Contact support.",
    );
  let transferred = 0;
  let deleted = 0;
  for (const { id, space } of owned) {
    // A circle without a space is visible to nobody, so nobody can inherit it.
    const successor =
      space === null
        ? []
        : await tx
            .select({ userId: memberships.userId })
            .from(memberships)
            .where(
              and(
                eq(memberships.circleId, id),
                ne(memberships.userId, userId),
                inArray(memberships.role, ["moderator", "member"]),
                notExists(
                  tx
                    .select({ one: sql`1` })
                    .from(accountSuspensions)
                    .where(eq(accountSuspensions.userId, memberships.userId)),
                ),
                // Only someone currently in the circle's age space may inherit it.
                exists(
                  tx
                    .select({ one: sql`1` })
                    .from(sql`${userAgeRecords} as successor_age`)
                    .where(
                      sql`successor_age."userId" = ${memberships.userId}
                  and ${eligibleAgeRecord("successor_age")}
                  and ${ageBandSql(sql.raw('successor_age."dateOfBirth"'))} = ${space}`,
                    ),
                ),
                // Nobody in a block with the departing owner inherits their circle.
                notExists(
                  tx
                    .select({ one: sql`1` })
                    .from(userBlocks)
                    .where(
                      or(
                        and(
                          eq(userBlocks.blockerId, userId),
                          eq(userBlocks.blockedId, memberships.userId),
                        ),
                        and(
                          eq(userBlocks.blockerId, memberships.userId),
                          eq(userBlocks.blockedId, userId),
                        ),
                      ),
                    ),
                ),
              ),
            )
            .orderBy(
              sql`case when ${memberships.role} = 'moderator' then 0 else 1 end`,
              asc(memberships.createdAt),
              asc(memberships.id),
            )
            .limit(1);
    if (!successor[0]) {
      // No fabricated successor or hold waiver: reject the entire account transaction.
      await assertCircleDeletionRetentionReleased(tx, id);
      const live = await tx
        .select({ id: streams.id })
        .from(streams)
        .where(and(eq(streams.circleId, id), eq(streams.status, "live")))
        .limit(1_001);
      if (live.length > 1_000)
        apiError(
          "PRECONDITION_FAILED",
          "End this circle's live streams before deleting the account.",
        );
      liveDeletion.ended.push(
        ...(await endLiveStreamsInTransaction(
          tx,
          live.map((row) => row.id),
        )),
      );
      await tx.delete(circles).where(eq(circles.id, id));
      deleted += 1;
      continue;
    }
    const next = successor[0].userId;
    await tx
      .update(memberships)
      .set({ role: "owner" })
      .where(and(eq(memberships.circleId, id), eq(memberships.userId, next)));
    await tx.update(circles).set({ ownerId: next }).where(eq(circles.id, id));
    // circle prompts remember who last edited them and block deletion of that person.
    await tx
      .update(circlePrompts)
      .set({ updatedBy: next })
      .where(
        and(
          eq(circlePrompts.circleId, id),
          eq(circlePrompts.updatedBy, userId),
        ),
      );
    transferred += 1;
  }
  // Prompts the person edited in circles they do not own.
  const stillEdited = await tx
    .select({ circleId: circlePrompts.circleId, ownerId: circles.ownerId })
    .from(circlePrompts)
    .innerJoin(circles, eq(circles.id, circlePrompts.circleId))
    .where(eq(circlePrompts.updatedBy, userId));
  for (const row of stillEdited) {
    await tx
      .update(circlePrompts)
      .set({ updatedBy: row.ownerId })
      .where(eq(circlePrompts.circleId, row.circleId));
  }
  return { transferred, deleted };
}

/**
 * Erases what the export registry holds about a person while keeping their user row (the
 * under-16 shell). Live rows hanging off streams they hosted go first, because those links
 * restrict deletion of the stream.
 */
/**
 * Erases block-cutoff rows where the person was the blocker. `userBlockCutoffs.blockedId` has
 * ON DELETE CASCADE, while `blockerId` has no foreign key to `users(id)` and the table is an
 * optional migration (0046), so a savepoint skips only a missing-table error in minimal fixtures.
 */
async function eraseBlockCutoffsForBlocker(
  tx: CirclesTransaction,
  userId: number,
): Promise<void> {
  try {
    await tx.transaction((savepoint) =>
      savepoint
        .delete(userBlockCutoffs)
        .where(eq(userBlockCutoffs.blockerId, userId)),
    );
  } catch (error) {
    const code = pgErrorCode(error);
    if (code && MISSING_SCHEMA_CODES.has(code)) return;
    throw error;
  }
}

async function scrubShellAccount(
  tx: CirclesTransaction,
  userId: number,
): Promise<void> {
  const hosted = tx
    .select({ id: streams.id })
    .from(streams)
    .where(eq(streams.hostId, userId));
  for (const table of [liveSignals, liveViewers, liveChat]) {
    await tx.delete(table).where(inArray(table.streamId, hosted));
  }
  // Not exported (ephemeral), but still about the person.
  await tx.delete(activeHostLeases).where(eq(activeHostLeases.hostId, userId));
  await tx
    .delete(liveSignals)
    .where(or(eq(liveSignals.fromId, userId), eq(liveSignals.toId, userId)));
  await eraseBlockCutoffsForBlocker(tx, userId);
  // Stories, story views and publish receipts keep a no-DELETE runtime contract; an owner
  // function erases them for a refused account (migration 0040). The loop below verifies it.
  await tx.execute(
    sql`select circles_app.erase_refused_account_rows(${userId}::integer)`,
  );
  for (const step of shellScrubPlan()) {
    const match = eq(step.column, userId);
    // Staff-only columns (who suspended or reviewed) are not writable by the app role and never
    // point at a child's account; only write where something actually matches.
    const present = await tx
      .select({ one: sql<number>`1` })
      .from(step.table as PgTable)
      .where(match)
      .limit(1);
    if (!present.length) continue;
    if (step.action === "null") {
      await tx
        .update(step.table as PgTable)
        .set({ [step.column.name]: null })
        .where(match);
    } else {
      await tx.delete(step.table as PgTable).where(match);
    }
    // Row-level security can turn a permitted DELETE into a silent no-op; fail instead.
    const left = await tx
      .select({ one: sql<number>`1` })
      .from(step.table as PgTable)
      .where(match)
      .limit(1);
    if (left.length) {
      throw new Error(
        `Shell scrub left rows in ${tableId(step.table)}.${step.column.name}`,
      );
    }
  }
}

type AccountDeletionResult = {
  deleted: true;
  circlesTransferred: number;
  circlesDeleted: number;
  /** Under-16 accounts keep an empty shell so the refusal cannot be dodged by signing up again. */
  retainedAgeRefusal: boolean;
  /**
   * Whether the upstream identity provider also erased the person's credential record.
   *
   * Local rows cascade away, but the provider keeps the email and password hash unless an admin
   * delete is issued with a service-role credential. That is reported here rather than assumed:
   * `false` means the local erasure completed and the provider record remains, so an operator
   * must finish the request. Never silently claim a full GDPR erasure.
   */
  providerErased: boolean;
  erasureReceipt: ProviderErasureReceipt;
};

/**
 * Erases the account. One transaction: hands over or removes owned circles, queues every stored
 * upload for physical deletion, ends sessions, then deletes the user row, which cascades through
 * profile, posts, comments, messages, follows, blocks, mutes, bookmarks, likes, memberships,
 * stories, notifications, push tokens, sign-in links and age record.
 *
 * Safety holds: an account that is suspended, or that has an open safety report against it, cannot
 * be deleted yet. Reports someone else filed stay
 * (without the reporter's identity once they leave); reviewed reports about a deleted person stay
 * too, without the link to their account.
 *
 * A declared under-16 keeps a bare shell (no name, email, profile or content) so a second sign-up
 * with the same sign-in cannot enter a different birth date.
 */
/**
 * Second proof for a destructive action. A stolen live session must not be enough to erase an
 * account just because the caller can type a constant.
 *
 * Accounts that hold a provider password prove ownership with that password. Accounts without one
 * (OAuth-only) cannot re-prove a credential from a live session, so they must retype the exact
 * account email — weaker than a password, but tied to this account rather than to a literal anyone
 * can copy, and it does not block the person's right to erasure.
 */
async function requireDeletionReauthentication(
  userId: number,
  proof: {
    password?: string;
    confirmEmail?: string;
    signInEmail?: string;
    googleDeletionProof?: string;
  },
): Promise<ImmutableProviderSubject | null> {
  const config = configuredEmailAuth();
  const db = await requireDb();
  const [row] = await db
    .select({ email: users.email })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  if (!row) apiError("NOT_FOUND", "Account not found");

  if (
    proof.googleDeletionProof &&
    AUTH_CAPABILITY_PATTERN.test(proof.googleDeletionProof)
  )
    return null;
  const google = await authRows<{ one: number }>(
    db,
    sql`SELECT 1 AS one FROM circles_identity.google_subjects WHERE user_id=${userId} LIMIT 1`,
  );
  if (google.length)
    apiError(
      "PRECONDITION_FAILED",
      "Reauthenticate with Google to delete this account.",
    );
  const subjects = await emailIdentityStore.listSubjectsForUser(userId);
  if (subjects.length && !config)
    apiError(
      "PRECONDITION_FAILED",
      "Sign-in verification is temporarily unavailable.",
    );
  if (config && (proof.signInEmail || row.email)) {
    // A provider email alone does not mean this account can present a password.
    // OAuth registration stores the provider email without a Supabase password
    // identity, and circles_identity.provider_links is written only by the email
    // path, so its presence is exactly "this account has a password to check".
    // Without this, OAuth-only accounts could never satisfy the password branch
    // and never reached the confirm-email fallback below - blocking erasure.
    let hasPasswordIdentity: boolean;
    try {
      hasPasswordIdentity =
        (await emailIdentityStore.listSubjectsForUser(userId)).length > 0;
    } catch {
      // A failed lookup is not proof that this is an OAuth-only account.
      apiError(
        "PRECONDITION_FAILED",
        "Unable to verify your sign-in method. Try deleting your account again later.",
      );
    }
    if (hasPasswordIdentity) {
      if (!proof.password) {
        apiError("BAD_REQUEST", "Enter your password to delete this account.");
      }
      try {
        const verified = await authenticateSupabasePassword(
          (input, init) => fetch(input, init),
          config,
          proof.signInEmail ?? row.email!,
          proof.password,
        );
        if (!subjects.includes(verified.subject))
          apiError(
            "PRECONDITION_FAILED",
            "That sign-in proof does not belong to this account.",
          );
        return {
          provider: "supabase",
          issuer: config.authUrl,
          subject: verified.subject,
        };
      } catch {
        apiError("PRECONDITION_FAILED", "That password was not accepted.");
      }
    }
  }

  // No provider password to verify: require the account identifier itself.
  const expected = (row.email ?? "").trim().toLowerCase();
  const supplied = (proof.confirmEmail ?? "").trim().toLowerCase();
  if (!expected || supplied !== expected) {
    apiError(
      "PRECONDITION_FAILED",
      "Confirm your account email to delete this account.",
    );
  }
  return null;
}

export async function deleteAccount(
  userId: number,
  proof: {
    password?: string;
    confirmEmail?: string;
    signInEmail?: string;
    googleDeletionProof?: string;
  } = {},
): Promise<AccountDeletionResult> {
  // Verify the second factor before any state changes.
  const verifiedProof = await requireDeletionReauthentication(userId, proof);
  const db = await requireDb();
  let liveDeletion: AccountLiveDeletion = { ended: [], viewers: [] };
  const result = await db.transaction(async (tx) => {
    const locked = await tx
      .select({ id: users.id, openId: users.openId, role: users.role })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1)
      .for("update");
    const account = locked[0];
    if (!account) apiError("NOT_FOUND", "Account not found");

    const hold = await tx
      .select({ one: sql<number>`1` })
      .from(accountSuspensions)
      .where(eq(accountSuspensions.userId, userId))
      .limit(1);
    const openReports = await tx
      .select({ one: sql<number>`1` })
      .from(safetyReports)
      .where(
        and(
          eq(safetyReports.subjectUserId, userId),
          eq(safetyReports.status, "open"),
        ),
      )
      .limit(1);
    if (hold[0] || openReports[0]) {
      apiError(
        "PRECONDITION_FAILED",
        "Your account is under review by our safety team, so we can't delete it yet. Contact support and we'll finish your request as soon as the review ends.",
      );
    }

    const subjects = await captureLinkedProviderSubjects(
      tx,
      userId,
      account.openId,
    );
    if (verifiedProof) assertDeletionProofSubject(subjects, verifiedProof);
    if (proof.googleDeletionProof) {
      const [googleProof] = await authRows<{ issuer: string; subject: string }>(
        tx,
        sql`DELETE FROM circles_auth.google_deletion_proofs
        WHERE proof_fingerprint=${fingerprintAuthCapability(proof.googleDeletionProof)} AND user_id=${userId} AND expires_at>clock_timestamp() RETURNING issuer,subject`,
      );
      if (!googleProof)
        apiError("PRECONDITION_FAILED", "Google deletion proof unavailable.");
      assertDeletionProofSubject(subjects, {
        provider: "google",
        ...googleProof,
      });
    }
    const receipt = await enqueueProviderErasure(tx, subjects, {
      unsupportedIdentity:
        !account.openId.startsWith("supabase:") &&
        !account.openId.startsWith("google:"),
    });

    const ageRecord = await tx
      .select({ status: userAgeRecords.status })
      .from(userAgeRecords)
      .where(eq(userAgeRecords.userId, userId))
      .limit(1);
    const retainedAgeRefusal = ageRecord[0]?.status === "refused_under_minimum";

    liveDeletion = await prepareAccountLiveDeletionInTransaction(tx, userId);
    const handed = await releaseOwnedCircles(tx, userId, liveDeletion);

    // Stored files: every upload the person made, plus any managed avatar or cover.
    const keys = new Set<string>();
    for (const row of await tx
      .select({ storageKey: socialUploads.storageKey })
      .from(socialUploads)
      .where(eq(socialUploads.userId, userId))) {
      keys.add(row.storageKey);
    }
    for (const row of await tx
      .select({ avatar: profiles.avatar, cover: profiles.cover })
      .from(profiles)
      .where(eq(profiles.userId, userId))) {
      for (const url of [row.avatar, row.cover]) {
        const key = url ? managedSocialMediaKeyFromUrl(url) : null;
        if (key) keys.add(key);
      }
    }
    for (const storageKey of keys) {
      await enqueueMediaDeletion(tx, { storageKey, reason: "account_deleted" });
    }

    await tx
      .delete(applicationSessions)
      .where(eq(applicationSessions.userOpenId, account.openId));

    if (retainedAgeRefusal) {
      // Scrub everything but the sign-in key and the refusal itself, table by table from the
      // export registry, so a table added to the export is scrubbed too.
      await scrubShellAccount(tx, userId);
      await tx
        .update(users)
        .set({ name: null, email: null, loginMethod: null })
        .where(eq(users.id, userId));
    } else {
      // Stream history stays (its host is cleared by the foreign key) but nothing they host is
      // left running, and their host lease goes with them. Tables without a foreign key to
      // users(id) (liveSignals, liveViewers, liveChat, userBlockCutoffs.blockerId) are erased
      // explicitly before the user row cascades.
      const hosted = tx
        .select({ id: streams.id })
        .from(streams)
        .where(eq(streams.hostId, userId));
      await tx
        .delete(liveSignals)
        .where(
          or(
            inArray(liveSignals.streamId, hosted),
            eq(liveSignals.fromId, userId),
            eq(liveSignals.toId, userId),
          ),
        );
      await tx.delete(liveViewers).where(eq(liveViewers.userId, userId));
      await tx.delete(liveChat).where(eq(liveChat.userId, userId));
      await eraseBlockCutoffsForBlocker(tx, userId);
      await tx.delete(users).where(eq(users.id, userId));
    }

    // A direct conversation with nobody left in it has nothing to show anyone.
    await tx.delete(conversations).where(
      and(
        eq(conversations.kind, "direct"),
        notExists(
          tx
            .select({ one: sql`1` })
            .from(conversationParticipants)
            .where(
              eq(conversationParticipants.conversationId, conversations.id),
            ),
        ),
      ),
    );

    return {
      deleted: true as const,
      circlesTransferred: handed.transferred,
      circlesDeleted: handed.deleted,
      retainedAgeRefusal,
      // The provider call must happen outside the transaction, so the caller completes it and
      // patches the flag; see deleteAccountAndEraseProvider below.
      providerErased: false,
      receipt,
    };
  });

  await finalizeAccountLiveDeletionPostCommit(liveDeletion);
  // Local erasure is committed. Now retire the provider credential so the person's email and
  // password hash do not outlive the request; report the truth when it could not be done.
  // Failure after local commit must never be mislabeled as failed local deletion.
  try {
    await reconcileProviderErasures({ receipt: result.receipt });
  } catch {
    /* durable job remains pending */
  }
  let erasureReceipt: ProviderErasureReceipt;
  try {
    erasureReceipt = await providerErasureReceipt(result.receipt);
  } catch {
    erasureReceipt = {
      receipt: result.receipt,
      localDeleted: true,
      upstream: "pending",
      retryAvailable: false,
      retryAfterSeconds: null,
    };
  }
  const { receipt: _receipt, ...localResult } = result;
  return {
    ...localResult,
    providerErased: erasureReceipt.upstream === "complete",
    erasureReceipt,
  };
}

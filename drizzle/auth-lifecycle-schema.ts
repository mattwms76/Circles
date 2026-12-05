import {
  bigint,
  boolean,
  check,
  index,
  integer,
  pgSchema,
  primaryKey,
  timestamp,
  unique,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { users } from "./schema";
const auth = pgSchema("circles_auth");
const identity = pgSchema("circles_identity");
export const securityAuthorities = auth.table(
  "security_authorities",
  {
    accountFingerprint: varchar("account_fingerprint", {
      length: 64,
    }).primaryKey(),
    generation: bigint("generation", { mode: "bigint" }).default(0n).notNull(),
    intentId: uuid("intent_id"),
    pendingUntil: timestamp("pending_until", { withTimezone: true }),
  },
  (t) => [
    check("security_authorities_generation_check", sql`${t.generation} >= 0`),
    check(
      "security_authorities_check",
      sql`(${t.intentId} IS NULL) = (${t.pendingUntil} IS NULL)`,
    ),
  ],
);
export const googleSubjects = identity.table(
  "google_subjects",
  {
    issuer: varchar("issuer", { length: 64 }).notNull(),
    subject: varchar("subject", { length: 255 }).notNull(),
    userId: integer("user_id")
      .notNull()
      .unique()
      .references(() => users.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .default(sql`pg_catalog.clock_timestamp()`)
      .notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.issuer, t.subject] }),
    check(
      "google_subjects_issuer_check",
      sql`${t.issuer} = 'https://accounts.google.com'`,
    ),
    check(
      "google_subjects_subject_check",
      sql`${t.subject} ~ '^[A-Za-z0-9_-]+$'`,
    ),
  ],
);
export const googleFlows = auth.table(
  "google_flows",
  {
    stateFingerprint: varchar("state_fingerprint", { length: 64 }).primaryKey(),
    clientKind: varchar("client_kind", { length: 8 }).notNull(),
    purpose: varchar("purpose", { length: 8 }).notNull(),
    bindingFingerprint: varchar("binding_fingerprint", { length: 64 }),
    deviceFingerprint: varchar("device_fingerprint", { length: 64 }),
    actorId: integer("actor_id").references(() => users.id, {
      onDelete: "cascade",
    }),
    sessionFingerprint: varchar("session_fingerprint", { length: 64 }),
    authOrder: bigint("auth_order", { mode: "bigint" }).notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  },
  (t) => [
    index("google_flows_expiry_idx").on(t.expiresAt),
    check(
      "google_flows_client_kind_check",
      sql`${t.clientKind} IN ('web','native')`,
    ),
    check(
      "google_flows_purpose_check",
      sql`${t.purpose} IN ('sign_in','link','delete')`,
    ),
    check(
      "google_flows_check",
      sql`(${t.purpose} = 'sign_in') = (${t.actorId} IS NULL)`,
    ),
    check(
      "google_flows_check1",
      sql`(${t.purpose} = 'sign_in') = (${t.sessionFingerprint} IS NULL)`,
    ),
    check(
      "google_flows_check2",
      sql`(${t.clientKind} = 'native') = (${t.deviceFingerprint} IS NOT NULL)`,
    ),
  ],
);
export const googleHandoffs = auth.table(
  "google_handoffs",
  {
    ticketFingerprint: varchar("ticket_fingerprint", {
      length: 64,
    }).primaryKey(),
    deviceFingerprint: varchar("device_fingerprint", { length: 64 }).notNull(),
    purpose: varchar("purpose", { length: 8 }).notNull(),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    authOrder: bigint("auth_order", { mode: "bigint" }).notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  },
  (t) => [
    index("google_handoffs_expiry_idx").on(t.expiresAt),
    check(
      "google_handoffs_purpose_check",
      sql`${t.purpose} IN ('sign_in','link','delete')`,
    ),
  ],
);
export const googleDeletionProofs = auth.table("google_deletion_proofs", {
  proofFingerprint: varchar("proof_fingerprint", { length: 64 }).primaryKey(),
  userId: integer("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  issuer: varchar("issuer", { length: 64 }).notNull(),
  subject: varchar("subject", { length: 255 }).notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
});
export const providerErasureReceipts = auth.table("provider_erasure_receipts", {
  receiptFingerprint: varchar("receipt_fingerprint", {
    length: 64,
  }).primaryKey(),
  createdAt: timestamp("created_at", { withTimezone: true })
    .default(sql`pg_catalog.clock_timestamp()`)
    .notNull(),
  upstreamUnavailable: boolean("upstream_unavailable").default(false).notNull(),
});
export const providerErasureJobs = auth.table(
  "provider_erasure_jobs",
  {
    id: uuid("id").primaryKey(),
    receiptFingerprint: varchar("receipt_fingerprint", { length: 64 })
      .notNull()
      .references(() => providerErasureReceipts.receiptFingerprint, {
        onDelete: "cascade",
      }),
    provider: varchar("provider", { length: 16 }).notNull(),
    issuer: varchar("issuer", { length: 128 }).notNull(),
    subject: varchar("subject", { length: 255 }).notNull(),
    status: varchar("status", { length: 16 }).default("pending").notNull(),
    attempts: integer("attempts").default(0).notNull(),
    nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true })
      .default(sql`pg_catalog.clock_timestamp()`)
      .notNull(),
    leaseId: uuid("lease_id"),
    leaseUntil: timestamp("lease_until", { withTimezone: true }),
    lastError: varchar("last_error", { length: 24 }),
  },
  (t) => [
    index("provider_erasure_due_idx").on(t.status, t.nextAttemptAt),
    unique(
      "provider_erasure_jobs_receipt_fingerprint_provider_issuer_subj_key",
    ).on(t.receiptFingerprint, t.provider, t.issuer, t.subject),
    check(
      "provider_erasure_jobs_provider_check",
      sql`${t.provider} IN ('supabase','google')`,
    ),
    check(
      "provider_erasure_jobs_status_check",
      sql`${t.status} IN ('pending','complete','unavailable')`,
    ),
    check(
      "provider_erasure_jobs_attempts_check",
      sql`${t.attempts} BETWEEN 0 AND 12`,
    ),
    check(
      "provider_erasure_jobs_check",
      sql`(${t.leaseId} IS NULL) = (${t.leaseUntil} IS NULL)`,
    ),
  ],
);
export const ageVerificationRequests = auth.table(
  "age_verification_requests",
  {
    requestId: uuid("request_id").primaryKey(),
    userId: integer("user_id")
      .notNull()
      .unique()
      .references(() => users.id, { onDelete: "cascade" }),
    method: varchar("method", { length: 32 }).notNull(),
    band: varchar("band", { length: 8 }).notNull(),
    status: varchar("status", { length: 16 }).default("pending").notNull(),
    attempts: integer("attempts").default(0).notNull(),
    leaseId: uuid("lease_id"),
    leaseUntil: timestamp("lease_until", { withTimezone: true }),
    nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true })
      .default(sql`pg_catalog.clock_timestamp()`)
      .notNull(),
  },
  (t) => [
    check(
      "age_verification_requests_method_check",
      sql`${t.method} ~ '^[a-z0-9_]+$'`,
    ),
    check(
      "age_verification_requests_band_check",
      sql`${t.band} IN ('teen','adult')`,
    ),
    check(
      "age_verification_requests_status_check",
      sql`${t.status} IN ('pending','verified','rejected')`,
    ),
    check(
      "age_verification_requests_attempts_check",
      sql`${t.attempts} BETWEEN 0 AND 12`,
    ),
    check(
      "age_verification_requests_check",
      sql`(${t.leaseId} IS NULL) = (${t.leaseUntil} IS NULL)`,
    ),
  ],
);

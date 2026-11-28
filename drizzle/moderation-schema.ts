import {
  foreignKey,
  check,
  index,
  integer,
  jsonb,
  timestamp,
  unique,
  varchar,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import type {
  ModerationDecision,
  ModerationReason,
  ModerationStatus,
} from "../shared/moderation";
import { circles, circlesApp, posts, users } from "./schema";

const createdAt = (name = "createdAt") =>
  timestamp(name, { withTimezone: true }).defaultNow().notNull();

/**
 * Minimal durable report aggregate. `sourcePostId` remains after a post FK clears so that
 * removal cannot turn a later report for another resource into the same moderation case.
 */
export const moderationCases = circlesApp.table(
  "moderationCases",
  {
    id: integer("id").generatedByDefaultAsIdentity().primaryKey(),
    circleId: integer("circleId").notNull(),
    postId: integer("postId"),
    sourcePostId: integer("sourcePostId").notNull(),
    subjectUserId: integer("subjectUserId"),
    status: varchar("status", { length: 16 })
      .$type<ModerationStatus>()
      .notNull()
      .default("open"),
    reportCount: integer("reportCount").notNull(),
    reasons: jsonb("reasons")
      .$type<ModerationReason[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    createdAt: createdAt(),
    lastReportedAt: createdAt("lastReportedAt"),
    resolvedAt: timestamp("resolvedAt", { withTimezone: true }),
  },
  (table) => [
    index("circles_app_moderation_cases_subject_user_id_fk_idx").on(table.subjectUserId),
    foreignKey({
      name: "moderationCases_circleId_fkey",
      columns: [table.circleId],
      foreignColumns: [circles.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "moderationCases_postId_fkey",
      columns: [table.postId],
      foreignColumns: [posts.id],
    }).onDelete("set null"),
    foreignKey({
      name: "moderationCases_subjectUserId_fkey",
      columns: [table.subjectUserId],
      foreignColumns: [users.id],
    }).onDelete("set null"),
    unique("moderation_cases_circle_source_post_unique").on(
      table.circleId,
      table.sourcePostId,
    ),
    index("moderation_cases_circle_status_id_idx").on(
      table.circleId,
      table.status,
      table.id.desc().nullsFirst(),
    ),
    index("moderation_cases_post_idx").on(table.postId),
    check(
      "moderation_cases_source_post_positive_check",
      sql`${table.sourcePostId} > 0`,
    ),
    check(
      "moderation_cases_report_count_positive_check",
      sql`${table.reportCount} > 0`,
    ),
    check(
      "moderation_cases_status_check",
      sql`${table.status} IN ('open', 'kept', 'removed')`,
    ),
    check(
      "moderation_cases_reasons_array_check",
      sql`jsonb_typeof(${table.reasons}) = 'array' AND jsonb_array_length(${table.reasons}) <= 20`,
    ),
  ],
);

/** One immutable final resolution action per case; no reporter or post-content snapshot is stored. */
export const moderationActions = circlesApp.table(
  "moderationActions",
  {
    id: integer("id").generatedByDefaultAsIdentity().primaryKey(),
    caseId: integer("caseId").notNull(),
    reviewerId: integer("reviewerId"),
    decision: varchar("decision", { length: 16 })
      .$type<ModerationDecision>()
      .notNull(),
    note: varchar("note", { length: 500 }).notNull(),
    createdAt: createdAt(),
  },
  (table) => [
    foreignKey({
      name: "moderationActions_caseId_fkey",
      columns: [table.caseId],
      foreignColumns: [moderationCases.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "moderationActions_reviewerId_fkey",
      columns: [table.reviewerId],
      foreignColumns: [users.id],
    }).onDelete("set null"),
    unique("moderation_actions_case_unique").on(table.caseId),
    index("moderation_actions_case_id_desc_idx").on(
      table.caseId,
      table.id.desc().nullsFirst(),
    ),
    index("moderation_actions_reviewer_idx").on(table.reviewerId),
    check(
      "moderation_actions_decision_check",
      sql`${table.decision} IN ('keep', 'remove')`,
    ),
  ],
);

/**
 * The single appeal a post's author may bring against a removal. One per case, decided by a
 * current owner/moderator who is not the author. An overturn corrects the record and notifies
 * the author; it does not restore the hard-deleted post (see moderation-service).
 */
export const moderationAppeals = circlesApp.table(
  "moderationAppeals",
  {
    id: integer("id").generatedByDefaultAsIdentity().primaryKey(),
    caseId: integer("caseId").notNull(),
    authorId: integer("authorId"),
    reason: varchar("reason", { length: 500 }).notNull(),
    status: varchar("status", { length: 16 })
      .$type<"pending" | "upheld" | "overturned">()
      .notNull()
      .default("pending"),
    createdAt: createdAt(),
    decidedById: integer("decidedById"),
    decidedAt: timestamp("decidedAt", { withTimezone: true }),
    decisionNote: varchar("decisionNote", { length: 500 }),
  },
  (table) => [
    index("circles_app_moderation_appeals_author_id_fk_idx").on(table.authorId),
    index("circles_app_moderation_appeals_decided_by_id_fk_idx").on(table.decidedById),
    foreignKey({
      name: "moderationAppeals_caseId_fkey",
      columns: [table.caseId],
      foreignColumns: [moderationCases.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "moderationAppeals_authorId_fkey",
      columns: [table.authorId],
      foreignColumns: [users.id],
    }).onDelete("set null"),
    foreignKey({
      name: "moderationAppeals_decidedById_fkey",
      columns: [table.decidedById],
      foreignColumns: [users.id],
    }).onDelete("set null"),
    unique("moderation_appeals_case_unique").on(table.caseId),
    index("moderation_appeals_status_idx").on(table.status),
    check(
      "moderation_appeals_status_check",
      sql`${table.status} IN ('pending', 'upheld', 'overturned')`,
    ),
  ],
);

/**
 * The 90-day hold on removed content (prepared migration 0060, docs/phase1-safety.md).
 *
 * A takedown row with "purgedAt" IS NULL means the content is held: hidden from everyone, still
 * appealable until "purgeAfter", still restorable. After "purgeAfter" (and once no appeal is
 * pending) server/removed-content-purge.ts deletes a removed post for good; held stories are
 * deleted by the database's own story purge. The takedown row stays as a tombstone.
 *
 * Code ships before owner application of 0060. Only truly absent hold markers retain pre-hold
 * behavior; partial/drifted successors fail closed. Fresh catalog statements precede column use.
 * Normal content DTO hiding is not a blanket media embargo: shared/uploader access is unchanged.
 */
import { and, eq, ne, sql } from "drizzle-orm";
import { integer, timestamp, varchar } from "drizzle-orm/pg-core";
import { circlesApp, posts } from "../drizzle/schema";
import {
  contentTakedowns,
  type TakedownSource,
  type TakedownTargetType,
} from "../drizzle/safety-schema";
import {
  REMOVED_CONTENT_HOLD_DAYS,
  type RemovedContentHold,
} from "../shared/removed-content-hold";
import { apiError } from "./api-error";
import type { CirclesDatabase, CirclesTransaction } from "./db";
import {
  APPROVED_PRODUCTS_MARKERS_SQL,
  APPROVED_PRODUCTS_READINESS_SQL,
} from "./_core/approved-products-operations-contract";

type Db = Pick<
  CirclesDatabase | CirclesTransaction,
  "execute" | "select" | "insert"
>;

/**
 * contentTakedowns without the 0060 columns. Drizzle names every declared column in an INSERT,
 * so until 0060 is applied takedowns are written through this narrower view. Writes only; it is
 * deliberately not exported from drizzle/ so schema tooling never sees a second table.
 */
const contentTakedownsBeforeHold = circlesApp.table("contentTakedowns", {
  id: integer("id").generatedByDefaultAsIdentity().primaryKey(),
  targetType: varchar("targetType", { length: 16 })
    .$type<TakedownTargetType>()
    .notNull(),
  targetId: integer("targetId").notNull(),
  reason: varchar("reason", { length: 500 }).notNull(),
  source: varchar("source", { length: 32 })
    .$type<TakedownSource>()
    .default("admin")
    .notNull(),
  takenDownBy: integer("takenDownBy"),
  createdAt: timestamp("createdAt", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

export const REMOVED_CONTENT_PURGED_MESSAGE =
  "This content was permanently deleted after its 90-day hold and can't be restored";
export const APPEAL_WINDOW_CLOSED_MESSAGE =
  "The appeal window for this removal has closed";

/** Fresh catalog proof, never cached across transactions or databases. */
export const REMOVED_CONTENT_HOLD_SCHEMA_MESSAGE =
  "Removed-content hold capability is incomplete or unavailable";

// Compatibility export for older tests/callers. There is deliberately no cache.
export function resetRemovedContentHoldProbe(): void {}

// Generated from the actually executed frozen b22 source catalog. This checks
// consumer tables, ordered columns/defaults/identities, all constraints/indexes,
// runtime-applicable RLS and effective necessary grants. Admin-only policies do
// not authorize the app and are independently checked by Admin's exact cohort.
const HOLD_CAPABILITY_SQL = String.raw`WITH expected AS (
 SELECT value AS item FROM jsonb_array_elements('[{"name":"activityItems","columns":[["id","integer",true,"d",null],["recipientId","integer",true,"",null],["actorId","integer",false,"",null],["kind","character varying(32)",true,"",null],["sourceId","integer",true,"",null],["circleId","integer",false,"",null],["postId","integer",false,"",null],["createdAt","timestamp with time zone",true,"","now()"],["readAt","timestamp with time zone",false,"",null]],"constraints":[["activityItems_actorId_fkey","f",true,"FOREIGN KEY (\"actorId\") REFERENCES circles_app.users(id) ON DELETE SET NULL"],["activityItems_circleId_fkey","f",true,"FOREIGN KEY (\"circleId\") REFERENCES circles_app.circles(id) ON DELETE SET NULL"],["activityItems_pkey","p",true,"PRIMARY KEY (id)"],["activityItems_postId_fkey","f",true,"FOREIGN KEY (\"postId\") REFERENCES circles_app.posts(id) ON DELETE SET NULL"],["activityItems_recipientId_fkey","f",true,"FOREIGN KEY (\"recipientId\") REFERENCES circles_app.users(id) ON DELETE CASCADE"],["activity_items_kind_check","c",true,"CHECK (kind::text = ANY (ARRAY[''comment_on_your_post''::character varying, ''membership_approved''::character varying, ''moderation_post_removed''::character varying, ''moderation_appeal_received''::character varying, ''moderation_appeal_decided''::character varying]::text[]))"],["activity_items_recipient_kind_source_unique","u",true,"UNIQUE (\"recipientId\", kind, \"sourceId\")"],["activity_items_source_id_positive_check","c",true,"CHECK (\"sourceId\" > 0)"],["activity_items_target_shape_check","c",true,"CHECK (kind::text <> ''membership_approved''::text OR \"postId\" IS NULL)"]],"indexes":[["activityItems_pkey","CREATE UNIQUE INDEX \"activityItems_pkey\" ON circles_app.\"activityItems\" USING btree (id)",true,true],["activity_items_actor_idx","CREATE INDEX activity_items_actor_idx ON circles_app.\"activityItems\" USING btree (\"actorId\")",true,true],["activity_items_circle_idx","CREATE INDEX activity_items_circle_idx ON circles_app.\"activityItems\" USING btree (\"circleId\")",true,true],["activity_items_post_idx","CREATE INDEX activity_items_post_idx ON circles_app.\"activityItems\" USING btree (\"postId\")",true,true],["activity_items_recipient_id_desc_idx","CREATE INDEX activity_items_recipient_id_desc_idx ON circles_app.\"activityItems\" USING btree (\"recipientId\", id DESC)",true,true],["activity_items_recipient_kind_source_unique","CREATE UNIQUE INDEX activity_items_recipient_kind_source_unique ON circles_app.\"activityItems\" USING btree (\"recipientId\", kind, \"sourceId\")",true,true],["activity_items_recipient_unread_idx","CREATE INDEX activity_items_recipient_unread_idx ON circles_app.\"activityItems\" USING btree (\"recipientId\", id DESC) WHERE (\"readAt\" IS NULL)",true,true]],"policies":[["circles_app_deny_anon_authenticated","RESTRICTIVE","{anon,authenticated}","ALL","false","false"],["runtime_activity_items_policy","PERMISSIVE","{circles_app_runtime}","ALL","true","true"]]},{"name":"circles","columns":[["id","integer",true,"d",null],["ownerId","integer",true,"",null],["name","character varying(140)",true,"",null],["description","text",true,"",null],["category","character varying(80)",true,"",null],["privacy","circles_app.circle_privacy",true,"","''public''::circles_app.circle_privacy"],["image","character varying(2048)",true,"","''''::character varying"],["color","character varying(32)",true,"","''#ED604A''::character varying"],["createdAt","timestamp with time zone",true,"","now()"],["updatedAt","timestamp with time zone",true,"","now()"],["welcomeMessage","text",true,"","''''::text"],["rules","jsonb",true,"","''[]''::jsonb"],["pinnedPostId","integer",false,"",null],["space","character varying(8)",false,"",null]],"constraints":[["circles_home_pinned_post_id_fkey","f",true,"FOREIGN KEY (\"pinnedPostId\") REFERENCES circles_app.posts(id) ON DELETE SET NULL"],["circles_home_pinned_post_id_positive_check","c",true,"CHECK (\"pinnedPostId\" IS NULL OR \"pinnedPostId\" > 0)"],["circles_home_rules_check","c",true,"CHECK (\nCASE\n    WHEN jsonb_typeof(rules) = ''array''::text THEN jsonb_array_length(rules) <= 10 AND NOT jsonb_path_exists(rules, ''$[*]?((((@.type() != \"string\" || @ like_regex \"^.{150}.{150}.\" flag \"s\") || @ like_regex \"[\\r\\n]\") || @ like_regex \"^[\\t-\\r \u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]|[\\t-\\r \u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]$\") || @ like_regex \"^[\\t-\\r \u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]*$\")''::jsonpath) AND ((rules ->> 0) IS NULL OR (rules ->> 1) IS NULL OR translate(btrim(rules ->> 0), ''ABCDEFGHIJKLMNOPQRSTUVWXYZ''::text, ''abcdefghijklmnopqrstuvwxyz''::text) <> translate(btrim(rules ->> 1), ''ABCDEFGHIJKLMNOPQRSTUVWXYZ''::text, ''abcdefghijklmnopqrstuvwxyz''::text)) AND ((rules ->> 0) IS NULL OR (rules ->> 2) IS NULL OR translate(btrim(rules ->> 0), ''ABCDEFGHIJKLMNOPQRSTUVWXYZ''::text, ''abcdefghijklmnopqrstuvwxyz''::text) <> translate(btrim(rules ->> 2), ''ABCDEFGHIJKLMNOPQRSTUVWXYZ''::text, ''abcdefghijklmnopqrstuvwxyz''::text)) AND ((rules ->> 0) IS NULL OR (rules ->> 3) IS NULL OR translate(btrim(rules ->> 0), ''ABCDEFGHIJKLMNOPQRSTUVWXYZ''::text, ''abcdefghijklmnopqrstuvwxyz''::text) <> translate(btrim(rules ->> 3), ''ABCDEFGHIJKLMNOPQRSTUVWXYZ''::text, ''abcdefghijklmnopqrstuvwxyz''::text)) AND ((rules ->> 0) IS NULL OR (rules ->> 4) IS NULL OR translate(btrim(rules ->> 0), ''ABCDEFGHIJKLMNOPQRSTUVWXYZ''::text, ''abcdefghijklmnopqrstuvwxyz''::text) <> translate(btrim(rules ->> 4), ''ABCDEFGHIJKLMNOPQRSTUVWXYZ''::text, ''abcdefghijklmnopqrstuvwxyz''::text)) AND ((rules ->> 0) IS NULL OR (rules ->> 5) IS NULL OR translate(btrim(rules ->> 0), ''ABCDEFGHIJKLMNOPQRSTUVWXYZ''::text, ''abcdefghijklmnopqrstuvwxyz''::text) <> translate(btrim(rules ->> 5), ''ABCDEFGHIJKLMNOPQRSTUVWXYZ''::text, ''abcdefghijklmnopqrstuvwxyz''::text)) AND ((rules ->> 0) IS NULL OR (rules ->> 6) IS NULL OR translate(btrim(rules ->> 0), ''ABCDEFGHIJKLMNOPQRSTUVWXYZ''::text, ''abcdefghijklmnopqrstuvwxyz''::text) <> translate(btrim(rules ->> 6), ''ABCDEFGHIJKLMNOPQRSTUVWXYZ''::text, ''abcdefghijklmnopqrstuvwxyz''::text)) AND ((rules ->> 0) IS NULL OR (rules ->> 7) IS NULL OR translate(btrim(rules ->> 0), ''ABCDEFGHIJKLMNOPQRSTUVWXYZ''::text, ''abcdefghijklmnopqrstuvwxyz''::text) <> translate(btrim(rules ->> 7), ''ABCDEFGHIJKLMNOPQRSTUVWXYZ''::text, ''abcdefghijklmnopqrstuvwxyz''::text)) AND ((rules ->> 0) IS NULL OR (rules ->> 8) IS NULL OR translate(btrim(rules ->> 0), ''ABCDEFGHIJKLMNOPQRSTUVWXYZ''::text, ''abcdefghijklmnopqrstuvwxyz''::text) <> translate(btrim(rules ->> 8), ''ABCDEFGHIJKLMNOPQRSTUVWXYZ''::text, ''abcdefghijklmnopqrstuvwxyz''::text)) AND ((rules ->> 0) IS NULL OR (rules ->> 9) IS NULL OR translate(btrim(rules ->> 0), ''ABCDEFGHIJKLMNOPQRSTUVWXYZ''::text, ''abcdefghijklmnopqrstuvwxyz''::text) <> translate(btrim(rules ->> 9), ''ABCDEFGHIJKLMNOPQRSTUVWXYZ''::text, ''abcdefghijklmnopqrstuvwxyz''::text)) AND ((rules ->> 1) IS NULL OR (rules ->> 2) IS NULL OR translate(btrim(rules ->> 1), ''ABCDEFGHIJKLMNOPQRSTUVWXYZ''::text, ''abcdefghijklmnopqrstuvwxyz''::text) <> translate(btrim(rules ->> 2), ''ABCDEFGHIJKLMNOPQRSTUVWXYZ''::text, ''abcdefghijklmnopqrstuvwxyz''::text)) AND ((rules ->> 1) IS NULL OR (rules ->> 3) IS NULL OR translate(btrim(rules ->> 1), ''ABCDEFGHIJKLMNOPQRSTUVWXYZ''::text, ''abcdefghijklmnopqrstuvwxyz''::text) <> translate(btrim(rules ->> 3), ''ABCDEFGHIJKLMNOPQRSTUVWXYZ''::text, ''abcdefghijklmnopqrstuvwxyz''::text)) AND ((rules ->> 1) IS NULL OR (rules ->> 4) IS NULL OR translate(btrim(rules ->> 1), ''ABCDEFGHIJKLMNOPQRSTUVWXYZ''::text, ''abcdefghijklmnopqrstuvwxyz''::text) <> translate(btrim(rules ->> 4), ''ABCDEFGHIJKLMNOPQRSTUVWXYZ''::text, ''abcdefghijklmnopqrstuvwxyz''::text)) AND ((rules ->> 1) IS NULL OR (rules ->> 5) IS NULL OR translate(btrim(rules ->> 1), ''ABCDEFGHIJKLMNOPQRSTUVWXYZ''::text, ''abcdefghijklmnopqrstuvwxyz''::text) <> translate(btrim(rules ->> 5), ''ABCDEFGHIJKLMNOPQRSTUVWXYZ''::text, ''abcdefghijklmnopqrstuvwxyz''::text)) AND ((rules ->> 1) IS NULL OR (rules ->> 6) IS NULL OR translate(btrim(rules ->> 1), ''ABCDEFGHIJKLMNOPQRSTUVWXYZ''::text, ''abcdefghijklmnopqrstuvwxyz''::text) <> translate(btrim(rules ->> 6), ''ABCDEFGHIJKLMNOPQRSTUVWXYZ''::text, ''abcdefghijklmnopqrstuvwxyz''::text)) AND ((rules ->> 1) IS NULL OR (rules ->> 7) IS NULL OR translate(btrim(rules ->> 1), ''ABCDEFGHIJKLMNOPQRSTUVWXYZ''::text, ''abcdefghijklmnopqrstuvwxyz''::text) <> translate(btrim(rules ->> 7), ''ABCDEFGHIJKLMNOPQRSTUVWXYZ''::text, ''abcdefghijklmnopqrstuvwxyz''::text)) AND ((rules ->> 1) IS NULL OR (rules ->> 8) IS NULL OR translate(btrim(rules ->> 1), ''ABCDEFGHIJKLMNOPQRSTUVWXYZ''::text, ''abcdefghijklmnopqrstuvwxyz''::text) <> translate(btrim(rules ->> 8), ''ABCDEFGHIJKLMNOPQRSTUVWXYZ''::text, ''abcdefghijklmnopqrstuvwxyz''::text)) AND ((rules ->> 1) IS NULL OR (rules ->> 9) IS NULL OR translate(btrim(rules ->> 1), ''ABCDEFGHIJKLMNOPQRSTUVWXYZ''::text, ''abcdefghijklmnopqrstuvwxyz''::text) <> translate(btrim(rules ->> 9), ''ABCDEFGHIJKLMNOPQRSTUVWXYZ''::text, ''abcdefghijklmnopqrstuvwxyz''::text)) AND ((rules ->> 2) IS NULL OR (rules ->> 3) IS NULL OR translate(btrim(rules ->> 2), ''ABCDEFGHIJKLMNOPQRSTUVWXYZ''::text, ''abcdefghijklmnopqrstuvwxyz''::text) <> translate(btrim(rules ->> 3), ''ABCDEFGHIJKLMNOPQRSTUVWXYZ''::text, ''abcdefghijklmnopqrstuvwxyz''::text)) AND ((rules ->> 2) IS NULL OR (rules ->> 4) IS NULL OR translate(btrim(rules ->> 2), ''ABCDEFGHIJKLMNOPQRSTUVWXYZ''::text, ''abcdefghijklmnopqrstuvwxyz''::text) <> translate(btrim(rules ->> 4), ''ABCDEFGHIJKLMNOPQRSTUVWXYZ''::text, ''abcdefghijklmnopqrstuvwxyz''::text)) AND ((rules ->> 2) IS NULL OR (rules ->> 5) IS NULL OR translate(btrim(rules ->> 2), ''ABCDEFGHIJKLMNOPQRSTUVWXYZ''::text, ''abcdefghijklmnopqrstuvwxyz''::text) <> translate(btrim(rules ->> 5), ''ABCDEFGHIJKLMNOPQRSTUVWXYZ''::text, ''abcdefghijklmnopqrstuvwxyz''::text)) AND ((rules ->> 2) IS NULL OR (rules ->> 6) IS NULL OR translate(btrim(rules ->> 2), ''ABCDEFGHIJKLMNOPQRSTUVWXYZ''::text, ''abcdefghijklmnopqrstuvwxyz''::text) <> translate(btrim(rules ->> 6), ''ABCDEFGHIJKLMNOPQRSTUVWXYZ''::text, ''abcdefghijklmnopqrstuvwxyz''::text)) AND ((rules ->> 2) IS NULL OR (rules ->> 7) IS NULL OR translate(btrim(rules ->> 2), ''ABCDEFGHIJKLMNOPQRSTUVWXYZ''::text, ''abcdefghijklmnopqrstuvwxyz''::text) <> translate(btrim(rules ->> 7), ''ABCDEFGHIJKLMNOPQRSTUVWXYZ''::text, ''abcdefghijklmnopqrstuvwxyz''::text)) AND ((rules ->> 2) IS NULL OR (rules ->> 8) IS NULL OR translate(btrim(rules ->> 2), ''ABCDEFGHIJKLMNOPQRSTUVWXYZ''::text, ''abcdefghijklmnopqrstuvwxyz''::text) <> translate(btrim(rules ->> 8), ''ABCDEFGHIJKLMNOPQRSTUVWXYZ''::text, ''abcdefghijklmnopqrstuvwxyz''::text)) AND ((rules ->> 2) IS NULL OR (rules ->> 9) IS NULL OR translate(btrim(rules ->> 2), ''ABCDEFGHIJKLMNOPQRSTUVWXYZ''::text, ''abcdefghijklmnopqrstuvwxyz''::text) <> translate(btrim(rules ->> 9), ''ABCDEFGHIJKLMNOPQRSTUVWXYZ''::text, ''abcdefghijklmnopqrstuvwxyz''::text)) AND ((rules ->> 3) IS NULL OR (rules ->> 4) IS NULL OR translate(btrim(rules ->> 3), ''ABCDEFGHIJKLMNOPQRSTUVWXYZ''::text, ''abcdefghijklmnopqrstuvwxyz''::text) <> translate(btrim(rules ->> 4), ''ABCDEFGHIJKLMNOPQRSTUVWXYZ''::text, ''abcdefghijklmnopqrstuvwxyz''::text)) AND ((rules ->> 3) IS NULL OR (rules ->> 5) IS NULL OR translate(btrim(rules ->> 3), ''ABCDEFGHIJKLMNOPQRSTUVWXYZ''::text, ''abcdefghijklmnopqrstuvwxyz''::text) <> translate(btrim(rules ->> 5), ''ABCDEFGHIJKLMNOPQRSTUVWXYZ''::text, ''abcdefghijklmnopqrstuvwxyz''::text)) AND ((rules ->> 3) IS NULL OR (rules ->> 6) IS NULL OR translate(btrim(rules ->> 3), ''ABCDEFGHIJKLMNOPQRSTUVWXYZ''::text, ''abcdefghijklmnopqrstuvwxyz''::text) <> translate(btrim(rules ->> 6), ''ABCDEFGHIJKLMNOPQRSTUVWXYZ''::text, ''abcdefghijklmnopqrstuvwxyz''::text)) AND ((rules ->> 3) IS NULL OR (rules ->> 7) IS NULL OR translate(btrim(rules ->> 3), ''ABCDEFGHIJKLMNOPQRSTUVWXYZ''::text, ''abcdefghijklmnopqrstuvwxyz''::text) <> translate(btrim(rules ->> 7), ''ABCDEFGHIJKLMNOPQRSTUVWXYZ''::text, ''abcdefghijklmnopqrstuvwxyz''::text)) AND ((rules ->> 3) IS NULL OR (rules ->> 8) IS NULL OR translate(btrim(rules ->> 3), ''ABCDEFGHIJKLMNOPQRSTUVWXYZ''::text, ''abcdefghijklmnopqrstuvwxyz''::text) <> translate(btrim(rules ->> 8), ''ABCDEFGHIJKLMNOPQRSTUVWXYZ''::text, ''abcdefghijklmnopqrstuvwxyz''::text)) AND ((rules ->> 3) IS NULL OR (rules ->> 9) IS NULL OR translate(btrim(rules ->> 3), ''ABCDEFGHIJKLMNOPQRSTUVWXYZ''::text, ''abcdefghijklmnopqrstuvwxyz''::text) <> translate(btrim(rules ->> 9), ''ABCDEFGHIJKLMNOPQRSTUVWXYZ''::text, ''abcdefghijklmnopqrstuvwxyz''::text)) AND ((rules ->> 4) IS NULL OR (rules ->> 5) IS NULL OR translate(btrim(rules ->> 4), ''ABCDEFGHIJKLMNOPQRSTUVWXYZ''::text, ''abcdefghijklmnopqrstuvwxyz''::text) <> translate(btrim(rules ->> 5), ''ABCDEFGHIJKLMNOPQRSTUVWXYZ''::text, ''abcdefghijklmnopqrstuvwxyz''::text)) AND ((rules ->> 4) IS NULL OR (rules ->> 6) IS NULL OR translate(btrim(rules ->> 4), ''ABCDEFGHIJKLMNOPQRSTUVWXYZ''::text, ''abcdefghijklmnopqrstuvwxyz''::text) <> translate(btrim(rules ->> 6), ''ABCDEFGHIJKLMNOPQRSTUVWXYZ''::text, ''abcdefghijklmnopqrstuvwxyz''::text)) AND ((rules ->> 4) IS NULL OR (rules ->> 7) IS NULL OR translate(btrim(rules ->> 4), ''ABCDEFGHIJKLMNOPQRSTUVWXYZ''::text, ''abcdefghijklmnopqrstuvwxyz''::text) <> translate(btrim(rules ->> 7), ''ABCDEFGHIJKLMNOPQRSTUVWXYZ''::text, ''abcdefghijklmnopqrstuvwxyz''::text)) AND ((rules ->> 4) IS NULL OR (rules ->> 8) IS NULL OR translate(btrim(rules ->> 4), ''ABCDEFGHIJKLMNOPQRSTUVWXYZ''::text, ''abcdefghijklmnopqrstuvwxyz''::text) <> translate(btrim(rules ->> 8), ''ABCDEFGHIJKLMNOPQRSTUVWXYZ''::text, ''abcdefghijklmnopqrstuvwxyz''::text)) AND ((rules ->> 4) IS NULL OR (rules ->> 9) IS NULL OR translate(btrim(rules ->> 4), ''ABCDEFGHIJKLMNOPQRSTUVWXYZ''::text, ''abcdefghijklmnopqrstuvwxyz''::text) <> translate(btrim(rules ->> 9), ''ABCDEFGHIJKLMNOPQRSTUVWXYZ''::text, ''abcdefghijklmnopqrstuvwxyz''::text)) AND ((rules ->> 5) IS NULL OR (rules ->> 6) IS NULL OR translate(btrim(rules ->> 5), ''ABCDEFGHIJKLMNOPQRSTUVWXYZ''::text, ''abcdefghijklmnopqrstuvwxyz''::text) <> translate(btrim(rules ->> 6), ''ABCDEFGHIJKLMNOPQRSTUVWXYZ''::text, ''abcdefghijklmnopqrstuvwxyz''::text)) AND ((rules ->> 5) IS NULL OR (rules ->> 7) IS NULL OR translate(btrim(rules ->> 5), ''ABCDEFGHIJKLMNOPQRSTUVWXYZ''::text, ''abcdefghijklmnopqrstuvwxyz''::text) <> translate(btrim(rules ->> 7), ''ABCDEFGHIJKLMNOPQRSTUVWXYZ''::text, ''abcdefghijklmnopqrstuvwxyz''::text)) AND ((rules ->> 5) IS NULL OR (rules ->> 8) IS NULL OR translate(btrim(rules ->> 5), ''ABCDEFGHIJKLMNOPQRSTUVWXYZ''::text, ''abcdefghijklmnopqrstuvwxyz''::text) <> translate(btrim(rules ->> 8), ''ABCDEFGHIJKLMNOPQRSTUVWXYZ''::text, ''abcdefghijklmnopqrstuvwxyz''::text)) AND ((rules ->> 5) IS NULL OR (rules ->> 9) IS NULL OR translate(btrim(rules ->> 5), ''ABCDEFGHIJKLMNOPQRSTUVWXYZ''::text, ''abcdefghijklmnopqrstuvwxyz''::text) <> translate(btrim(rules ->> 9), ''ABCDEFGHIJKLMNOPQRSTUVWXYZ''::text, ''abcdefghijklmnopqrstuvwxyz''::text)) AND ((rules ->> 6) IS NULL OR (rules ->> 7) IS NULL OR translate(btrim(rules ->> 6), ''ABCDEFGHIJKLMNOPQRSTUVWXYZ''::text, ''abcdefghijklmnopqrstuvwxyz''::text) <> translate(btrim(rules ->> 7), ''ABCDEFGHIJKLMNOPQRSTUVWXYZ''::text, ''abcdefghijklmnopqrstuvwxyz''::text)) AND ((rules ->> 6) IS NULL OR (rules ->> 8) IS NULL OR translate(btrim(rules ->> 6), ''ABCDEFGHIJKLMNOPQRSTUVWXYZ''::text, ''abcdefghijklmnopqrstuvwxyz''::text) <> translate(btrim(rules ->> 8), ''ABCDEFGHIJKLMNOPQRSTUVWXYZ''::text, ''abcdefghijklmnopqrstuvwxyz''::text)) AND ((rules ->> 6) IS NULL OR (rules ->> 9) IS NULL OR translate(btrim(rules ->> 6), ''ABCDEFGHIJKLMNOPQRSTUVWXYZ''::text, ''abcdefghijklmnopqrstuvwxyz''::text) <> translate(btrim(rules ->> 9), ''ABCDEFGHIJKLMNOPQRSTUVWXYZ''::text, ''abcdefghijklmnopqrstuvwxyz''::text)) AND ((rules ->> 7) IS NULL OR (rules ->> 8) IS NULL OR translate(btrim(rules ->> 7), ''ABCDEFGHIJKLMNOPQRSTUVWXYZ''::text, ''abcdefghijklmnopqrstuvwxyz''::text) <> translate(btrim(rules ->> 8), ''ABCDEFGHIJKLMNOPQRSTUVWXYZ''::text, ''abcdefghijklmnopqrstuvwxyz''::text)) AND ((rules ->> 7) IS NULL OR (rules ->> 9) IS NULL OR translate(btrim(rules ->> 7), ''ABCDEFGHIJKLMNOPQRSTUVWXYZ''::text, ''abcdefghijklmnopqrstuvwxyz''::text) <> translate(btrim(rules ->> 9), ''ABCDEFGHIJKLMNOPQRSTUVWXYZ''::text, ''abcdefghijklmnopqrstuvwxyz''::text)) AND ((rules ->> 8) IS NULL OR (rules ->> 9) IS NULL OR translate(btrim(rules ->> 8), ''ABCDEFGHIJKLMNOPQRSTUVWXYZ''::text, ''abcdefghijklmnopqrstuvwxyz''::text) <> translate(btrim(rules ->> 9), ''ABCDEFGHIJKLMNOPQRSTUVWXYZ''::text, ''abcdefghijklmnopqrstuvwxyz''::text))\n    ELSE false\nEND)"],["circles_home_welcome_message_check","c",true,"CHECK (char_length(\"welcomeMessage\") <= 2000)"],["circles_ownerId_fkey","f",true,"FOREIGN KEY (\"ownerId\") REFERENCES circles_app.users(id) ON DELETE RESTRICT"],["circles_pkey","p",true,"PRIMARY KEY (id)"],["circles_space_check","c",true,"CHECK (space IS NULL OR (space::text = ANY (ARRAY[''teen''::character varying, ''adult''::character varying]::text[])))"]],"indexes":[["circles_category_idx","CREATE INDEX circles_category_idx ON circles_app.circles USING btree (category)",true,true],["circles_owner_idx","CREATE INDEX circles_owner_idx ON circles_app.circles USING btree (\"ownerId\")",true,true],["circles_pkey","CREATE UNIQUE INDEX circles_pkey ON circles_app.circles USING btree (id)",true,true],["circles_space_idx","CREATE INDEX circles_space_idx ON circles_app.circles USING btree (space)",true,true]],"policies":[["circles_app_deny_anon_authenticated","RESTRICTIVE","{anon,authenticated}","ALL","false","false"],["runtime_circles_policy","PERMISSIVE","{circles_app_runtime}","ALL","true","true"]]},{"name":"comments","columns":[["id","integer",true,"d",null],["postId","integer",true,"",null],["authorId","integer",true,"",null],["text","text",true,"",null],["createdAt","timestamp with time zone",true,"","now()"],["updatedAt","timestamp with time zone",true,"","now()"]],"constraints":[["comments_authorId_fkey","f",true,"FOREIGN KEY (\"authorId\") REFERENCES circles_app.users(id) ON DELETE CASCADE"],["comments_pkey","p",true,"PRIMARY KEY (id)"],["comments_postId_fkey","f",true,"FOREIGN KEY (\"postId\") REFERENCES circles_app.posts(id) ON DELETE CASCADE"]],"indexes":[["comments_pkey","CREATE UNIQUE INDEX comments_pkey ON circles_app.comments USING btree (id)",true,true],["comments_post_created_idx","CREATE INDEX comments_post_created_idx ON circles_app.comments USING btree (\"postId\", \"createdAt\")",true,true]],"policies":[["circles_app_deny_anon_authenticated","RESTRICTIVE","{anon,authenticated}","ALL","false","false"],["runtime_comments_policy","PERMISSIVE","{circles_app_runtime}","ALL","true","true"]]},{"name":"contentTakedowns","columns":[["id","integer",true,"d",null],["targetType","character varying(16)",true,"",null],["targetId","integer",true,"",null],["reason","character varying(500)",true,"",null],["takenDownBy","integer",false,"",null],["createdAt","timestamp with time zone",true,"","now()"],["source","character varying(32)",true,"","''admin''::character varying"],["purgeAfter","timestamp with time zone",true,"","(now() + ''90 days''::interval)"],["purgedAt","timestamp with time zone",false,"",null]],"constraints":[["contentTakedowns_pkey","p",true,"PRIMARY KEY (id)"],["contentTakedowns_takenDownBy_fkey","f",true,"FOREIGN KEY (\"takenDownBy\") REFERENCES circles_app.users(id) ON DELETE SET NULL"],["content_takedowns_purged_after_created_check","c",true,"CHECK (\"purgedAt\" IS NULL OR \"purgedAt\" >= \"createdAt\")"],["content_takedowns_source_check","c",true,"CHECK (source::text = ANY (ARRAY[''admin''::character varying, ''circle_moderation''::character varying, ''moderator_removed''::character varying, ''author_deleted''::character varying]::text[]))"],["content_takedowns_target_type_check","c",true,"CHECK (\"targetType\"::text = ANY (ARRAY[''post''::character varying, ''comment''::character varying, ''message''::character varying, ''live_stream''::character varying, ''story''::character varying]::text[]))"],["content_takedowns_target_unique","u",true,"UNIQUE (\"targetType\", \"targetId\")"]],"indexes":[["contentTakedowns_pkey","CREATE UNIQUE INDEX \"contentTakedowns_pkey\" ON circles_app.\"contentTakedowns\" USING btree (id)",true,true],["content_takedowns_purge_due_idx","CREATE INDEX content_takedowns_purge_due_idx ON circles_app.\"contentTakedowns\" USING btree (\"purgeAfter\") WHERE (\"purgedAt\" IS NULL)",true,true],["content_takedowns_taken_down_by_idx","CREATE INDEX content_takedowns_taken_down_by_idx ON circles_app.\"contentTakedowns\" USING btree (\"takenDownBy\")",true,true],["content_takedowns_target_unique","CREATE UNIQUE INDEX content_takedowns_target_unique ON circles_app.\"contentTakedowns\" USING btree (\"targetType\", \"targetId\")",true,true]],"policies":[["circles_app_deny_anon_authenticated","RESTRICTIVE","{anon,authenticated}","ALL","false","false"],["runtime_content_takedowns_policy","PERMISSIVE","{circles_app_runtime}","ALL","true","true"]]},{"name":"mediaDeletionJobs","columns":[["id","integer",true,"d",null],["storageKey","character varying(1024)",true,"",null],["reason","character varying(32)",true,"",null],["status","character varying(16)",true,"","''pending''::character varying"],["attempts","integer",true,"","0"],["nextAttemptAt","timestamp with time zone",true,"","now()"],["createdAt","timestamp with time zone",true,"","now()"],["confirmedAt","timestamp with time zone",false,"",null]],"constraints":[["mediaDeletionJobs_pkey","p",true,"PRIMARY KEY (id)"]],"indexes":[["mediaDeletionJobs_pkey","CREATE UNIQUE INDEX \"mediaDeletionJobs_pkey\" ON circles_app.\"mediaDeletionJobs\" USING btree (id)",true,true],["media_deletion_jobs_due_idx","CREATE INDEX media_deletion_jobs_due_idx ON circles_app.\"mediaDeletionJobs\" USING btree (status, \"nextAttemptAt\")",true,true],["media_deletion_jobs_storage_key_unique","CREATE UNIQUE INDEX media_deletion_jobs_storage_key_unique ON circles_app.\"mediaDeletionJobs\" USING btree (\"storageKey\")",true,true]],"policies":[["circles_app_deny_anon_authenticated","RESTRICTIVE","{anon,authenticated}","ALL","false","false"],["runtime_media_deletion_jobs_policy","PERMISSIVE","{circles_app_runtime}","ALL","true","true"]]},{"name":"moderationAppeals","columns":[["id","integer",true,"d",null],["caseId","integer",true,"",null],["authorId","integer",false,"",null],["reason","character varying(500)",true,"",null],["status","character varying(16)",true,"","''pending''::character varying"],["createdAt","timestamp with time zone",true,"","now()"],["decidedById","integer",false,"",null],["decidedAt","timestamp with time zone",false,"",null],["decisionNote","character varying(500)",false,"",null]],"constraints":[["moderationAppeals_authorId_fkey","f",true,"FOREIGN KEY (\"authorId\") REFERENCES circles_app.users(id) ON DELETE SET NULL"],["moderationAppeals_caseId_fkey","f",true,"FOREIGN KEY (\"caseId\") REFERENCES circles_app.\"moderationCases\"(id) ON DELETE CASCADE"],["moderationAppeals_decidedById_fkey","f",true,"FOREIGN KEY (\"decidedById\") REFERENCES circles_app.users(id) ON DELETE SET NULL"],["moderationAppeals_pkey","p",true,"PRIMARY KEY (id)"],["moderation_appeals_status_check","c",true,"CHECK (status::text = ANY (ARRAY[''pending''::character varying, ''upheld''::character varying, ''overturned''::character varying]::text[]))"]],"indexes":[["moderationAppeals_pkey","CREATE UNIQUE INDEX \"moderationAppeals_pkey\" ON circles_app.\"moderationAppeals\" USING btree (id)",true,true],["moderation_appeals_author_id_idx","CREATE INDEX moderation_appeals_author_id_idx ON circles_app.\"moderationAppeals\" USING btree (\"authorId\")",true,true],["moderation_appeals_case_unique","CREATE UNIQUE INDEX moderation_appeals_case_unique ON circles_app.\"moderationAppeals\" USING btree (\"caseId\")",true,true],["moderation_appeals_decided_by_id_idx","CREATE INDEX moderation_appeals_decided_by_id_idx ON circles_app.\"moderationAppeals\" USING btree (\"decidedById\")",true,true],["moderation_appeals_status_idx","CREATE INDEX moderation_appeals_status_idx ON circles_app.\"moderationAppeals\" USING btree (status)",true,true]],"policies":[["circles_app_deny_anon_authenticated","RESTRICTIVE","{anon,authenticated}","ALL","false","false"],["runtime_moderation_appeals_policy","PERMISSIVE","{circles_app_runtime}","ALL","true","true"]]},{"name":"moderationCases","columns":[["id","integer",true,"d",null],["circleId","integer",true,"",null],["postId","integer",false,"",null],["sourcePostId","integer",true,"",null],["subjectUserId","integer",false,"",null],["status","character varying(16)",true,"","''open''::character varying"],["reportCount","integer",true,"",null],["reasons","jsonb",true,"","''[]''::jsonb"],["createdAt","timestamp with time zone",true,"","now()"],["lastReportedAt","timestamp with time zone",true,"","now()"],["resolvedAt","timestamp with time zone",false,"",null]],"constraints":[["moderationCases_circleId_fkey","f",true,"FOREIGN KEY (\"circleId\") REFERENCES circles_app.circles(id) ON DELETE CASCADE"],["moderationCases_pkey","p",true,"PRIMARY KEY (id)"],["moderationCases_postId_fkey","f",true,"FOREIGN KEY (\"postId\") REFERENCES circles_app.posts(id) ON DELETE SET NULL"],["moderationCases_subjectUserId_fkey","f",true,"FOREIGN KEY (\"subjectUserId\") REFERENCES circles_app.users(id) ON DELETE SET NULL"],["moderation_cases_circle_source_post_unique","u",true,"UNIQUE (\"circleId\", \"sourcePostId\")"],["moderation_cases_reasons_array_check","c",true,"CHECK (jsonb_typeof(reasons) = ''array''::text AND jsonb_array_length(reasons) <= 20)"],["moderation_cases_report_count_positive_check","c",true,"CHECK (\"reportCount\" > 0)"],["moderation_cases_source_post_positive_check","c",true,"CHECK (\"sourcePostId\" > 0)"],["moderation_cases_status_check","c",true,"CHECK (status::text = ANY (ARRAY[''open''::character varying, ''kept''::character varying, ''removed''::character varying]::text[]))"]],"indexes":[["moderationCases_pkey","CREATE UNIQUE INDEX \"moderationCases_pkey\" ON circles_app.\"moderationCases\" USING btree (id)",true,true],["moderation_cases_circle_source_post_unique","CREATE UNIQUE INDEX moderation_cases_circle_source_post_unique ON circles_app.\"moderationCases\" USING btree (\"circleId\", \"sourcePostId\")",true,true],["moderation_cases_circle_status_id_idx","CREATE INDEX moderation_cases_circle_status_id_idx ON circles_app.\"moderationCases\" USING btree (\"circleId\", status, id DESC)",true,true],["moderation_cases_post_idx","CREATE INDEX moderation_cases_post_idx ON circles_app.\"moderationCases\" USING btree (\"postId\")",true,true]],"policies":[["circles_app_deny_anon_authenticated","RESTRICTIVE","{anon,authenticated}","ALL","false","false"],["runtime_moderation_cases_policy","PERMISSIVE","{circles_app_runtime}","ALL","true","true"]]},{"name":"postVideoPosters","columns":[["postId","integer",true,"",null],["poster","character varying(2048)",true,"",null],["createdAt","timestamp with time zone",true,"","now()"]],"constraints":[["postVideoPosters_pkey","p",true,"PRIMARY KEY (\"postId\")"],["postVideoPosters_postId_fkey","f",true,"FOREIGN KEY (\"postId\") REFERENCES circles_app.posts(id) ON DELETE CASCADE"],["post_video_posters_poster_check","c",true,"CHECK (poster::text ~~ ''/media/social-encrypted/%''::text)"]],"indexes":[["postVideoPosters_pkey","CREATE UNIQUE INDEX \"postVideoPosters_pkey\" ON circles_app.\"postVideoPosters\" USING btree (\"postId\")",true,true],["post_video_posters_poster_idx","CREATE INDEX post_video_posters_poster_idx ON circles_app.\"postVideoPosters\" USING btree (poster)",true,true]],"policies":[["circles_app_deny_anon_authenticated","RESTRICTIVE","{anon,authenticated}","ALL","false","false"],["runtime_post_video_posters_policy","PERMISSIVE","{circles_app_runtime}","ALL","true","true"]]},{"name":"posts","columns":[["id","integer",true,"d",null],["authorId","integer",true,"",null],["circleId","integer",false,"",null],["text","text",true,"",null],["media","character varying(2048)",false,"",null],["mediaType","circles_app.media_type",true,"","''text''::circles_app.media_type"],["createdAt","timestamp with time zone",true,"","now()"],["updatedAt","timestamp with time zone",true,"","now()"],["space","character varying(8)",false,"",null]],"constraints":[["posts_authorId_fkey","f",true,"FOREIGN KEY (\"authorId\") REFERENCES circles_app.users(id) ON DELETE CASCADE"],["posts_circleId_fkey","f",true,"FOREIGN KEY (\"circleId\") REFERENCES circles_app.circles(id) ON DELETE CASCADE"],["posts_pkey","p",true,"PRIMARY KEY (id)"],["posts_space_check","c",true,"CHECK (space IS NULL OR (space::text = ANY (ARRAY[''teen''::character varying, ''adult''::character varying]::text[])))"]],"indexes":[["posts_author_created_idx","CREATE INDEX posts_author_created_idx ON circles_app.posts USING btree (\"authorId\", \"createdAt\")",true,true],["posts_circle_created_idx","CREATE INDEX posts_circle_created_idx ON circles_app.posts USING btree (\"circleId\", \"createdAt\")",true,true],["posts_created_at_idx","CREATE INDEX posts_created_at_idx ON circles_app.posts USING btree (\"createdAt\")",true,true],["posts_pkey","CREATE UNIQUE INDEX posts_pkey ON circles_app.posts USING btree (id)",true,true]],"policies":[["circles_app_deny_anon_authenticated","RESTRICTIVE","{anon,authenticated}","ALL","false","false"],["runtime_posts_policy","PERMISSIVE","{circles_app_runtime}","ALL","true","true"]]},{"name":"safetyAdminActions","columns":[["id","integer",true,"d",null],["adminId","integer",false,"",null],["action","character varying(16)",true,"",null],["targetType","character varying(16)",true,"",null],["targetId","integer",true,"",null],["reportId","integer",false,"",null],["note","character varying(500)",false,"",null],["createdAt","timestamp with time zone",true,"","now()"]],"constraints":[["safetyAdminActions_adminId_fkey","f",true,"FOREIGN KEY (\"adminId\") REFERENCES circles_app.users(id) ON DELETE SET NULL"],["safetyAdminActions_pkey","p",true,"PRIMARY KEY (id)"],["safety_admin_actions_action_check","c",true,"CHECK (action::text = ANY (ARRAY[''dismiss''::character varying, ''takedown''::character varying, ''restore''::character varying, ''suspend''::character varying, ''unsuspend''::character varying, ''purge''::character varying]::text[]))"]],"indexes":[["safetyAdminActions_pkey","CREATE UNIQUE INDEX \"safetyAdminActions_pkey\" ON circles_app.\"safetyAdminActions\" USING btree (id)",true,true],["safety_admin_actions_admin_id_idx","CREATE INDEX safety_admin_actions_admin_id_idx ON circles_app.\"safetyAdminActions\" USING btree (\"adminId\")",true,true],["safety_admin_actions_target_idx","CREATE INDEX safety_admin_actions_target_idx ON circles_app.\"safetyAdminActions\" USING btree (\"targetType\", \"targetId\")",true,true]],"policies":[["circles_app_deny_anon_authenticated","RESTRICTIVE","{anon,authenticated}","ALL","false","false"],["runtime_safety_admin_actions_policy","PERMISSIVE","{circles_app_runtime}","ALL","true","true"]]},{"name":"socialUploads","columns":[["id","integer",true,"d",null],["userId","integer",true,"",null],["storageKey","character varying(1024)",true,"",null],["url","character varying(2048)",true,"",null],["mimeType","character varying(128)",true,"",null],["bytes","integer",true,"",null],["createdAt","timestamp with time zone",true,"","now()"],["claimedAt","timestamp with time zone",false,"",null],["space","character varying(8)",false,"",null]],"constraints":[["socialUploads_pkey","p",true,"PRIMARY KEY (id)"],["socialUploads_userId_fkey","f",true,"FOREIGN KEY (\"userId\") REFERENCES circles_app.users(id) ON DELETE CASCADE"],["social_uploads_space_check","c",true,"CHECK (space IS NULL OR (space::text = ANY (ARRAY[''teen''::character varying, ''adult''::character varying]::text[])))"],["social_uploads_storage_key_unique","u",true,"UNIQUE (\"storageKey\")"]],"indexes":[["socialUploads_pkey","CREATE UNIQUE INDEX \"socialUploads_pkey\" ON circles_app.\"socialUploads\" USING btree (id)",true,true],["social_uploads_storage_key_unique","CREATE UNIQUE INDEX social_uploads_storage_key_unique ON circles_app.\"socialUploads\" USING btree (\"storageKey\")",true,true],["social_uploads_user_idx","CREATE INDEX social_uploads_user_idx ON circles_app.\"socialUploads\" USING btree (\"userId\")",true,true]],"policies":[["circles_app_deny_anon_authenticated","RESTRICTIVE","{anon,authenticated}","ALL","false","false"],["runtime_social_uploads_policy","PERMISSIVE","{circles_app_runtime}","ALL","true","true"]]}]'::jsonb)
), actual AS (
 SELECT e.item, c.oid, c.relkind, c.relrowsecurity, c.relforcerowsecurity,
 (SELECT jsonb_agg(jsonb_build_array(a.attname,
 CASE WHEN t.typtype='e' THEN tn.nspname||'.'||t.typname ELSE pg_catalog.format_type(a.atttypid,a.atttypmod) END,
 a.attnotnull,a.attidentity,pg_catalog.pg_get_expr(d.adbin,d.adrelid)) ORDER BY a.attnum)
 FROM pg_catalog.pg_attribute a JOIN pg_catalog.pg_type t ON t.oid=a.atttypid
 JOIN pg_catalog.pg_namespace tn ON tn.oid=t.typnamespace
 LEFT JOIN pg_catalog.pg_attrdef d ON d.adrelid=a.attrelid AND d.adnum=a.attnum
 WHERE a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped) AS columns,
 (SELECT jsonb_agg(jsonb_build_array(k.conname,k.contype,k.convalidated,pg_catalog.pg_get_constraintdef(k.oid,true)) ORDER BY k.conname)
 FROM pg_catalog.pg_constraint k WHERE k.conrelid=c.oid) AS constraints,
 (SELECT jsonb_agg(jsonb_build_array(i.relname,pg_catalog.pg_get_indexdef(x.indexrelid),x.indisvalid,x.indisready) ORDER BY i.relname)
 FROM pg_catalog.pg_index x JOIN pg_catalog.pg_class i ON i.oid=x.indexrelid WHERE x.indrelid=c.oid) AS indexes,
 (SELECT jsonb_agg(jsonb_build_array(p.policyname,p.permissive,p.roles::text,p.cmd,p.qual,p.with_check) ORDER BY p.policyname)
 FROM pg_catalog.pg_policies p WHERE p.schemaname='circles_app' AND p.tablename=c.relname
 AND (p.roles @> ARRAY['circles_app_runtime']::name[] OR p.roles @> ARRAY['public']::name[]
 OR p.policyname='circles_app_deny_anon_authenticated'
 OR EXISTS (SELECT 1 FROM unnest(p.roles) r WHERE r<>'public' AND pg_catalog.pg_has_role('circles_app_runtime',r,'MEMBER')))) AS policies
 FROM expected e LEFT JOIN pg_catalog.pg_class c ON c.oid=pg_catalog.to_regclass(format('circles_app.%I',e.item->>'name'))
)
SELECT COALESCE((SELECT bool_and(oid IS NOT NULL AND relkind='r' AND relrowsecurity AND relforcerowsecurity
 AND columns=item->'columns' AND constraints=item->'constraints' AND indexes=item->'indexes' AND policies=item->'policies') FROM actual),false)
 AND EXISTS(SELECT 1 FROM pg_catalog.pg_roles WHERE rolname='circles_app_runtime' AND NOT rolsuper AND NOT rolbypassrls AND NOT rolcreaterole AND NOT rolcreatedb)
 AND NOT EXISTS(SELECT 1 FROM pg_catalog.pg_auth_members WHERE member=(SELECT oid FROM pg_catalog.pg_roles WHERE rolname='circles_app_runtime'))
 AND pg_catalog.has_schema_privilege('circles_app_runtime','circles_app','USAGE')
 AND COALESCE(pg_catalog.has_table_privilege('circles_app_runtime',pg_catalog.to_regclass('circles_app."circles"'),'SELECT'),false)
 AND COALESCE(pg_catalog.has_table_privilege('circles_app_runtime',pg_catalog.to_regclass('circles_app."circles"'),'INSERT'),false)
 AND COALESCE(pg_catalog.has_table_privilege('circles_app_runtime',pg_catalog.to_regclass('circles_app."circles"'),'UPDATE'),false)
 AND COALESCE(pg_catalog.has_table_privilege('circles_app_runtime',pg_catalog.to_regclass('circles_app."circles"'),'DELETE'),false)
 AND COALESCE(pg_catalog.has_table_privilege('circles_app_runtime',pg_catalog.to_regclass('circles_app."contentTakedowns"'),'SELECT'),false)
 AND COALESCE(pg_catalog.has_table_privilege('circles_app_runtime',pg_catalog.to_regclass('circles_app."contentTakedowns"'),'INSERT'),false)
 AND COALESCE(pg_catalog.has_table_privilege('circles_app_runtime',pg_catalog.to_regclass('circles_app."contentTakedowns"'),'UPDATE'),false)
 AND COALESCE(pg_catalog.has_table_privilege('circles_app_runtime',pg_catalog.to_regclass('circles_app."contentTakedowns"'),'DELETE'),false)
 AND COALESCE(pg_catalog.has_table_privilege('circles_app_runtime',pg_catalog.to_regclass('circles_app."moderationAppeals"'),'SELECT'),false)
 AND COALESCE(pg_catalog.has_table_privilege('circles_app_runtime',pg_catalog.to_regclass('circles_app."moderationAppeals"'),'INSERT'),false)
 AND COALESCE(pg_catalog.has_table_privilege('circles_app_runtime',pg_catalog.to_regclass('circles_app."moderationAppeals"'),'UPDATE'),false)
 AND COALESCE(pg_catalog.has_table_privilege('circles_app_runtime',pg_catalog.to_regclass('circles_app."moderationAppeals"'),'DELETE'),false)
 AND COALESCE(pg_catalog.has_table_privilege('circles_app_runtime',pg_catalog.to_regclass('circles_app."safetyAdminActions"'),'SELECT'),false)
 AND COALESCE(pg_catalog.has_table_privilege('circles_app_runtime',pg_catalog.to_regclass('circles_app."safetyAdminActions"'),'INSERT'),false)
 AND COALESCE(pg_catalog.has_table_privilege('circles_app_runtime',pg_catalog.to_regclass('circles_app."moderationCases"'),'SELECT'),false)
 AND COALESCE(pg_catalog.has_table_privilege('circles_app_runtime',pg_catalog.to_regclass('circles_app."moderationCases"'),'INSERT'),false)
 AND COALESCE(pg_catalog.has_table_privilege('circles_app_runtime',pg_catalog.to_regclass('circles_app."moderationCases"'),'UPDATE'),false)
 AND COALESCE(pg_catalog.has_table_privilege('circles_app_runtime',pg_catalog.to_regclass('circles_app."moderationCases"'),'DELETE'),false)
 AND COALESCE(pg_catalog.has_table_privilege('circles_app_runtime',pg_catalog.to_regclass('circles_app."posts"'),'SELECT'),false)
 AND COALESCE(pg_catalog.has_table_privilege('circles_app_runtime',pg_catalog.to_regclass('circles_app."posts"'),'INSERT'),false)
 AND COALESCE(pg_catalog.has_table_privilege('circles_app_runtime',pg_catalog.to_regclass('circles_app."posts"'),'UPDATE'),false)
 AND COALESCE(pg_catalog.has_table_privilege('circles_app_runtime',pg_catalog.to_regclass('circles_app."posts"'),'DELETE'),false)
 AND COALESCE(pg_catalog.has_table_privilege('circles_app_runtime',pg_catalog.to_regclass('circles_app."comments"'),'SELECT'),false)
 AND COALESCE(pg_catalog.has_table_privilege('circles_app_runtime',pg_catalog.to_regclass('circles_app."comments"'),'INSERT'),false)
 AND COALESCE(pg_catalog.has_table_privilege('circles_app_runtime',pg_catalog.to_regclass('circles_app."comments"'),'UPDATE'),false)
 AND COALESCE(pg_catalog.has_table_privilege('circles_app_runtime',pg_catalog.to_regclass('circles_app."comments"'),'DELETE'),false)
 AND COALESCE(pg_catalog.has_table_privilege('circles_app_runtime',pg_catalog.to_regclass('circles_app."postVideoPosters"'),'SELECT'),false)
 AND COALESCE(pg_catalog.has_table_privilege('circles_app_runtime',pg_catalog.to_regclass('circles_app."postVideoPosters"'),'INSERT'),false)
 AND COALESCE(pg_catalog.has_table_privilege('circles_app_runtime',pg_catalog.to_regclass('circles_app."postVideoPosters"'),'UPDATE'),false)
 AND COALESCE(pg_catalog.has_table_privilege('circles_app_runtime',pg_catalog.to_regclass('circles_app."postVideoPosters"'),'DELETE'),false)
 AND COALESCE(pg_catalog.has_table_privilege('circles_app_runtime',pg_catalog.to_regclass('circles_app."mediaDeletionJobs"'),'SELECT'),false)
 AND COALESCE(pg_catalog.has_table_privilege('circles_app_runtime',pg_catalog.to_regclass('circles_app."mediaDeletionJobs"'),'INSERT'),false)
 AND COALESCE(pg_catalog.has_table_privilege('circles_app_runtime',pg_catalog.to_regclass('circles_app."mediaDeletionJobs"'),'UPDATE'),false)
 AND COALESCE(pg_catalog.has_table_privilege('circles_app_runtime',pg_catalog.to_regclass('circles_app."mediaDeletionJobs"'),'DELETE'),false)
 AND COALESCE(pg_catalog.has_table_privilege('circles_app_runtime',pg_catalog.to_regclass('circles_app."socialUploads"'),'SELECT'),false)
 AND COALESCE(pg_catalog.has_table_privilege('circles_app_runtime',pg_catalog.to_regclass('circles_app."socialUploads"'),'INSERT'),false)
 AND COALESCE(pg_catalog.has_table_privilege('circles_app_runtime',pg_catalog.to_regclass('circles_app."socialUploads"'),'UPDATE'),false)
 AND COALESCE(pg_catalog.has_table_privilege('circles_app_runtime',pg_catalog.to_regclass('circles_app."socialUploads"'),'DELETE'),false)
 AND COALESCE(pg_catalog.has_table_privilege('circles_app_runtime',pg_catalog.to_regclass('circles_app."activityItems"'),'SELECT'),false)
 AND COALESCE(pg_catalog.has_table_privilege('circles_app_runtime',pg_catalog.to_regclass('circles_app."activityItems"'),'INSERT'),false)
 AND COALESCE(pg_catalog.has_table_privilege('circles_app_runtime',pg_catalog.to_regclass('circles_app."activityItems"'),'UPDATE'),false)
 AND COALESCE(pg_catalog.has_table_privilege('circles_app_runtime',pg_catalog.to_regclass('circles_app."activityItems"'),'DELETE'),false)
 AND NOT COALESCE(pg_catalog.has_table_privilege('circles_app_runtime',pg_catalog.to_regclass('circles_app."circles"'),'TRUNCATE'),true)
 AND NOT COALESCE(pg_catalog.has_table_privilege('circles_app_runtime',pg_catalog.to_regclass('circles_app."circles"'),'REFERENCES'),true)
 AND NOT COALESCE(pg_catalog.has_table_privilege('circles_app_runtime',pg_catalog.to_regclass('circles_app."circles"'),'TRIGGER'),true)
 AND NOT COALESCE(pg_catalog.has_table_privilege('circles_app_runtime',pg_catalog.to_regclass('circles_app."circles"'),'MAINTAIN'),true)
 AND NOT COALESCE(pg_catalog.has_any_column_privilege('public',pg_catalog.to_regclass('circles_app."circles"'),'SELECT,INSERT,UPDATE,REFERENCES'),true)
 AND NOT COALESCE(pg_catalog.has_table_privilege('public',pg_catalog.to_regclass('circles_app."circles"'),'DELETE,TRUNCATE,TRIGGER'),true)
 AND NOT COALESCE(pg_catalog.has_any_column_privilege('anon',pg_catalog.to_regclass('circles_app."circles"'),'SELECT,INSERT,UPDATE,REFERENCES'),true)
 AND NOT COALESCE(pg_catalog.has_table_privilege('anon',pg_catalog.to_regclass('circles_app."circles"'),'DELETE,TRUNCATE,TRIGGER'),true)
 AND NOT COALESCE(pg_catalog.has_any_column_privilege('authenticated',pg_catalog.to_regclass('circles_app."circles"'),'SELECT,INSERT,UPDATE,REFERENCES'),true)
 AND NOT COALESCE(pg_catalog.has_table_privilege('authenticated',pg_catalog.to_regclass('circles_app."circles"'),'DELETE,TRUNCATE,TRIGGER'),true)
 AND NOT COALESCE(pg_catalog.has_any_column_privilege('service_role',pg_catalog.to_regclass('circles_app."circles"'),'SELECT,INSERT,UPDATE,REFERENCES'),true)
 AND NOT COALESCE(pg_catalog.has_table_privilege('service_role',pg_catalog.to_regclass('circles_app."circles"'),'DELETE,TRUNCATE,TRIGGER'),true)
 AND NOT COALESCE(pg_catalog.has_table_privilege('circles_app_runtime',pg_catalog.to_regclass('circles_app."contentTakedowns"'),'TRUNCATE'),true)
 AND NOT COALESCE(pg_catalog.has_table_privilege('circles_app_runtime',pg_catalog.to_regclass('circles_app."contentTakedowns"'),'REFERENCES'),true)
 AND NOT COALESCE(pg_catalog.has_table_privilege('circles_app_runtime',pg_catalog.to_regclass('circles_app."contentTakedowns"'),'TRIGGER'),true)
 AND NOT COALESCE(pg_catalog.has_table_privilege('circles_app_runtime',pg_catalog.to_regclass('circles_app."contentTakedowns"'),'MAINTAIN'),true)
 AND NOT COALESCE(pg_catalog.has_any_column_privilege('public',pg_catalog.to_regclass('circles_app."contentTakedowns"'),'SELECT,INSERT,UPDATE,REFERENCES'),true)
 AND NOT COALESCE(pg_catalog.has_table_privilege('public',pg_catalog.to_regclass('circles_app."contentTakedowns"'),'DELETE,TRUNCATE,TRIGGER'),true)
 AND NOT COALESCE(pg_catalog.has_any_column_privilege('anon',pg_catalog.to_regclass('circles_app."contentTakedowns"'),'SELECT,INSERT,UPDATE,REFERENCES'),true)
 AND NOT COALESCE(pg_catalog.has_table_privilege('anon',pg_catalog.to_regclass('circles_app."contentTakedowns"'),'DELETE,TRUNCATE,TRIGGER'),true)
 AND NOT COALESCE(pg_catalog.has_any_column_privilege('authenticated',pg_catalog.to_regclass('circles_app."contentTakedowns"'),'SELECT,INSERT,UPDATE,REFERENCES'),true)
 AND NOT COALESCE(pg_catalog.has_table_privilege('authenticated',pg_catalog.to_regclass('circles_app."contentTakedowns"'),'DELETE,TRUNCATE,TRIGGER'),true)
 AND NOT COALESCE(pg_catalog.has_any_column_privilege('service_role',pg_catalog.to_regclass('circles_app."contentTakedowns"'),'SELECT,INSERT,UPDATE,REFERENCES'),true)
 AND NOT COALESCE(pg_catalog.has_table_privilege('service_role',pg_catalog.to_regclass('circles_app."contentTakedowns"'),'DELETE,TRUNCATE,TRIGGER'),true)
 AND NOT COALESCE(pg_catalog.has_table_privilege('circles_app_runtime',pg_catalog.to_regclass('circles_app."moderationAppeals"'),'TRUNCATE'),true)
 AND NOT COALESCE(pg_catalog.has_table_privilege('circles_app_runtime',pg_catalog.to_regclass('circles_app."moderationAppeals"'),'REFERENCES'),true)
 AND NOT COALESCE(pg_catalog.has_table_privilege('circles_app_runtime',pg_catalog.to_regclass('circles_app."moderationAppeals"'),'TRIGGER'),true)
 AND NOT COALESCE(pg_catalog.has_table_privilege('circles_app_runtime',pg_catalog.to_regclass('circles_app."moderationAppeals"'),'MAINTAIN'),true)
 AND NOT COALESCE(pg_catalog.has_any_column_privilege('public',pg_catalog.to_regclass('circles_app."moderationAppeals"'),'SELECT,INSERT,UPDATE,REFERENCES'),true)
 AND NOT COALESCE(pg_catalog.has_table_privilege('public',pg_catalog.to_regclass('circles_app."moderationAppeals"'),'DELETE,TRUNCATE,TRIGGER'),true)
 AND NOT COALESCE(pg_catalog.has_any_column_privilege('anon',pg_catalog.to_regclass('circles_app."moderationAppeals"'),'SELECT,INSERT,UPDATE,REFERENCES'),true)
 AND NOT COALESCE(pg_catalog.has_table_privilege('anon',pg_catalog.to_regclass('circles_app."moderationAppeals"'),'DELETE,TRUNCATE,TRIGGER'),true)
 AND NOT COALESCE(pg_catalog.has_any_column_privilege('authenticated',pg_catalog.to_regclass('circles_app."moderationAppeals"'),'SELECT,INSERT,UPDATE,REFERENCES'),true)
 AND NOT COALESCE(pg_catalog.has_table_privilege('authenticated',pg_catalog.to_regclass('circles_app."moderationAppeals"'),'DELETE,TRUNCATE,TRIGGER'),true)
 AND NOT COALESCE(pg_catalog.has_any_column_privilege('service_role',pg_catalog.to_regclass('circles_app."moderationAppeals"'),'SELECT,INSERT,UPDATE,REFERENCES'),true)
 AND NOT COALESCE(pg_catalog.has_table_privilege('service_role',pg_catalog.to_regclass('circles_app."moderationAppeals"'),'DELETE,TRUNCATE,TRIGGER'),true)
 AND NOT COALESCE(pg_catalog.has_table_privilege('circles_app_runtime',pg_catalog.to_regclass('circles_app."safetyAdminActions"'),'UPDATE'),true)
 AND NOT COALESCE(pg_catalog.has_table_privilege('circles_app_runtime',pg_catalog.to_regclass('circles_app."safetyAdminActions"'),'DELETE'),true)
 AND NOT COALESCE(pg_catalog.has_table_privilege('circles_app_runtime',pg_catalog.to_regclass('circles_app."safetyAdminActions"'),'TRUNCATE'),true)
 AND NOT COALESCE(pg_catalog.has_table_privilege('circles_app_runtime',pg_catalog.to_regclass('circles_app."safetyAdminActions"'),'REFERENCES'),true)
 AND NOT COALESCE(pg_catalog.has_table_privilege('circles_app_runtime',pg_catalog.to_regclass('circles_app."safetyAdminActions"'),'TRIGGER'),true)
 AND NOT COALESCE(pg_catalog.has_table_privilege('circles_app_runtime',pg_catalog.to_regclass('circles_app."safetyAdminActions"'),'MAINTAIN'),true)
 AND NOT COALESCE(pg_catalog.has_any_column_privilege('public',pg_catalog.to_regclass('circles_app."safetyAdminActions"'),'SELECT,INSERT,UPDATE,REFERENCES'),true)
 AND NOT COALESCE(pg_catalog.has_table_privilege('public',pg_catalog.to_regclass('circles_app."safetyAdminActions"'),'DELETE,TRUNCATE,TRIGGER'),true)
 AND NOT COALESCE(pg_catalog.has_any_column_privilege('anon',pg_catalog.to_regclass('circles_app."safetyAdminActions"'),'SELECT,INSERT,UPDATE,REFERENCES'),true)
 AND NOT COALESCE(pg_catalog.has_table_privilege('anon',pg_catalog.to_regclass('circles_app."safetyAdminActions"'),'DELETE,TRUNCATE,TRIGGER'),true)
 AND NOT COALESCE(pg_catalog.has_any_column_privilege('authenticated',pg_catalog.to_regclass('circles_app."safetyAdminActions"'),'SELECT,INSERT,UPDATE,REFERENCES'),true)
 AND NOT COALESCE(pg_catalog.has_table_privilege('authenticated',pg_catalog.to_regclass('circles_app."safetyAdminActions"'),'DELETE,TRUNCATE,TRIGGER'),true)
 AND NOT COALESCE(pg_catalog.has_any_column_privilege('service_role',pg_catalog.to_regclass('circles_app."safetyAdminActions"'),'SELECT,INSERT,UPDATE,REFERENCES'),true)
 AND NOT COALESCE(pg_catalog.has_table_privilege('service_role',pg_catalog.to_regclass('circles_app."safetyAdminActions"'),'DELETE,TRUNCATE,TRIGGER'),true)
 AND NOT COALESCE(pg_catalog.has_table_privilege('circles_app_runtime',pg_catalog.to_regclass('circles_app."moderationCases"'),'TRUNCATE'),true)
 AND NOT COALESCE(pg_catalog.has_table_privilege('circles_app_runtime',pg_catalog.to_regclass('circles_app."moderationCases"'),'REFERENCES'),true)
 AND NOT COALESCE(pg_catalog.has_table_privilege('circles_app_runtime',pg_catalog.to_regclass('circles_app."moderationCases"'),'TRIGGER'),true)
 AND NOT COALESCE(pg_catalog.has_table_privilege('circles_app_runtime',pg_catalog.to_regclass('circles_app."moderationCases"'),'MAINTAIN'),true)
 AND NOT COALESCE(pg_catalog.has_any_column_privilege('public',pg_catalog.to_regclass('circles_app."moderationCases"'),'SELECT,INSERT,UPDATE,REFERENCES'),true)
 AND NOT COALESCE(pg_catalog.has_table_privilege('public',pg_catalog.to_regclass('circles_app."moderationCases"'),'DELETE,TRUNCATE,TRIGGER'),true)
 AND NOT COALESCE(pg_catalog.has_any_column_privilege('anon',pg_catalog.to_regclass('circles_app."moderationCases"'),'SELECT,INSERT,UPDATE,REFERENCES'),true)
 AND NOT COALESCE(pg_catalog.has_table_privilege('anon',pg_catalog.to_regclass('circles_app."moderationCases"'),'DELETE,TRUNCATE,TRIGGER'),true)
 AND NOT COALESCE(pg_catalog.has_any_column_privilege('authenticated',pg_catalog.to_regclass('circles_app."moderationCases"'),'SELECT,INSERT,UPDATE,REFERENCES'),true)
 AND NOT COALESCE(pg_catalog.has_table_privilege('authenticated',pg_catalog.to_regclass('circles_app."moderationCases"'),'DELETE,TRUNCATE,TRIGGER'),true)
 AND NOT COALESCE(pg_catalog.has_any_column_privilege('service_role',pg_catalog.to_regclass('circles_app."moderationCases"'),'SELECT,INSERT,UPDATE,REFERENCES'),true)
 AND NOT COALESCE(pg_catalog.has_table_privilege('service_role',pg_catalog.to_regclass('circles_app."moderationCases"'),'DELETE,TRUNCATE,TRIGGER'),true)
 AND NOT COALESCE(pg_catalog.has_table_privilege('circles_app_runtime',pg_catalog.to_regclass('circles_app."posts"'),'TRUNCATE'),true)
 AND NOT COALESCE(pg_catalog.has_table_privilege('circles_app_runtime',pg_catalog.to_regclass('circles_app."posts"'),'REFERENCES'),true)
 AND NOT COALESCE(pg_catalog.has_table_privilege('circles_app_runtime',pg_catalog.to_regclass('circles_app."posts"'),'TRIGGER'),true)
 AND NOT COALESCE(pg_catalog.has_table_privilege('circles_app_runtime',pg_catalog.to_regclass('circles_app."posts"'),'MAINTAIN'),true)
 AND NOT COALESCE(pg_catalog.has_any_column_privilege('public',pg_catalog.to_regclass('circles_app."posts"'),'SELECT,INSERT,UPDATE,REFERENCES'),true)
 AND NOT COALESCE(pg_catalog.has_table_privilege('public',pg_catalog.to_regclass('circles_app."posts"'),'DELETE,TRUNCATE,TRIGGER'),true)
 AND NOT COALESCE(pg_catalog.has_any_column_privilege('anon',pg_catalog.to_regclass('circles_app."posts"'),'SELECT,INSERT,UPDATE,REFERENCES'),true)
 AND NOT COALESCE(pg_catalog.has_table_privilege('anon',pg_catalog.to_regclass('circles_app."posts"'),'DELETE,TRUNCATE,TRIGGER'),true)
 AND NOT COALESCE(pg_catalog.has_any_column_privilege('authenticated',pg_catalog.to_regclass('circles_app."posts"'),'SELECT,INSERT,UPDATE,REFERENCES'),true)
 AND NOT COALESCE(pg_catalog.has_table_privilege('authenticated',pg_catalog.to_regclass('circles_app."posts"'),'DELETE,TRUNCATE,TRIGGER'),true)
 AND NOT COALESCE(pg_catalog.has_any_column_privilege('service_role',pg_catalog.to_regclass('circles_app."posts"'),'SELECT,INSERT,UPDATE,REFERENCES'),true)
 AND NOT COALESCE(pg_catalog.has_table_privilege('service_role',pg_catalog.to_regclass('circles_app."posts"'),'DELETE,TRUNCATE,TRIGGER'),true)
 AND NOT COALESCE(pg_catalog.has_table_privilege('circles_app_runtime',pg_catalog.to_regclass('circles_app."comments"'),'TRUNCATE'),true)
 AND NOT COALESCE(pg_catalog.has_table_privilege('circles_app_runtime',pg_catalog.to_regclass('circles_app."comments"'),'REFERENCES'),true)
 AND NOT COALESCE(pg_catalog.has_table_privilege('circles_app_runtime',pg_catalog.to_regclass('circles_app."comments"'),'TRIGGER'),true)
 AND NOT COALESCE(pg_catalog.has_table_privilege('circles_app_runtime',pg_catalog.to_regclass('circles_app."comments"'),'MAINTAIN'),true)
 AND NOT COALESCE(pg_catalog.has_any_column_privilege('public',pg_catalog.to_regclass('circles_app."comments"'),'SELECT,INSERT,UPDATE,REFERENCES'),true)
 AND NOT COALESCE(pg_catalog.has_table_privilege('public',pg_catalog.to_regclass('circles_app."comments"'),'DELETE,TRUNCATE,TRIGGER'),true)
 AND NOT COALESCE(pg_catalog.has_any_column_privilege('anon',pg_catalog.to_regclass('circles_app."comments"'),'SELECT,INSERT,UPDATE,REFERENCES'),true)
 AND NOT COALESCE(pg_catalog.has_table_privilege('anon',pg_catalog.to_regclass('circles_app."comments"'),'DELETE,TRUNCATE,TRIGGER'),true)
 AND NOT COALESCE(pg_catalog.has_any_column_privilege('authenticated',pg_catalog.to_regclass('circles_app."comments"'),'SELECT,INSERT,UPDATE,REFERENCES'),true)
 AND NOT COALESCE(pg_catalog.has_table_privilege('authenticated',pg_catalog.to_regclass('circles_app."comments"'),'DELETE,TRUNCATE,TRIGGER'),true)
 AND NOT COALESCE(pg_catalog.has_any_column_privilege('service_role',pg_catalog.to_regclass('circles_app."comments"'),'SELECT,INSERT,UPDATE,REFERENCES'),true)
 AND NOT COALESCE(pg_catalog.has_table_privilege('service_role',pg_catalog.to_regclass('circles_app."comments"'),'DELETE,TRUNCATE,TRIGGER'),true)
 AND NOT COALESCE(pg_catalog.has_table_privilege('circles_app_runtime',pg_catalog.to_regclass('circles_app."postVideoPosters"'),'TRUNCATE'),true)
 AND NOT COALESCE(pg_catalog.has_table_privilege('circles_app_runtime',pg_catalog.to_regclass('circles_app."postVideoPosters"'),'REFERENCES'),true)
 AND NOT COALESCE(pg_catalog.has_table_privilege('circles_app_runtime',pg_catalog.to_regclass('circles_app."postVideoPosters"'),'TRIGGER'),true)
 AND NOT COALESCE(pg_catalog.has_table_privilege('circles_app_runtime',pg_catalog.to_regclass('circles_app."postVideoPosters"'),'MAINTAIN'),true)
 AND NOT COALESCE(pg_catalog.has_any_column_privilege('public',pg_catalog.to_regclass('circles_app."postVideoPosters"'),'SELECT,INSERT,UPDATE,REFERENCES'),true)
 AND NOT COALESCE(pg_catalog.has_table_privilege('public',pg_catalog.to_regclass('circles_app."postVideoPosters"'),'DELETE,TRUNCATE,TRIGGER'),true)
 AND NOT COALESCE(pg_catalog.has_any_column_privilege('anon',pg_catalog.to_regclass('circles_app."postVideoPosters"'),'SELECT,INSERT,UPDATE,REFERENCES'),true)
 AND NOT COALESCE(pg_catalog.has_table_privilege('anon',pg_catalog.to_regclass('circles_app."postVideoPosters"'),'DELETE,TRUNCATE,TRIGGER'),true)
 AND NOT COALESCE(pg_catalog.has_any_column_privilege('authenticated',pg_catalog.to_regclass('circles_app."postVideoPosters"'),'SELECT,INSERT,UPDATE,REFERENCES'),true)
 AND NOT COALESCE(pg_catalog.has_table_privilege('authenticated',pg_catalog.to_regclass('circles_app."postVideoPosters"'),'DELETE,TRUNCATE,TRIGGER'),true)
 AND NOT COALESCE(pg_catalog.has_any_column_privilege('service_role',pg_catalog.to_regclass('circles_app."postVideoPosters"'),'SELECT,INSERT,UPDATE,REFERENCES'),true)
 AND NOT COALESCE(pg_catalog.has_table_privilege('service_role',pg_catalog.to_regclass('circles_app."postVideoPosters"'),'DELETE,TRUNCATE,TRIGGER'),true)
 AND NOT COALESCE(pg_catalog.has_table_privilege('circles_app_runtime',pg_catalog.to_regclass('circles_app."mediaDeletionJobs"'),'TRUNCATE'),true)
 AND NOT COALESCE(pg_catalog.has_table_privilege('circles_app_runtime',pg_catalog.to_regclass('circles_app."mediaDeletionJobs"'),'REFERENCES'),true)
 AND NOT COALESCE(pg_catalog.has_table_privilege('circles_app_runtime',pg_catalog.to_regclass('circles_app."mediaDeletionJobs"'),'TRIGGER'),true)
 AND NOT COALESCE(pg_catalog.has_table_privilege('circles_app_runtime',pg_catalog.to_regclass('circles_app."mediaDeletionJobs"'),'MAINTAIN'),true)
 AND NOT COALESCE(pg_catalog.has_any_column_privilege('public',pg_catalog.to_regclass('circles_app."mediaDeletionJobs"'),'SELECT,INSERT,UPDATE,REFERENCES'),true)
 AND NOT COALESCE(pg_catalog.has_table_privilege('public',pg_catalog.to_regclass('circles_app."mediaDeletionJobs"'),'DELETE,TRUNCATE,TRIGGER'),true)
 AND NOT COALESCE(pg_catalog.has_any_column_privilege('anon',pg_catalog.to_regclass('circles_app."mediaDeletionJobs"'),'SELECT,INSERT,UPDATE,REFERENCES'),true)
 AND NOT COALESCE(pg_catalog.has_table_privilege('anon',pg_catalog.to_regclass('circles_app."mediaDeletionJobs"'),'DELETE,TRUNCATE,TRIGGER'),true)
 AND NOT COALESCE(pg_catalog.has_any_column_privilege('authenticated',pg_catalog.to_regclass('circles_app."mediaDeletionJobs"'),'SELECT,INSERT,UPDATE,REFERENCES'),true)
 AND NOT COALESCE(pg_catalog.has_table_privilege('authenticated',pg_catalog.to_regclass('circles_app."mediaDeletionJobs"'),'DELETE,TRUNCATE,TRIGGER'),true)
 AND NOT COALESCE(pg_catalog.has_any_column_privilege('service_role',pg_catalog.to_regclass('circles_app."mediaDeletionJobs"'),'SELECT,INSERT,UPDATE,REFERENCES'),true)
 AND NOT COALESCE(pg_catalog.has_table_privilege('service_role',pg_catalog.to_regclass('circles_app."mediaDeletionJobs"'),'DELETE,TRUNCATE,TRIGGER'),true)
 AND NOT COALESCE(pg_catalog.has_table_privilege('circles_app_runtime',pg_catalog.to_regclass('circles_app."socialUploads"'),'TRUNCATE'),true)
 AND NOT COALESCE(pg_catalog.has_table_privilege('circles_app_runtime',pg_catalog.to_regclass('circles_app."socialUploads"'),'REFERENCES'),true)
 AND NOT COALESCE(pg_catalog.has_table_privilege('circles_app_runtime',pg_catalog.to_regclass('circles_app."socialUploads"'),'TRIGGER'),true)
 AND NOT COALESCE(pg_catalog.has_table_privilege('circles_app_runtime',pg_catalog.to_regclass('circles_app."socialUploads"'),'MAINTAIN'),true)
 AND NOT COALESCE(pg_catalog.has_any_column_privilege('public',pg_catalog.to_regclass('circles_app."socialUploads"'),'SELECT,INSERT,UPDATE,REFERENCES'),true)
 AND NOT COALESCE(pg_catalog.has_table_privilege('public',pg_catalog.to_regclass('circles_app."socialUploads"'),'DELETE,TRUNCATE,TRIGGER'),true)
 AND NOT COALESCE(pg_catalog.has_any_column_privilege('anon',pg_catalog.to_regclass('circles_app."socialUploads"'),'SELECT,INSERT,UPDATE,REFERENCES'),true)
 AND NOT COALESCE(pg_catalog.has_table_privilege('anon',pg_catalog.to_regclass('circles_app."socialUploads"'),'DELETE,TRUNCATE,TRIGGER'),true)
 AND NOT COALESCE(pg_catalog.has_any_column_privilege('authenticated',pg_catalog.to_regclass('circles_app."socialUploads"'),'SELECT,INSERT,UPDATE,REFERENCES'),true)
 AND NOT COALESCE(pg_catalog.has_table_privilege('authenticated',pg_catalog.to_regclass('circles_app."socialUploads"'),'DELETE,TRUNCATE,TRIGGER'),true)
 AND NOT COALESCE(pg_catalog.has_any_column_privilege('service_role',pg_catalog.to_regclass('circles_app."socialUploads"'),'SELECT,INSERT,UPDATE,REFERENCES'),true)
 AND NOT COALESCE(pg_catalog.has_table_privilege('service_role',pg_catalog.to_regclass('circles_app."socialUploads"'),'DELETE,TRUNCATE,TRIGGER'),true)
 AND NOT COALESCE(pg_catalog.has_table_privilege('circles_app_runtime',pg_catalog.to_regclass('circles_app."activityItems"'),'TRUNCATE'),true)
 AND NOT COALESCE(pg_catalog.has_table_privilege('circles_app_runtime',pg_catalog.to_regclass('circles_app."activityItems"'),'REFERENCES'),true)
 AND NOT COALESCE(pg_catalog.has_table_privilege('circles_app_runtime',pg_catalog.to_regclass('circles_app."activityItems"'),'TRIGGER'),true)
 AND NOT COALESCE(pg_catalog.has_table_privilege('circles_app_runtime',pg_catalog.to_regclass('circles_app."activityItems"'),'MAINTAIN'),true)
 AND NOT COALESCE(pg_catalog.has_any_column_privilege('public',pg_catalog.to_regclass('circles_app."activityItems"'),'SELECT,INSERT,UPDATE,REFERENCES'),true)
 AND NOT COALESCE(pg_catalog.has_table_privilege('public',pg_catalog.to_regclass('circles_app."activityItems"'),'DELETE,TRUNCATE,TRIGGER'),true)
 AND NOT COALESCE(pg_catalog.has_any_column_privilege('anon',pg_catalog.to_regclass('circles_app."activityItems"'),'SELECT,INSERT,UPDATE,REFERENCES'),true)
 AND NOT COALESCE(pg_catalog.has_table_privilege('anon',pg_catalog.to_regclass('circles_app."activityItems"'),'DELETE,TRUNCATE,TRIGGER'),true)
 AND NOT COALESCE(pg_catalog.has_any_column_privilege('authenticated',pg_catalog.to_regclass('circles_app."activityItems"'),'SELECT,INSERT,UPDATE,REFERENCES'),true)
 AND NOT COALESCE(pg_catalog.has_table_privilege('authenticated',pg_catalog.to_regclass('circles_app."activityItems"'),'DELETE,TRUNCATE,TRIGGER'),true)
 AND NOT COALESCE(pg_catalog.has_any_column_privilege('service_role',pg_catalog.to_regclass('circles_app."activityItems"'),'SELECT,INSERT,UPDATE,REFERENCES'),true)
 AND NOT COALESCE(pg_catalog.has_table_privilege('service_role',pg_catalog.to_regclass('circles_app."activityItems"'),'DELETE,TRUNCATE,TRIGGER'),true)
 AND COALESCE(pg_catalog.has_sequence_privilege('circles_app_runtime',pg_catalog.to_regclass('circles_app."contentTakedowns_id_seq"'),'USAGE'),false)
 AND COALESCE(pg_catalog.has_sequence_privilege('circles_app_runtime',pg_catalog.to_regclass('circles_app."moderationAppeals_id_seq"'),'USAGE'),false)
 AND COALESCE(pg_catalog.has_sequence_privilege('circles_app_runtime',pg_catalog.to_regclass('circles_app."safetyAdminActions_id_seq"'),'USAGE'),false)
 AND COALESCE(pg_catalog.has_sequence_privilege('circles_app_runtime',pg_catalog.to_regclass('circles_app."mediaDeletionJobs_id_seq"'),'USAGE'),false)
 AND COALESCE(pg_catalog.has_sequence_privilege('circles_app_runtime',pg_catalog.to_regclass('circles_app."activityItems_id_seq"'),'USAGE'),false)
 AND (SELECT jsonb_agg(e.enumlabel ORDER BY e.enumsortorder) FROM pg_catalog.pg_enum e WHERE e.enumtypid=pg_catalog.to_regtype('circles_app.media_type'))='["text", "photo", "video"]'::jsonb
 AS ready LIMIT 1`;

export async function removedContentHoldReady(db: Db): Promise<boolean> {
  // Any approved-product residue selects its whole catalog, on this same
  // transaction interface. False is legacy absence, never unavailable evidence.
  const products = await db.execute(sql.raw(APPROVED_PRODUCTS_MARKERS_SQL));
  const productMarker: unknown = products.rows[0];
  if (
    !productMarker ||
    typeof productMarker !== "object" ||
    !("required" in productMarker) ||
    (productMarker.required !== true && productMarker.required !== false)
  ) {
    apiError("SERVICE_UNAVAILABLE", REMOVED_CONTENT_HOLD_SCHEMA_MESSAGE);
  }
  if (productMarker.required === true) {
    const result = await db.execute(sql.raw(APPROVED_PRODUCTS_READINESS_SQL));
    const evidence: unknown = result.rows[0];
    if (
      !evidence ||
      typeof evidence !== "object" ||
      !("ready" in evidence) ||
      evidence.ready !== true
    ) {
      apiError("SERVICE_UNAVAILABLE", REMOVED_CONTENT_HOLD_SCHEMA_MESSAGE);
    }
    return true;
  }
  const marker = await db.execute<{ markers: number; residue: boolean }>(sql`
    select (select count(*)::integer from pg_catalog.pg_attribute
      where attrelid=pg_catalog.to_regclass('circles_app."contentTakedowns"')
        and attname in ('purgeAfter','purgedAt') and not attisdropped) as markers,
      (exists (select 1 from pg_catalog.pg_constraint
        where conrelid=pg_catalog.to_regclass('circles_app."contentTakedowns"')
          and conname='content_takedowns_purged_after_created_check')
       or pg_catalog.to_regclass('circles_app.content_takedowns_purge_due_idx') is not null
       or exists (select 1 from pg_catalog.pg_constraint
         where conrelid=pg_catalog.to_regclass('circles_app."safetyAdminActions"')
           and conname='safety_admin_actions_action_check'
           and strpos(pg_catalog.pg_get_constraintdef(oid),'purge')>0)) as residue
    limit 1
  `);
  const state = marker.rows[0];
  // ONLY genuinely absent pre-hold shape retains legacy behavior. A partial,
  // revoked or malformed successor must never fall back to unbounded restores.
  if (state?.markers === 0 && state.residue === false) return false;
  const result = await db.execute<{ ready: boolean }>(
    sql.raw(HOLD_CAPABILITY_SQL),
  );
  if (state?.markers !== 2 || result.rows[0]?.ready !== true) {
    apiError("SERVICE_UNAVAILABLE", REMOVED_CONTENT_HOLD_SCHEMA_MESSAGE);
  }
  return true;
}

/** Parent circle first, then case -> appeal -> hold -> post, before FK-clearing deletion. */
export async function lockPostRemovalCases(
  db: Db,
  postId: number,
): Promise<void> {
  // Post deletion may clear circles.pinnedPostId. Source moderation already
  // holds the circle before cases; native hold-only routines need no circle.
  await db.execute(sql`
    select parent.id from circles_app.circles parent
    join circles_app.posts post on post."circleId"=parent.id
    where post.id=${postId} for update of parent
  `);

  await db.execute(sql`
    select id from circles_app."moderationCases"
    where "postId"=${postId} or "sourcePostId"=${postId}
    order by id for update
  `);
  await db.execute(sql`
    select appeal.id from circles_app."moderationAppeals" appeal
    join circles_app."moderationCases" mod_case on mod_case.id=appeal."caseId"
    where mod_case."postId"=${postId} or mod_case."sourcePostId"=${postId}
    order by appeal.id for update of appeal
  `);
}

/** Removal time + REMOVED_CONTENT_HOLD_DAYS, on the database clock (matches the column default). */
export function purgeAfterFromNowSql() {
  return sql`(pg_catalog.now() + pg_catalog.make_interval(days => ${REMOVED_CONTENT_HOLD_DAYS}))`;
}

type TakedownValues = {
  targetType: TakedownTargetType;
  targetId: number;
  reason: string;
  source: TakedownSource;
  takenDownBy: number | null;
};

/** Records a removal; removing something already removed changes nothing (its clock included). */
export async function insertTakedownIfAbsent(
  db: Db,
  values: TakedownValues,
): Promise<void> {
  if (await removedContentHoldReady(db)) {
    await db
      .insert(contentTakedowns)
      .values({ ...values, purgeAfter: purgeAfterFromNowSql() })
      .onConflictDoNothing({
        target: [contentTakedowns.targetType, contentTakedowns.targetId],
      });
    return;
  }
  await db
    .insert(contentTakedownsBeforeHold)
    .values(values)
    .onConflictDoNothing({
      target: [
        contentTakedownsBeforeHold.targetType,
        contentTakedownsBeforeHold.targetId,
      ],
    });
}

/**
 * An admin takedown. It takes over a circle or moderator removal (so the admin decision is what
 * stands) but keeps that removal's hold clock: the 90 days run from the first removal. Author
 * deletions and purged tombstones are left as they are.
 */
export async function upsertAdminTakedown(
  db: Db,
  values: Omit<TakedownValues, "source">,
): Promise<void> {
  const set = {
    reason: values.reason,
    source: "admin" as const,
    takenDownBy: values.takenDownBy,
  };
  if (await removedContentHoldReady(db)) {
    await db
      .insert(contentTakedowns)
      .values({
        ...values,
        source: "admin",
        purgeAfter: purgeAfterFromNowSql(),
      })
      .onConflictDoUpdate({
        target: [contentTakedowns.targetType, contentTakedowns.targetId],
        set,
        setWhere: and(
          ne(contentTakedowns.source, "author_deleted"),
          sql`${contentTakedowns.purgedAt} is null`,
        ),
      });
    return;
  }
  await db
    .insert(contentTakedownsBeforeHold)
    .values({ ...values, source: "admin" })
    .onConflictDoUpdate({
      target: [
        contentTakedownsBeforeHold.targetType,
        contentTakedownsBeforeHold.targetId,
      ],
      set,
      setWhere: ne(contentTakedownsBeforeHold.source, "author_deleted"),
    });
}

export type TakedownHoldState =
  | { ready: false }
  | {
      ready: true;
      /** Null when the content has no takedown row (not removed, or restored). */
      hold:
        | (RemovedContentHold & {
            source: TakedownSource;
            /** Held and before "purgeAfter", on the database clock. */
            appealOpen: boolean;
          })
        | null;
    };

/**
 * The hold on one piece of content. `lock` takes the takedown row FOR UPDATE so an appeal and a
 * purge of the same post are serialized.
 */
export async function loadTakedownHold(
  db: Db,
  targetType: TakedownTargetType,
  targetId: number,
  options: { lock?: boolean } = {},
): Promise<TakedownHoldState> {
  if (!(await removedContentHoldReady(db))) return { ready: false };
  const query = db
    .select({
      source: contentTakedowns.source,
      purgeAfter: contentTakedowns.purgeAfter,
      purgedAt: contentTakedowns.purgedAt,
      appealOpen: sql<boolean>`(${contentTakedowns.purgedAt} is null and pg_catalog.clock_timestamp() < ${contentTakedowns.purgeAfter})`,
    })
    .from(contentTakedowns)
    .where(
      and(
        eq(contentTakedowns.targetType, targetType),
        eq(contentTakedowns.targetId, targetId),
      ),
    )
    .limit(1);
  const rows = options.lock ? await query.for("update") : await query;
  const row = rows[0];
  if (!row) return { ready: true, hold: null };
  // now() is the transaction start clock, and a SELECT projection may have
  // been evaluated before its row-lock wait. Recheck AFTER the lock on a fresh
  // database wall clock, so a request waiting past the deadline cannot appeal.
  const appealOpen = options.lock
    ? (
        await db.execute<{ open: boolean }>(sql`
          select (${row.purgedAt}::timestamptz is null and
            pg_catalog.clock_timestamp() < ${row.purgeAfter}::timestamptz) as open limit 1
        `)
      ).rows[0]?.open === true
    : row.appealOpen === true;
  return {
    ready: true,
    hold: {
      source: row.source,
      purgeAfter: new Date(row.purgeAfter).toISOString(),
      purgedAt: row.purgedAt ? new Date(row.purgedAt).toISOString() : null,
      appealOpen,
    },
  };
}

/** The hold as the app sees it, or null (no takedown, or 0060 not applied yet). */
export function publicHold(
  state: TakedownHoldState,
): RemovedContentHold | null {
  if (!state.ready || !state.hold) return null;
  return { purgeAfter: state.hold.purgeAfter, purgedAt: state.hold.purgedAt };
}

/** Restores are refused once the content is gone. Locks the takedown row. */
export async function assertTakedownNotPurged(
  db: Db,
  targetType: TakedownTargetType,
  targetId: number,
): Promise<void> {
  if (targetType === "post") await lockPostRemovalCases(db, targetId);
  const state = await loadTakedownHold(db, targetType, targetId, {
    lock: true,
  });
  if (state.ready && state.hold?.purgedAt) {
    apiError("CONFLICT", REMOVED_CONTENT_PURGED_MESSAGE);
  }
  if (targetType === "post" && state.ready && state.hold) {
    const [post] = await db
      .select({ id: posts.id })
      .from(posts)
      .where(eq(posts.id, targetId))
      .limit(1)
      .for("update");
    if (!post) apiError("CONFLICT", REMOVED_CONTENT_PURGED_MESSAGE);
  }
}

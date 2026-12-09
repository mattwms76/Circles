import { is, SQL } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import {
  getTableConfig,
  isPgEnum,
  PgDialect,
  PgTable,
} from "drizzle-orm/pg-core";
import { describe, expect, expectTypeOf, it } from "vitest";
import * as activity from "../drizzle/activity-schema";
import * as live from "../drizzle/live-schema";
import * as media from "../drizzle/media-upload-budget-schema";
import * as moderation from "../drizzle/moderation-schema";
import * as publication from "../drizzle/post-publish-receipt-schema";
import * as core from "../drizzle/schema";
import * as sessions from "../drizzle/session-schema";
import type { InsertUser, User } from "../drizzle/schema";

// Independent reviewed pre-alignment FK semantics + installed catalog names (2026-11-11).
// These are finite source-contract regressions, not a claim of live readiness/security.
const EXPECTED_FOREIGN_KEYS = [
  [
    "circles_app.activityCirclePreferences",
    "activityCirclePreferences_recipientId_fkey",
    ["recipientId"],
    "circles_app.users",
    ["id"],
    "cascade",
    "no action",
  ],
  [
    "circles_app.activityCirclePreferences",
    "activityCirclePreferences_circleId_fkey",
    ["circleId"],
    "circles_app.circles",
    ["id"],
    "cascade",
    "no action",
  ],
  [
    "circles_app.activityItems",
    "activityItems_recipientId_fkey",
    ["recipientId"],
    "circles_app.users",
    ["id"],
    "cascade",
    "no action",
  ],
  [
    "circles_app.activityItems",
    "activityItems_actorId_fkey",
    ["actorId"],
    "circles_app.users",
    ["id"],
    "set null",
    "no action",
  ],
  [
    "circles_app.activityItems",
    "activityItems_circleId_fkey",
    ["circleId"],
    "circles_app.circles",
    ["id"],
    "set null",
    "no action",
  ],
  [
    "circles_app.activityItems",
    "activityItems_postId_fkey",
    ["postId"],
    "circles_app.posts",
    ["id"],
    "set null",
    "no action",
  ],
  [
    "circles_app.activityPreferences",
    "activityPreferences_recipientId_fkey",
    ["recipientId"],
    "circles_app.users",
    ["id"],
    "cascade",
    "no action",
  ],
  [
    "circles_app.bookmarks",
    "bookmarks_postId_fkey",
    ["postId"],
    "circles_app.posts",
    ["id"],
    "cascade",
    "no action",
  ],
  [
    "circles_app.bookmarks",
    "bookmarks_userId_fkey",
    ["userId"],
    "circles_app.users",
    ["id"],
    "cascade",
    "no action",
  ],
  [
    "circles_app.circles",
    "circles_ownerId_fkey",
    ["ownerId"],
    "circles_app.users",
    ["id"],
    "restrict",
    "no action",
  ],
  [
    "circles_app.circles",
    "circles_home_pinned_post_id_fkey",
    ["pinnedPostId"],
    "circles_app.posts",
    ["id"],
    "set null",
    "no action",
  ],
  [
    "circles_app.comments",
    "comments_postId_fkey",
    ["postId"],
    "circles_app.posts",
    ["id"],
    "cascade",
    "no action",
  ],
  [
    "circles_app.comments",
    "comments_authorId_fkey",
    ["authorId"],
    "circles_app.users",
    ["id"],
    "cascade",
    "no action",
  ],
  [
    "circles_app.conversationParticipants",
    "conversationParticipants_conversationId_fkey",
    ["conversationId"],
    "circles_app.conversations",
    ["id"],
    "cascade",
    "no action",
  ],
  [
    "circles_app.conversationParticipants",
    "conversationParticipants_userId_fkey",
    ["userId"],
    "circles_app.users",
    ["id"],
    "cascade",
    "no action",
  ],
  [
    "circles_app.conversations",
    "conversations_circleId_fkey",
    ["circleId"],
    "circles_app.circles",
    ["id"],
    "cascade",
    "no action",
  ],
  [
    "circles_app.follows",
    "follows_followerId_fkey",
    ["followerId"],
    "circles_app.users",
    ["id"],
    "cascade",
    "no action",
  ],
  [
    "circles_app.follows",
    "follows_followingId_fkey",
    ["followingId"],
    "circles_app.users",
    ["id"],
    "cascade",
    "no action",
  ],
  [
    "circles_app.memberships",
    "memberships_circleId_fkey",
    ["circleId"],
    "circles_app.circles",
    ["id"],
    "cascade",
    "no action",
  ],
  [
    "circles_app.memberships",
    "memberships_userId_fkey",
    ["userId"],
    "circles_app.users",
    ["id"],
    "cascade",
    "no action",
  ],
  [
    "circles_app.messages",
    "messages_conversationId_fkey",
    ["conversationId"],
    "circles_app.conversations",
    ["id"],
    "cascade",
    "no action",
  ],
  [
    "circles_app.messages",
    "messages_authorId_fkey",
    ["authorId"],
    "circles_app.users",
    ["id"],
    "cascade",
    "no action",
  ],
  [
    "circles_app.moderationActions",
    "moderationActions_caseId_fkey",
    ["caseId"],
    "circles_app.moderationCases",
    ["id"],
    "cascade",
    "no action",
  ],
  [
    "circles_app.moderationActions",
    "moderationActions_reviewerId_fkey",
    ["reviewerId"],
    "circles_app.users",
    ["id"],
    "set null",
    "no action",
  ],
  [
    "circles_app.moderationCases",
    "moderationCases_circleId_fkey",
    ["circleId"],
    "circles_app.circles",
    ["id"],
    "cascade",
    "no action",
  ],
  [
    "circles_app.moderationCases",
    "moderationCases_postId_fkey",
    ["postId"],
    "circles_app.posts",
    ["id"],
    "set null",
    "no action",
  ],
  [
    "circles_app.moderationCases",
    "moderationCases_subjectUserId_fkey",
    ["subjectUserId"],
    "circles_app.users",
    ["id"],
    "set null",
    "no action",
  ],
  [
    "circles_app.posts",
    "posts_authorId_fkey",
    ["authorId"],
    "circles_app.users",
    ["id"],
    "cascade",
    "no action",
  ],
  [
    "circles_app.posts",
    "posts_circleId_fkey",
    ["circleId"],
    "circles_app.circles",
    ["id"],
    "cascade",
    "no action",
  ],
  [
    "circles_app.profiles",
    "profiles_userId_fkey",
    ["userId"],
    "circles_app.users",
    ["id"],
    "cascade",
    "no action",
  ],
  [
    "circles_app.postVideoPosters",
    "postVideoPosters_postId_fkey",
    ["postId"],
    "circles_app.posts",
    ["id"],
    "cascade",
    "no action",
  ],
  [
    "circles_app.reactions",
    "reactions_postId_fkey",
    ["postId"],
    "circles_app.posts",
    ["id"],
    "cascade",
    "no action",
  ],
  [
    "circles_app.reactions",
    "reactions_userId_fkey",
    ["userId"],
    "circles_app.users",
    ["id"],
    "cascade",
    "no action",
  ],
  [
    "circles_app.reports",
    "reports_postId_fkey",
    ["postId"],
    "circles_app.posts",
    ["id"],
    "cascade",
    "no action",
  ],
  [
    "circles_app.reports",
    "reports_reporterId_fkey",
    ["reporterId"],
    "circles_app.users",
    ["id"],
    "cascade",
    "no action",
  ],
  [
    "circles_app.socialUploads",
    "socialUploads_userId_fkey",
    ["userId"],
    "circles_app.users",
    ["id"],
    "cascade",
    "no action",
  ],
  [
    "circles_publish.postPublishReceipts",
    "postPublishReceipts_actorId_fkey",
    ["actorId"],
    "circles_app.users",
    ["id"],
    "cascade",
    "no action",
  ],
  [
    "circles_publish.postPublishReceipts",
    "postPublishReceipts_postId_fkey",
    ["postId"],
    "circles_app.posts",
    ["id"],
    "set null",
    "no action",
  ],
  [
    "circles_app.devicePushTokens",
    "devicePushTokens_userId_fkey",
    ["userId"],
    "circles_app.users",
    ["id"],
    "cascade",
    "no action",
  ],
  [
    "circles_app.moderationAppeals",
    "moderationAppeals_caseId_fkey",
    ["caseId"],
    "circles_app.moderationCases",
    ["id"],
    "cascade",
    "no action",
  ],
  [
    "circles_app.moderationAppeals",
    "moderationAppeals_authorId_fkey",
    ["authorId"],
    "circles_app.users",
    ["id"],
    "set null",
    "no action",
  ],
  [
    "circles_app.moderationAppeals",
    "moderationAppeals_decidedById_fkey",
    ["decidedById"],
    "circles_app.users",
    ["id"],
    "set null",
    "no action",
  ],
] as const;

const EXPECTED_UNIQUES = [
  [
    "circles_app.liveViewerMutes",
    "live_viewer_mutes_stream_user_unique",
    ["streamId", "userId"],
    false,
  ],
  [
    "circles_app.activityItems",
    "activity_items_recipient_kind_source_unique",
    ["recipientId", "kind", "sourceId"],
    false,
  ],
  [
    "circles_app.bookmarks",
    "bookmarks_post_user_unique",
    ["postId", "userId"],
    false,
  ],
  [
    "circles_app.conversationParticipants",
    "conversation_participants_conversation_user_unique",
    ["conversationId", "userId"],
    false,
  ],
  [
    "circles_app.conversations",
    "conversations_direct_key_unique",
    ["directKey"],
    false,
  ],
  [
    "circles_app.conversations",
    "conversations_circle_id_unique",
    ["circleId"],
    false,
  ],
  [
    "circles_app.follows",
    "follows_follower_following_unique",
    ["followerId", "followingId"],
    false,
  ],
  [
    "circles_app.memberships",
    "memberships_circle_user_unique",
    ["circleId", "userId"],
    false,
  ],
  [
    "circles_app.moderationActions",
    "moderation_actions_case_unique",
    ["caseId"],
    false,
  ],
  [
    "circles_app.moderationCases",
    "moderation_cases_circle_source_post_unique",
    ["circleId", "sourcePostId"],
    false,
  ],
  ["circles_app.profiles", "profiles_user_id_unique", ["userId"], false],
  [
    "circles_app.reactions",
    "reactions_post_user_unique",
    ["postId", "userId"],
    false,
  ],
  [
    "circles_app.reports",
    "reports_post_reporter_unique",
    ["postId", "reporterId"],
    false,
  ],
  [
    "circles_app.socialUploads",
    "social_uploads_storage_key_unique",
    ["storageKey"],
    false,
  ],
  ["circles_app.users", "users_openId_key", ["openId"], false],
  [
    "circles_media.socialUploadReservations",
    "social_upload_reservations_storage_key_unique",
    ["storageKey"],
    false,
  ],
  [
    "circles_publish.postPublishReceipts",
    "post_publish_receipts_actor_operation_unique",
    ["actorId", "operationId"],
    false,
  ],
  [
    "circles_app.devicePushTokens",
    "device_push_tokens_token_unique",
    ["expoPushToken"],
    false,
  ],
  [
    "circles_app.mediaDeletionJobs",
    "media_deletion_jobs_storage_key_unique",
    ["storageKey"],
    false,
  ],
  [
    "circles_app.moderationAppeals",
    "moderation_appeals_case_unique",
    ["caseId"],
    false,
  ],
] as const;

const modules = [
  activity,
  live,
  media,
  moderation,
  publication,
  core,
  sessions,
];
const tables = modules.flatMap((module) =>
  Object.values(module).filter((value): value is PgTable => is(value, PgTable)),
);
const configs = tables.map(getTableConfig);
const key = (config: ReturnType<typeof getTableConfig>) =>
  `${config.schema}.${config.name}`;
const byName = new Map(configs.map((config) => [key(config), config]));
const dialect = new PgDialect();
const render = (value: SQL) => dialect.sqlToQuery(value).sql;

function actualForeignKeys() {
  return configs.flatMap((config) =>
    config.foreignKeys.map((foreignKey) => {
      const reference = foreignKey.reference();
      return [
        key(config),
        foreignKey.getName(),
        reference.columns.map((column) => column.name),
        key(getTableConfig(reference.foreignTable)),
        reference.foreignColumns.map((column) => column.name),
        foreignKey.onDelete,
        foreignKey.onUpdate,
      ];
    }),
  );
}

function actualUniques() {
  return configs.flatMap((config) => [
    ...config.uniqueConstraints.map((constraint) => [
      key(config),
      constraint.getName(),
      constraint.columns.map((column) => column.name),
      constraint.nullsNotDistinct,
    ]),
    ...config.columns
      .filter((column) => column.isUnique)
      .map((column) => [
        key(config),
        column.uniqueName,
        [column.name],
        column.uniqueType === "not distinct",
      ]),
  ]);
}
const sortRows = (rows: unknown[][]) =>
  rows.map((row) => JSON.stringify(row)).sort();

describe("remediation11 source-only schema declaration alignment", () => {
  it("retains exactly 38 canonical tables, 265 columns, eight enums, 42 FKs, 38 PKs and 25 checks", () => {
    // +2 tables (liveViewerMutes, scheduledStreams): 14 columns, 2 primary keys. Migration 0052.
    // +1 table (postVideoPosters): 3 columns, 1 primary key, 1 FK, 1 check. Migration 0058.
    // +1 table (liveCoHosts): 10 columns, 1 primary key. Migration 0078. Foreign keys and the
    // three-seat cap live in the owner-gated SQL, not in this drizzle declaration.
    expect(configs).toHaveLength(38);
    expect(byName.size).toBe(38);
    expect(
      configs.reduce((total, config) => total + config.columns.length, 0),
    ).toBe(265); // Existing253 + users.operatorVerified and circles.paused from operations0062.
    expect(actualForeignKeys()).toHaveLength(42);
    expect(
      configs.reduce(
        (total, config) =>
          total +
          config.primaryKeys.length +
          Number(config.columns.some((column) => column.primary)),
        0,
      ),
    ).toBe(38);
    expect(
      configs.reduce((total, config) => total + config.checks.length, 0),
    ).toBe(25); // +2 checks (posts_space_check, social_uploads_space_check), drizzle/0005
    // +1 check (circles_category_check), migration 0064.
    const enums = new Map<string, readonly string[]>();
    for (const module of modules)
      for (const value of Object.values(module)) {
        if (isPgEnum(value))
          enums.set(`${value.schema}.${value.enumName}`, value.enumValues);
      }
    for (const config of configs)
      for (const column of config.columns) {
        if ("enum" in column && isPgEnum(column.enum))
          enums.set(
            `${column.enum.schema}.${column.enum.enumName}`,
            column.enum.enumValues,
          );
      }
    expect(enums.size).toBe(8);
    // reaction_type gained love/celebrate/support in the 0048 migration: 21 + 3 labels.
    expect(
      [...enums.values()].reduce((total, labels) => total + labels.length, 0),
    ).toBe(24);
  });

  it("retains every exact FK column/target/action with installed names and no inline duplicates", () => {
    expect(sortRows(actualForeignKeys())).toEqual(
      sortRows([...EXPECTED_FOREIGN_KEYS].map((row) => [...row])),
    );
    const names = actualForeignKeys().map((row) => `${row[0]}.${row[1]}`);
    expect(new Set(names).size).toBe(42);
  });

  it("models the 13 standard indexes as named NULLS DISTINCT UNIQUE constraints without changing uniqueness", () => {
    expect(sortRows(actualUniques())).toEqual(
      sortRows([...EXPECTED_UNIQUES].map((row) => [...row])),
    );
    // +1 unique constraint from liveViewerMutes (migration 0052).
    expect(actualUniques()).toHaveLength(20);
    // +liveViewerMutes user index, +scheduledStreams host index (migration 0052), and three
    // hot-path indexes (migration 0057): liveSignals is polled per viewer and bulk-deleted by
    // stream, and the message rate limiter counts by authorId inside the send transaction.
    expect(
      configs.reduce((total, config) => total + config.indexes.length, 0),
    ).toBe(45); // +postVideoPosters poster index (migration 0058).
    const uniqueIndexes = configs.flatMap((config) =>
      config.indexes
        .filter((index) => index.config.unique)
        .map((index) => index.config.name),
    );
    expect(uniqueIndexes.sort()).toEqual([
      "messages_conversation_author_client_message_id_unique",
      "profiles_handle_ci_unique",
    ]);
    const handles = byName
      .get("circles_app.profiles")!
      .indexes.find(
        (index) => index.config.name === "profiles_handle_ci_unique",
      )!;
    expect(is(handles.config.columns[0], SQL)).toBe(true);
    expect(render(handles.config.columns[0] as SQL)).toContain(
      'lower("circles_app"."profiles"."handle")',
    );
    const nonce = byName
      .get("circles_app.messages")!
      .indexes.find(
        (index) =>
          index.config.name ===
          "messages_conversation_author_client_message_id_unique",
      )!;
    expect(render(nonce.config.where!)).toBe(
      '"circles_app"."messages"."clientMessageId" IS NOT NULL',
    );
  });

  it.each([
    ["circles_app.liveViewers", "liveViewers_pkey", ["streamId", "userId"]],
    [
      "circles_media.socialUploadReservations",
      "socialUploadReservations_pkey",
      ["reservationId"],
    ],
    [
      "circles_publish.postPublishReceipts",
      "post_publish_receipts_pkey",
      ["id"],
    ],
  ] as const)(
    "names the installed primary key on %s",
    (table, name, columns) => {
      const config = byName.get(table)!;
      expect(config.columns.filter((column) => column.primary)).toHaveLength(0);
      expect(config.primaryKeys).toHaveLength(1);
      expect(config.primaryKeys[0].getName()).toBe(name);
      expect(
        config.primaryKeys[0].columns.map((column) => column.name),
      ).toEqual(columns);
    },
  );

  it.each([
    [
      "circles_app.activityItems",
      "activity_items_recipient_id_desc_idx",
      ["recipientId", "id"],
      ["asc", "desc"],
    ],
    [
      "circles_app.activityItems",
      "activity_items_recipient_unread_idx",
      ["recipientId", "id"],
      ["asc", "desc"],
    ],
    [
      "circles_app.liveChat",
      "live_chat_stream_created_id_idx",
      ["streamId", "createdAt", "id"],
      ["asc", "desc", "desc"],
    ],
    [
      "circles_app.liveChat",
      "live_chat_stream_user_created_idx",
      ["streamId", "userId", "createdAt"],
      ["asc", "asc", "desc"],
    ],
    [
      "circles_app.moderationActions",
      "moderation_actions_case_id_desc_idx",
      ["caseId", "id"],
      ["asc", "desc"],
    ],
    [
      "circles_app.moderationCases",
      "moderation_cases_circle_status_id_idx",
      ["circleId", "status", "id"],
      ["asc", "asc", "desc"],
    ],
  ] as const)(
    "aligns exact ordered keys/direction/NULL placement for %s.%s",
    (table, name, columns, order) => {
      const index = byName
        .get(table)!
        .indexes.find((index) => index.config.name === name)!;
      expect(index.config.unique).toBe(false);
      expect(index.config.method).toBe("btree");
      expect(
        index.config.columns.map((column) => {
          if (!("indexConfig" in column) || !column.indexConfig)
            throw new Error("Expected a column index, not an expression");
          return [
            column.name,
            column.indexConfig.order,
            column.indexConfig.nulls,
          ];
        }),
      ).toEqual(
        columns.map((column, position) => [
          column,
          order[position],
          order[position] === "desc" ? "first" : "last",
        ]),
      );
      expect(index.config.where ? render(index.config.where) : null).toBe(
        name === "activity_items_recipient_unread_idx"
          ? '"circles_app"."activityItems"."readAt" IS NULL'
          : null,
      );
    },
  );

  it("retains receipt physical order, wall-clock default, bigint ALWAYS identity and inferred return types", () => {
    const receipt = getTableConfig(publication.postPublishReceipts);
    expect(receipt.schema).toBe("circles_publish");
    expect(receipt.columns.map((column) => column.name)).toEqual([
      "actorId",
      "operationId",
      "payloadHash",
      "postId",
      "createdAt",
      "id",
    ]);
    expect(
      render(publication.postPublishReceipts.createdAt.default as SQL),
    ).toBe("pg_catalog.clock_timestamp()");
    expect(publication.postPublishReceipts.createdAt.notNull).toBe(true);
    expect(publication.postPublishReceipts.id.getSQLType()).toBe("bigint");
    expect(publication.postPublishReceipts.id.dataType).toBe("bigint");
    expect(publication.postPublishReceipts.id.generatedIdentity?.type).toBe(
      "always",
    );
    expect(publication.postPublishReceipts.id.hasDefault).toBe(true);
    expect(publication.postPublishReceipts.id.notNull).toBe(true);
    expectTypeOf<
      typeof publication.postPublishReceipts.$inferSelect.id
    >().toEqualTypeOf<bigint>();
    expectTypeOf<
      typeof publication.postPublishReceipts.$inferSelect.postId
    >().toEqualTypeOf<number | null>();
    expectTypeOf<
      typeof publication.postPublishReceipts.$inferSelect.createdAt
    >().toEqualTypeOf<Date>();
  });

  it("keeps the four-column insert target private and legacy-compatible with actual generated SQL", () => {
    expect(
      Object.values(publication).filter((value) => is(value, PgTable)),
    ).toHaveLength(1);
    const target = publication.postPublishReceiptInsertProjection();
    expect(getTableConfig(target).columns.map((column) => column.name)).toEqual(
      ["actorId", "operationId", "payloadHash", "postId"],
    );
    const query = drizzle
      .mock()
      .insert(target)
      .values({
        actorId: 1,
        operationId: "alignment-retry-01",
        payloadHash: "a".repeat(64),
      })
      .onConflictDoNothing({
        target: [
          publication.postPublishReceipts.actorId,
          publication.postPublishReceipts.operationId,
        ],
      })
      .returning({ postId: target.postId })
      .toSQL();
    expect(query.sql).toContain(
      '("actorId", "operationId", "payloadHash", "postId")',
    );
    expect(query.sql).toContain(
      'on conflict ("actorId","operationId") do nothing',
    );
    expect(query.sql).not.toContain('"id"');
    expect(query.sql).not.toContain('"createdAt"');
  });

  it("extends exported User and InsertUser with the approved badge field", () => {
    type ExpectedUser = {
      id: number;
      openId: string;
      name: string | null;
      email: string | null;
      loginMethod: string | null;
      role: "user" | "admin";
      createdAt: Date;
      updatedAt: Date;
      operatorVerified: boolean;
      lastSignedIn: Date;
    };
    type ExpectedInsertUser = {
      id?: number;
      openId: string;
      name?: string | null;
      email?: string | null;
      loginMethod?: string | null;
      role?: "user" | "admin";
      createdAt?: Date;
      updatedAt?: Date;
      operatorVerified?: boolean;
      lastSignedIn?: Date;
    };
    expectTypeOf<User>().toEqualTypeOf<ExpectedUser>();
    expectTypeOf<InsertUser>().toEqualTypeOf<ExpectedInsertUser>();
  });
});

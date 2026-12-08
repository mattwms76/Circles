import {
  foreignKey,
  check,
  type PgTableExtraConfigValue,
  bigint,
  boolean,
  index,
  integer,
  jsonb,
  pgSchema,
  uniqueIndex,
  unique,
  text,
  timestamp,
  varchar,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { CIRCLE_CATEGORIES } from "../shared/circle-categories";
import type { InterestId, OnboardingStep } from "../shared/onboarding";

/**
 * All Circles application data lives outside Supabase's public/private/auth/storage
 * schemas. Table and column names intentionally preserve the existing API contract.
 */
export const circlesApp = pgSchema("circles_app");

export const userRole = circlesApp.enum("user_role", ["user", "admin"]);
export const circlePrivacy = circlesApp.enum("circle_privacy", [
  "public",
  "private",
]);
export const membershipRole = circlesApp.enum("membership_role", [
  "owner",
  "moderator",
  "member",
  "pending",
]);
export const mediaType = circlesApp.enum("media_type", [
  "text",
  "photo",
  "video",
]);
export const reactionType = circlesApp.enum("reaction_type", [
  "like",
  "love",
  "celebrate",
  "support",
]);
export const conversationKind = circlesApp.enum("conversation_kind", [
  "direct",
  "circle",
]);

const createdAt = (name = "createdAt") =>
  timestamp(name, { withTimezone: true }).defaultNow().notNull();
const updatedAt = (name = "updatedAt") =>
  timestamp(name, { withTimezone: true }).defaultNow().notNull();
const generatedId = (name = "id") =>
  integer(name).generatedByDefaultAsIdentity().primaryKey();
const inboxCreatedXid = () =>
  bigint("inboxCreatedXid", { mode: "bigint" })
    .default(sql`pg_catalog.pg_current_xact_id()::text::bigint`)
    .notNull();

/** Core user table backing the existing the previous platform OAuth flow. */
export const users = circlesApp.table("users", {
  id: generatedId(),
  openId: varchar("openId", { length: 64 })
    .notNull()
    .unique("users_openId_key"),
  name: text("name"),
  email: varchar("email", { length: 320 }),
  loginMethod: varchar("loginMethod", { length: 64 }),
  role: userRole("role").default("user").notNull(),
  /** Operator-approved public badge only; not KYC, auth verification or privilege. */
  operatorVerified: boolean("operatorVerified").default(false).notNull(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
  lastSignedIn: timestamp("lastSignedIn", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

/** One public-facing social profile is created for each authenticated user. */
export const profiles = circlesApp.table(
  "profiles",
  {
    id: generatedId(),
    userId: integer("userId").notNull(),
    name: varchar("name", { length: 120 }).notNull(),
    handle: varchar("handle", { length: 48 }).notNull(),
    bio: text("bio").notNull(),
    avatar: varchar("avatar", { length: 2048 }).notNull(),
    cover: varchar("cover", { length: 2048 }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    /** Private, explicit onboarding preferences; never part of the public Profile DTO. */
    interests: jsonb("interests")
      .$type<InterestId[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    onboardingStep: varchar("onboardingStep", { length: 16 })
      .$type<OnboardingStep>()
      .notNull()
      .default("interests"),
    onboardingCompletedAt: timestamp("onboardingCompletedAt", {
      withTimezone: true,
    }),
    /**
     * Preferred UI locale (en/es) for push and known server error localisation.
     * Prepared migration 0076; runtime probes and falls back when missing.
     */
    preferredLocale: varchar("preferredLocale", { length: 8 }).$type<
      "en" | "es" | null
    >(),
  },
  (table) => [
    foreignKey({
      name: "profiles_userId_fkey",
      columns: [table.userId],
      foreignColumns: [users.id],
    }).onDelete("cascade"),
    unique("profiles_user_id_unique").on(table.userId),
    // MySQL's legacy unique varchar comparison was case-insensitive. Keep that
    // invariant in PostgreSQL while the service normalizes newly written handles.
    uniqueIndex("profiles_handle_ci_unique").on(sql`lower(${table.handle})`),
    check(
      "profiles_onboarding_interests_check",
      sql`CASE
        WHEN jsonb_typeof(${table.interests}) = 'array' THEN
          jsonb_array_length(${table.interests}) <= 6
          AND ${table.interests} <@ '["lifestyle", "outdoors", "design", "photography", "fitness", "music", "food", "travel", "books", "gaming", "technology", "art"]'::jsonb
          AND ${table.interests}::text !~ '"lifestyle".*"lifestyle"'
          AND ${table.interests}::text !~ '"outdoors".*"outdoors"'
          AND ${table.interests}::text !~ '"design".*"design"'
          AND ${table.interests}::text !~ '"photography".*"photography"'
          AND ${table.interests}::text !~ '"fitness".*"fitness"'
          AND ${table.interests}::text !~ '"music".*"music"'
          AND ${table.interests}::text !~ '"food".*"food"'
          AND ${table.interests}::text !~ '"travel".*"travel"'
          AND ${table.interests}::text !~ '"books".*"books"'
          AND ${table.interests}::text !~ '"gaming".*"gaming"'
          AND ${table.interests}::text !~ '"technology".*"technology"'
          AND ${table.interests}::text !~ '"art".*"art"'
        ELSE false
      END`,
    ),
    check(
      "profiles_onboarding_step_check",
      sql`${table.onboardingStep} IN ('interests', 'circles', 'first-post', 'complete')`,
    ),
    check(
      "profiles_onboarding_completion_check",
      sql`(${table.onboardingStep} = 'complete') = (${table.onboardingCompletedAt} IS NOT NULL)`,
    ),
  ],
);

export const circles = circlesApp.table(
  "circles",
  {
    id: generatedId(),
    ownerId: integer("ownerId").notNull(),
    name: varchar("name", { length: 140 }).notNull(),
    description: text("description").notNull(),
    category: varchar("category", { length: 80 }).notNull(),
    privacy: circlePrivacy("privacy").notNull().default("public"),
    image: varchar("image", { length: 2048 }).notNull().default(""),
    /** Blocks new posting/live admission; authorized reads and cleanup remain. */
    paused: boolean("paused").default(false).notNull(),
    color: varchar("color", { length: 32 }).notNull().default("#ED604A"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    welcomeMessage: text("welcomeMessage").notNull().default(""),
    rules: jsonb("rules")
      .$type<string[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    // The callback below is explicitly typed because the pinned-post FK is recursive.
    pinnedPostId: integer("pinnedPostId"),
    /**
     * Teen or Adult Space, fixed from the creator's age band when the circle is created.
     * Null for circles created before age spaces existed; those stay hidden until their owner
     * confirms their age (see server/age-service.ts).
     */
    space: varchar("space", { length: 8 }).$type<"teen" | "adult">(),
  },
  (table): PgTableExtraConfigValue[] => [
    foreignKey({
      name: "circles_ownerId_fkey",
      columns: [table.ownerId],
      foreignColumns: [users.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "circles_home_pinned_post_id_fkey",
      columns: [table.pinnedPostId],
      foreignColumns: [posts.id],
    }).onDelete("set null"),
    index("circles_category_idx").on(table.category),
    index("circles_owner_idx").on(table.ownerId),
    index("circles_space_idx").on(table.space),
    check(
      "circles_space_check",
      sql`${table.space} IS NULL OR ${table.space} IN ('teen', 'adult')`,
    ),
    // Added by operations/migrations/0064_circles_category_list.sql.
    check(
      "circles_category_check",
      sql`${table.category} IN (${sql.raw(
        CIRCLE_CATEGORIES.map((category) => `'${category}'`).join(", "),
      )})`,
    ),
  ],
);

export const memberships = circlesApp.table(
  "memberships",
  {
    id: generatedId(),
    circleId: integer("circleId").notNull(),
    userId: integer("userId").notNull(),
    role: membershipRole("role").notNull().default("member"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    foreignKey({
      name: "memberships_circleId_fkey",
      columns: [table.circleId],
      foreignColumns: [circles.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "memberships_userId_fkey",
      columns: [table.userId],
      foreignColumns: [users.id],
    }).onDelete("cascade"),
    unique("memberships_circle_user_unique").on(table.circleId, table.userId),
    index("memberships_user_role_idx").on(table.userId, table.role),
  ],
);

export const posts = circlesApp.table(
  "posts",
  {
    id: generatedId(),
    authorId: integer("authorId").notNull(),
    circleId: integer("circleId"),
    text: text("text").notNull(),
    media: varchar("media", { length: 2048 }),
    mediaType: mediaType("mediaType").notNull().default("text"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    /**
     * Teen or Adult Space at the moment the post was created. Null until the
     * content-space migration backfill runs; those rows use the author's date
     * of birth on createdAt and stay hidden when that band is unknown.
     */
    space: varchar("space", { length: 8 }).$type<"teen" | "adult">(),
  },
  (table) => [
    foreignKey({
      name: "posts_authorId_fkey",
      columns: [table.authorId],
      foreignColumns: [users.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "posts_circleId_fkey",
      columns: [table.circleId],
      foreignColumns: [circles.id],
    }).onDelete("cascade"),
    index("posts_created_at_idx").on(table.createdAt),
    index("posts_circle_created_idx").on(table.circleId, table.createdAt),
    index("posts_author_created_idx").on(table.authorId, table.createdAt),
    check(
      "posts_space_check",
      sql`${table.space} IS NULL OR ${table.space} IN ('teen', 'adult')`,
    ),
  ],
);

/**
 * One poster image per video post, linked by createPost. The poster is a managed image upload
 * authorized exactly like the post's video. Mirrors operations/migrations/0058 (prepared; the
 * server probes for the table and skips posters until it exists).
 */
export const postVideoPosters = circlesApp.table(
  "postVideoPosters",
  {
    postId: integer("postId").primaryKey(),
    poster: varchar("poster", { length: 2048 }).notNull(),
    createdAt: createdAt(),
  },
  (table) => [
    foreignKey({
      name: "postVideoPosters_postId_fkey",
      columns: [table.postId],
      foreignColumns: [posts.id],
    }).onDelete("cascade"),
    index("post_video_posters_poster_idx").on(table.poster),
    // Only a managed encrypted upload can be a poster (migration 0058).
    check(
      "post_video_posters_poster_check",
      sql`${table.poster} LIKE '/media/social-encrypted/%'`,
    ),
  ],
);

/** A single reaction per person/post currently represents the Circles “like”. */
export const reactions = circlesApp.table(
  "reactions",
  {
    id: generatedId(),
    postId: integer("postId").notNull(),
    userId: integer("userId").notNull(),
    type: reactionType("type").notNull().default("like"),
    createdAt: createdAt(),
  },
  (table) => [
    foreignKey({
      name: "reactions_postId_fkey",
      columns: [table.postId],
      foreignColumns: [posts.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "reactions_userId_fkey",
      columns: [table.userId],
      foreignColumns: [users.id],
    }).onDelete("cascade"),
    unique("reactions_post_user_unique").on(table.postId, table.userId),
    index("reactions_user_idx").on(table.userId),
  ],
);

export const bookmarks = circlesApp.table(
  "bookmarks",
  {
    id: generatedId(),
    postId: integer("postId").notNull(),
    userId: integer("userId").notNull(),
    createdAt: createdAt(),
  },
  (table) => [
    foreignKey({
      name: "bookmarks_postId_fkey",
      columns: [table.postId],
      foreignColumns: [posts.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "bookmarks_userId_fkey",
      columns: [table.userId],
      foreignColumns: [users.id],
    }).onDelete("cascade"),
    unique("bookmarks_post_user_unique").on(table.postId, table.userId),
    index("bookmarks_user_created_idx").on(table.userId, table.createdAt),
  ],
);

export const comments = circlesApp.table(
  "comments",
  {
    id: generatedId(),
    postId: integer("postId").notNull(),
    authorId: integer("authorId").notNull(),
    text: text("text").notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    foreignKey({
      name: "comments_postId_fkey",
      columns: [table.postId],
      foreignColumns: [posts.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "comments_authorId_fkey",
      columns: [table.authorId],
      foreignColumns: [users.id],
    }).onDelete("cascade"),
    index("comments_post_created_idx").on(table.postId, table.createdAt),
  ],
);

export const conversations = circlesApp.table(
  "conversations",
  {
    id: generatedId(),
    kind: conversationKind("kind").notNull(),
    /** Canonical “smallerUserId:largerUserId” key for a direct conversation. */
    directKey: varchar("directKey", { length: 64 }),
    circleId: integer("circleId"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    /** Immutable insertion eligibility, independent of sequence allocation or updatedAt. */
    inboxCreatedXid: inboxCreatedXid(),
  },
  (table) => [
    foreignKey({
      name: "conversations_circleId_fkey",
      columns: [table.circleId],
      foreignColumns: [circles.id],
    }).onDelete("cascade"),
    unique("conversations_direct_key_unique").on(table.directKey),
    unique("conversations_circle_id_unique").on(table.circleId),
    index("conversations_kind_updated_idx").on(table.kind, table.updatedAt),
    check(
      "conversations_kind_target_check",
      sql`(
        (${table.kind} = 'direct' AND ${table.directKey} IS NOT NULL AND ${table.circleId} IS NULL)
        OR
        (${table.kind} = 'circle' AND ${table.directKey} IS NULL AND ${table.circleId} IS NOT NULL)
      )`,
    ),
  ],
);

export const conversationParticipants = circlesApp.table(
  "conversationParticipants",
  {
    id: generatedId(),
    conversationId: integer("conversationId").notNull(),
    userId: integer("userId").notNull(),
    /** Exact, monotonic message watermark delivered to this participant; timestamps are display-only. */
    lastReadMessageId: integer("lastReadMessageId").notNull().default(0),
    lastReadAt: timestamp("lastReadAt", { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    foreignKey({
      name: "conversationParticipants_conversationId_fkey",
      columns: [table.conversationId],
      foreignColumns: [conversations.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "conversationParticipants_userId_fkey",
      columns: [table.userId],
      foreignColumns: [users.id],
    }).onDelete("cascade"),
    unique("conversation_participants_conversation_user_unique").on(
      table.conversationId,
      table.userId,
    ),
    index("conversation_participants_user_idx").on(table.userId),
  ],
);

export const messages = circlesApp.table(
  "messages",
  {
    id: generatedId(),
    conversationId: integer("conversationId").notNull(),
    authorId: integer("authorId").notNull(),
    text: text("text").notNull(),
    media: varchar("media", { length: 2048 }),
    createdAt: createdAt(),
    /**
     * A caller-generated nonce unique per sender/conversation. It remains nullable for legacy
     * clients and old rows during the staged mobile rollout.
     */
    clientMessageId: varchar("clientMessageId", { length: 96 }),
    inboxCreatedXid: inboxCreatedXid(),
  },
  (table) => [
    foreignKey({
      name: "messages_conversationId_fkey",
      columns: [table.conversationId],
      foreignColumns: [conversations.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "messages_authorId_fkey",
      columns: [table.authorId],
      foreignColumns: [users.id],
    }).onDelete("cascade"),
    index("messages_conversation_created_idx").on(
      table.conversationId,
      table.createdAt,
    ),
    // The per-sender rate limiter counts WHERE authorId AND createdAt > now() - 60s
    // inside the send transaction, while holding the conversation row and an advisory
    // lock. The only other index leads on conversationId, so that count was a full scan
    // of the largest table and stretched lock hold time for every concurrent sender.
    index("messages_author_created_idx").on(table.authorId, table.createdAt),
    uniqueIndex("messages_conversation_author_client_message_id_unique")
      .on(table.conversationId, table.authorId, table.clientMessageId)
      .where(sql`${table.clientMessageId} IS NOT NULL`),
    check(
      "messages_content_check",
      sql`btrim(${table.text}) <> '' OR ${table.media} IS NOT NULL`,
    ),
    check(
      "messages_client_message_id_check",
      sql`${table.clientMessageId} IS NULL OR ${table.clientMessageId} ~ '^[A-Za-z0-9][A-Za-z0-9_-]{15,95}$'`,
    ),
  ],
);

export const follows = circlesApp.table(
  "follows",
  {
    id: generatedId(),
    followerId: integer("followerId").notNull(),
    followingId: integer("followingId").notNull(),
    createdAt: createdAt(),
  },
  (table) => [
    foreignKey({
      name: "follows_followerId_fkey",
      columns: [table.followerId],
      foreignColumns: [users.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "follows_followingId_fkey",
      columns: [table.followingId],
      foreignColumns: [users.id],
    }).onDelete("cascade"),
    unique("follows_follower_following_unique").on(
      table.followerId,
      table.followingId,
    ),
    index("follows_following_idx").on(table.followingId),
    check(
      "follows_not_self_check",
      sql`${table.followerId} <> ${table.followingId}`,
    ),
  ],
);

export const reports = circlesApp.table(
  "reports",
  {
    id: generatedId(),
    postId: integer("postId").notNull(),
    reporterId: integer("reporterId").notNull(),
    reason: varchar("reason", { length: 500 }).notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    foreignKey({
      name: "reports_postId_fkey",
      columns: [table.postId],
      foreignColumns: [posts.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "reports_reporterId_fkey",
      columns: [table.reporterId],
      foreignColumns: [users.id],
    }).onDelete("cascade"),
    unique("reports_post_reporter_unique").on(table.postId, table.reporterId),
    index("reports_post_idx").on(table.postId),
  ],
);

/** Tracks object-store ownership so a user cannot claim another member’s private upload. */
export const socialUploads = circlesApp.table(
  "socialUploads",
  {
    id: generatedId(),
    userId: integer("userId").notNull(),
    storageKey: varchar("storageKey", { length: 1024 }).notNull(),
    url: varchar("url", { length: 2048 }).notNull(),
    mimeType: varchar("mimeType", { length: 128 }).notNull(),
    bytes: integer("bytes").notNull(),
    createdAt: createdAt(),
    /** Null until an owning social mutation commits; allows safe client abort/retry cleanup. */
    claimedAt: timestamp("claimedAt", { withTimezone: true }),
    /** Age space of the uploader when the object was stored. See posts.space. */
    space: varchar("space", { length: 8 }).$type<"teen" | "adult">(),
  },
  (table) => [
    foreignKey({
      name: "socialUploads_userId_fkey",
      columns: [table.userId],
      foreignColumns: [users.id],
    }).onDelete("cascade"),
    unique("social_uploads_storage_key_unique").on(table.storageKey),
    index("social_uploads_user_idx").on(table.userId),
    check(
      "social_uploads_space_check",
      sql`${table.space} IS NULL OR ${table.space} IN ('teen', 'adult')`,
    ),
  ],
);

/**
 * Durable queue of storage objects whose owning content has been deleted. Rows are written in
 * the same transaction as the content deletion; a separately authorized operator capability
 * (see server/storage.ts storageOperatorDeletion) drains the queue and only a confirmed
 * physical absence marks a row confirmed. Until then the object has no application route.
 */
export const mediaDeletionJobs = circlesApp.table(
  "mediaDeletionJobs",
  {
    id: generatedId(),
    storageKey: varchar("storageKey", { length: 1024 }).notNull(),
    reason: varchar("reason", { length: 32 }).notNull(),
    status: varchar("status", { length: 16 }).notNull().default("pending"),
    attempts: integer("attempts").notNull().default(0),
    nextAttemptAt: timestamp("nextAttemptAt", { withTimezone: true })
      .defaultNow()
      .notNull(),
    createdAt: createdAt(),
    confirmedAt: timestamp("confirmedAt", { withTimezone: true }),
  },
  (table) => [
    unique("media_deletion_jobs_storage_key_unique").on(table.storageKey),
    index("media_deletion_jobs_due_idx").on(table.status, table.nextAttemptAt),
  ],
);

/**
 * Shared fixed-window counters for rate limits that protect people (sign-in, data export).
 * One row per key; the window restarts in the same upsert that counts the attempt, so the count
 * is exact across server instances and survives restarts. Keys never contain an email address or
 * a network address in clear: callers pass digests.
 */
export const rateLimitBuckets = circlesApp.table(
  "rateLimitBuckets",
  {
    bucketKey: varchar("bucketKey", { length: 200 }).primaryKey(),
    windowStartedAt: timestamp("windowStartedAt", { withTimezone: true })
      .defaultNow()
      .notNull(),
    attempts: integer("attempts").notNull().default(0),
  },
  (table) => [index("rate_limit_buckets_window_idx").on(table.windowStartedAt)],
);

/**
 * One row per registered device push token. Tokens are credentials: they are never returned
 * to clients after registration, and a row is deleted when Expo reports the device as
 * unregistered or the user signs the token out.
 */
export const devicePushTokens = circlesApp.table(
  "devicePushTokens",
  {
    id: generatedId(),
    userId: integer("userId").notNull(),
    expoPushToken: varchar("expoPushToken", { length: 255 }).notNull(),
    platform: varchar("platform", { length: 16 }).notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    installationSecretHash: varchar("installationSecretHash", { length: 64 }),
    pushEnabled: boolean("pushEnabled").default(false).notNull(),
  },
  (table) => [
    foreignKey({
      name: "devicePushTokens_userId_fkey",
      columns: [table.userId],
      foreignColumns: [users.id],
    }).onDelete("cascade"),
    unique("device_push_tokens_token_unique").on(table.expoPushToken),
    index("device_push_tokens_user_idx").on(table.userId),
  ],
);

/** Idempotency marker for the explicitly public, finite starter community seed. */
export const socialSeedMarkers = circlesApp.table("socialSeedMarkers", {
  key: varchar("key", { length: 100 }).primaryKey(),
  completedAt: timestamp("completedAt", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

/**
 * Import completion markers are private application metadata. Runtime may read
 * completed markers but cannot mutate them; only a finite administrator importer
 * records a marker after successful parity verification.
 */
export const dataMigrations = circlesApp.table("_dataMigrations", {
  key: text("key").primaryKey(),
  sourceTree: text("sourceTree").notNull(),
  completedAt: timestamp("completedAt", { withTimezone: true }).notNull(),
  summary: jsonb("summary").$type<Record<string, unknown>>().notNull(),
});

export type User = typeof users.$inferSelect;
export type InsertUser = typeof users.$inferInsert;
export type ProfileRow = typeof profiles.$inferSelect;
export type CircleRow = typeof circles.$inferSelect;
export type Membership = typeof memberships.$inferSelect;

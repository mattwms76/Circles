import {
  index,
  integer,
  pgSchema,
  primaryKey,
  text,
  timestamp,
  unique,
  varchar,
} from "drizzle-orm/pg-core";

const circlesApp = pgSchema("circles_app");
const streamStatus = circlesApp.enum("stream_status", ["live", "ended"]);
const liveSignalKind = circlesApp.enum("live_signal_kind", [
  "join",
  "offer",
  "answer",
  "ice",
  "leave",
]);
const generatedId = (name = "id") =>
  integer(name).generatedByDefaultAsIdentity().primaryKey();
const createdAt = (name = "createdAt") =>
  timestamp(name, { withTimezone: true }).defaultNow().notNull();

/** A host-owned broadcast session. A stream stays queryable after it has ended. */
export const streams = circlesApp.table("streams", {
  id: generatedId(),
  hostId: integer("hostId"),
  title: varchar("title", { length: 160 }).notNull(),
  circleId: integer("circleId"),
  thumbnail: varchar("thumbnail", { length: 2048 }).notNull().default(""),
  status: streamStatus("status").notNull().default("live"),
  /** Set only after the host has captured local camera media. */
  readyAt: timestamp("readyAt", { withTimezone: true }),
  /** Host lease renewed by authenticated heartbeat calls. */
  lastHeartbeatAt: timestamp("lastHeartbeatAt", { withTimezone: true })
    .notNull()
    .defaultNow(),
  /** Bumped whenever the host starts a fresh media transport for this stream. */
  hostGeneration: integer("hostGeneration").notNull().default(1),
  createdAt: createdAt(),
  endedAt: timestamp("endedAt", { withTimezone: true }),
});

/** One durable lock row per host, retaining historical streams independently. */
export const activeHostLeases = circlesApp.table("activeHostLeases", {
  hostId: integer("hostId").primaryKey(),
  streamId: integer("streamId"),
  lastHeartbeatAt: timestamp("lastHeartbeatAt", { withTimezone: true }),
});

/** Durable viewer presence; rows with null leftAt count as viewers or participants. */
export const liveViewers = circlesApp.table(
  "liveViewers",
  {
    streamId: integer("streamId").notNull(),
    userId: integer("userId").notNull(),
    joinedAt: createdAt("joinedAt"),
    /** Viewer lease renewed by authenticated heartbeat calls after joining. */
    lastSeenAt: timestamp("lastSeenAt", { withTimezone: true })
      .notNull()
      .defaultNow(),
    /** Bumped for every fresh viewer media transport, including a rejoin. */
    generation: integer("generation").notNull().default(1),
    leftAt: timestamp("leftAt", { withTimezone: true }),
  },
  (table) => [
    primaryKey({
      name: "liveViewers_pkey",
      columns: [table.streamId, table.userId],
    }),
  ],
);

/** Authenticated, persisted WebRTC signaling messages. */
export const liveSignals = circlesApp.table(
  "liveSignals",
  {
    id: generatedId(),
    streamId: integer("streamId").notNull(),
    fromId: integer("fromId").notNull(),
    toId: integer("toId"),
    kind: liveSignalKind("kind").notNull(),
    /** Sender media lifecycle that produced this signal. */
    fromGeneration: integer("fromGeneration").notNull().default(1),
    /** Recipient media lifecycle allowed to consume this signal. */
    toGeneration: integer("toGeneration").notNull().default(1),
    payload: text("payload").notNull(),
    createdAt: createdAt(),
  },
  (table) => [
    // Every viewer polls this table with WHERE streamId AND toId AND toGeneration
    // ORDER BY id, and teardown/TTL sweeps delete by streamId. It had no secondary
    // index at all, so each poll was a sequential scan of an append-only table that
    // grows with every offer/answer/ICE between every pair of participants.
    index("live_signals_stream_to_id_idx").on(
      table.streamId,
      table.toId,
      table.toGeneration,
      table.id,
    ),
    index("live_signals_stream_created_idx").on(
      table.streamId,
      table.createdAt,
    ),
  ],
);

/** Persisted live chat. Heart reactions are represented as normal ❤ messages. */
export const liveChat = circlesApp.table(
  "liveChat",
  {
    id: generatedId(),
    streamId: integer("streamId").notNull(),
    userId: integer("userId").notNull(),
    userName: varchar("userName", { length: 160 }).notNull(),
    avatar: varchar("avatar", { length: 2048 }).notNull().default(""),
    text: varchar("text", { length: 500 }).notNull(),
    createdAt: createdAt(),
  },
  (table) => [
    index("live_chat_stream_created_id_idx").on(
      table.streamId,
      table.createdAt.desc().nullsFirst(),
      table.id.desc().nullsFirst(),
    ),
    index("live_chat_stream_user_created_idx").on(
      table.streamId,
      table.userId,
      table.createdAt.desc().nullsFirst(),
    ),
  ],
);

/**
 * A host mutes one viewer on one stream. It stops that viewer sending chat there; it does not
 * remove them from the stream. Mirrors operations/migrations/0052_circles_live_mutes_and_schedules.sql.
 */
export const liveViewerMutes = circlesApp.table(
  "liveViewerMutes",
  {
    id: integer("id").generatedByDefaultAsIdentity().primaryKey(),
    streamId: integer("streamId").notNull(),
    userId: integer("userId").notNull(),
    mutedBy: integer("mutedBy").notNull(),
    createdAt: timestamp("createdAt", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    unique("live_viewer_mutes_stream_user_unique").on(
      table.streamId,
      table.userId,
    ),
    index("live_viewer_mutes_user_idx").on(table.userId),
  ],
);

/**
 * A host's scheduled stream. The reminder job sends one push before start and records
 * reminderSentAt, so a stream is never reminded twice. Mirrors migration 0052.
 */
export const scheduledStreams = circlesApp.table(
  "scheduledStreams",
  {
    id: integer("id").generatedByDefaultAsIdentity().primaryKey(),
    hostId: integer("hostId").notNull(),
    circleId: integer("circleId"),
    title: varchar("title", { length: 160 }).notNull(),
    startsAt: timestamp("startsAt", { withTimezone: true }).notNull(),
    reminderSentAt: timestamp("reminderSentAt", { withTimezone: true }),
    startedStreamId: integer("startedStreamId"),
    cancelledAt: timestamp("cancelledAt", { withTimezone: true }),
    createdAt: timestamp("createdAt", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index("scheduled_streams_host_idx").on(table.hostId, table.startsAt),
  ],
);

/**
 * A co-host seat on someone else's live stream. The primary host remains
 * streams.hostId. At most three invited or active rows per stream are enforced
 * by migration 0078; this declaration is the column contract.
 */
export const liveCoHosts = circlesApp.table("liveCoHosts", {
  id: integer("id").generatedByDefaultAsIdentity().primaryKey(),
  streamId: integer("streamId").notNull(),
  userId: integer("userId").notNull(),
  invitedBy: integer("invitedBy").notNull(),
  status: varchar("status", { length: 16 }).notNull(),
  generation: integer("generation").notNull().default(1),
  lastHeartbeatAt: timestamp("lastHeartbeatAt", { withTimezone: true }),
  createdAt: timestamp("createdAt", { withTimezone: true })
    .defaultNow()
    .notNull(),
  joinedAt: timestamp("joinedAt", { withTimezone: true }),
  leftAt: timestamp("leftAt", { withTimezone: true }),
});

export type Stream = typeof streams.$inferSelect;
export type LiveSignal = typeof liveSignals.$inferSelect;
export type LiveCoHost = typeof liveCoHosts.$inferSelect;

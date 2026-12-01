-- Performance indexes for two hot paths that were doing sequential scans.
--
-- 1. liveSignals had no secondary index at all, yet every viewer polls it with
--    WHERE "streamId" AND "toId" AND "toGeneration" ORDER BY id, and stream teardown
--    and TTL sweeps delete by "streamId". The table is append-only and grows with
--    every offer/answer/ICE between every pair of participants.
--
-- 2. The per-sender message rate limiter counts WHERE "authorId" AND
--    "createdAt" > clock_timestamp() - interval '60 seconds' inside the send
--    transaction, while holding the conversation row and an advisory lock. The only
--    existing index leads on "conversationId", so that count scanned the whole
--    messages table and stretched lock hold time for every concurrent sender sharing
--    a conversation.
--
-- CONCURRENTLY is deliberately not used: this file is applied by the reviewed
-- apply_migration path, which runs inside a transaction.
--
-- Safe to re-run.

BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '120s';
SET LOCAL search_path = pg_catalog;

CREATE INDEX IF NOT EXISTS live_signals_stream_to_id_idx
  ON circles_app."liveSignals" ("streamId", "toId", "toGeneration", id);

CREATE INDEX IF NOT EXISTS live_signals_stream_created_idx
  ON circles_app."liveSignals" ("streamId", "createdAt");

CREATE INDEX IF NOT EXISTS messages_author_created_idx
  ON circles_app.messages ("authorId", "createdAt");

COMMIT;

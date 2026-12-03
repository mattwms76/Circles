-- APPLIED live on 3 Dec 2026 as migration version 20261203080642. Do not run it again.
-- Performance indexes for two hot paths that were doing sequential scans.
-- Like 0028-0056, application requires explicit postgres
-- owner approval (SET circles.dbpolicy_approval = 'DBPOLICY_OWNER_APPROVED_V1' in the session).
--
-- 1. liveSignals had no composite index, yet every viewer polls it with
--    WHERE "streamId" AND "toId" AND "toGeneration" ORDER BY id, and stream teardown
--    and TTL sweeps delete by "streamId" and "createdAt". The table is append-only and grows
--    with every offer/answer/ICE between every pair of participants. (0055 adds a single-column
--    "streamId" index to cover the foreign key; it cannot serve the per-viewer poll order.)
--
-- 2. The per-sender message rate limiter counts WHERE "authorId" AND
--    "createdAt" > clock_timestamp() - interval '60 seconds' inside the send
--    transaction, while holding the conversation row and an advisory lock. The only
--    existing index leads on "conversationId", so that count scanned the whole
--    messages table and stretched lock hold time for every concurrent sender sharing
--    a conversation.
--
-- CONCURRENTLY is deliberately not used: this file is applied by the reviewed
-- apply_migration path, which runs inside a transaction. On a large table, run each
-- statement as CREATE INDEX CONCURRENTLY outside a transaction instead.
--
-- Safe to re-run.
--
-- Rollback: DROP INDEX circles_app.live_signals_stream_to_id_idx,
--   circles_app.live_signals_stream_created_idx, circles_app.messages_author_created_idx.
--   No data depends on them.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '120s';
SET LOCAL search_path = pg_catalog;
SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('circles.dbpolicy.v1', 0));

DO $hot_path_indexes$
BEGIN
  IF session_user <> 'postgres' OR current_user <> 'postgres'
    OR pg_catalog.current_setting('circles.dbpolicy_approval', true) IS DISTINCT FROM 'DBPOLICY_OWNER_APPROVED_V1' THEN
    RAISE EXCEPTION 'Hot-path indexes require explicit postgres owner approval';
  END IF;
END
$hot_path_indexes$;

CREATE INDEX IF NOT EXISTS live_signals_stream_to_id_idx
  ON circles_app."liveSignals" ("streamId", "toId", "toGeneration", id);

CREATE INDEX IF NOT EXISTS live_signals_stream_created_idx
  ON circles_app."liveSignals" ("streamId", "createdAt");

CREATE INDEX IF NOT EXISTS messages_author_created_idx
  ON circles_app.messages ("authorId", "createdAt");

COMMIT;

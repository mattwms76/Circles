-- Per-person mute for a conversation (a busy circle chat).
-- APPLIED live on 7 Dec 2026 with postgres owner approval. Do not run it again.
-- (Application needed SET circles.dbpolicy_approval = 'DBPOLICY_OWNER_APPROVED_V1' in the session.)
--
-- A muted conversation still delivers messages and realtime updates; only the push notification
-- for new messages is skipped. The app reads this table defensively, so until the migration is
-- applied nobody is muted and the mute control reports it is unavailable.
--
-- Rollback: drop the table. Mutes are a convenience preference, so no export is needed.
BEGIN;
SET LOCAL lock_timeout = '2s';
SET LOCAL statement_timeout = '30s';
SET LOCAL search_path = pg_catalog;
SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('circles.dbpolicy.v1', 0));

DO $conversation_mutes$
BEGIN
  IF session_user <> 'postgres' OR current_user <> 'postgres'
    OR pg_catalog.current_setting('circles.dbpolicy_approval', true) IS DISTINCT FROM 'DBPOLICY_OWNER_APPROVED_V1' THEN
    RAISE EXCEPTION 'Conversation mutes require explicit postgres owner approval';
  END IF;
  IF pg_catalog.to_regclass('circles_app.conversations') IS NULL
     OR pg_catalog.to_regclass('circles_app.users') IS NULL THEN
    RAISE EXCEPTION 'circles_app.conversations and users are required first';
  END IF;
END
$conversation_mutes$;

CREATE TABLE IF NOT EXISTS circles_app."conversationMutes" (
  "userId" integer NOT NULL REFERENCES circles_app.users("id") ON DELETE CASCADE,
  "conversationId" integer NOT NULL REFERENCES circles_app.conversations("id") ON DELETE CASCADE,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY ("userId", "conversationId")
);
CREATE INDEX IF NOT EXISTS "conversation_mutes_conversation_idx"
  ON circles_app."conversationMutes" ("conversationId");

ALTER TABLE circles_app."conversationMutes" ENABLE ROW LEVEL SECURITY;
ALTER TABLE circles_app."conversationMutes" FORCE ROW LEVEL SECURITY;

-- Runtime access follows the repo pattern (0037, 0052, 0053): the policy lets the runtime role
-- operate; the handlers only ever read or write the caller's own rows.
DROP POLICY IF EXISTS runtime_conversation_mutes_policy ON circles_app."conversationMutes";
CREATE POLICY runtime_conversation_mutes_policy ON circles_app."conversationMutes"
  FOR ALL TO circles_app_runtime USING (true) WITH CHECK (true);

REVOKE ALL ON TABLE circles_app."conversationMutes" FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE circles_app."conversationMutes" TO circles_app_runtime;

COMMIT;

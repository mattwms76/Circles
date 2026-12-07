-- Message replies and reactions
-- Reply-to-message quoting and one emoji reaction per person per message. APPLIED live on 7 Dec 2026.
-- Requires postgres owner approval: SET circles.dbpolicy_approval = 'DBPOLICY_OWNER_APPROVED_V1' in the session.
--
-- Rollback: DROP TABLE circles_app."messageReactions", circles_app."messageReplies". Messages are unaffected.
BEGIN;
SET LOCAL lock_timeout = '2s';
SET LOCAL statement_timeout = '30s';
SET LOCAL search_path = pg_catalog;
SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('circles.dbpolicy.v1', 0));

DO $guard$
BEGIN
  IF session_user <> 'postgres' OR current_user <> 'postgres'
    OR pg_catalog.current_setting('circles.dbpolicy_approval', true) IS DISTINCT FROM 'DBPOLICY_OWNER_APPROVED_V1' THEN
    RAISE EXCEPTION 'Message replies and reactions require explicit postgres owner approval';
  END IF;
  IF pg_catalog.to_regclass('circles_app.messages') IS NULL OR pg_catalog.to_regclass('circles_app.users') IS NULL THEN
    RAISE EXCEPTION 'Required tables are missing: messages, users';
  END IF;
END
$guard$;

CREATE TABLE IF NOT EXISTS circles_app."messageReplies" (
  "messageId" integer PRIMARY KEY REFERENCES circles_app.messages("id") ON DELETE CASCADE,
  "replyToId" integer NOT NULL REFERENCES circles_app.messages("id") ON DELETE CASCADE,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "message_replies_not_self_check" CHECK ("messageId" <> "replyToId")
);
CREATE INDEX IF NOT EXISTS "message_replies_reply_to_idx" ON circles_app."messageReplies" ("replyToId");

CREATE TABLE IF NOT EXISTS circles_app."messageReactions" (
  "messageId" integer NOT NULL REFERENCES circles_app.messages("id") ON DELETE CASCADE,
  "userId" integer NOT NULL REFERENCES circles_app.users("id") ON DELETE CASCADE,
  "emoji" varchar(16) NOT NULL,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY ("messageId", "userId")
);
CREATE INDEX IF NOT EXISTS "message_reactions_message_idx" ON circles_app."messageReactions" ("messageId");

ALTER TABLE circles_app."messageReplies" ENABLE ROW LEVEL SECURITY;
ALTER TABLE circles_app."messageReplies" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS runtime_message_replies_policy ON circles_app."messageReplies";
CREATE POLICY runtime_message_replies_policy ON circles_app."messageReplies"
  FOR ALL TO circles_app_runtime USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS circles_app_deny_anon_authenticated ON circles_app."messageReplies";
CREATE POLICY circles_app_deny_anon_authenticated ON circles_app."messageReplies" AS RESTRICTIVE
  FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);
REVOKE ALL ON TABLE circles_app."messageReplies" FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE circles_app."messageReplies" TO circles_app_runtime;

ALTER TABLE circles_app."messageReactions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE circles_app."messageReactions" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS runtime_message_reactions_policy ON circles_app."messageReactions";
CREATE POLICY runtime_message_reactions_policy ON circles_app."messageReactions"
  FOR ALL TO circles_app_runtime USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS circles_app_deny_anon_authenticated ON circles_app."messageReactions";
CREATE POLICY circles_app_deny_anon_authenticated ON circles_app."messageReactions" AS RESTRICTIVE
  FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);
REVOKE ALL ON TABLE circles_app."messageReactions" FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE circles_app."messageReactions" TO circles_app_runtime;

COMMIT;

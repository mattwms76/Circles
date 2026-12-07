-- APPLIED live on 7 Dec 2026 with postgres owner approval, straight after 0066.
-- Gives circles_app."conversationMutes" the same restrictive deny policy every other circles_app
-- table carries, so a public API role can never read or write it even if a grant were added later.
BEGIN;
SET LOCAL lock_timeout = '2s';
SET LOCAL statement_timeout = '30s';
SET LOCAL search_path = pg_catalog;
SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('circles.dbpolicy.v1', 0));
DO $deny_policy$
BEGIN
  IF session_user <> 'postgres' OR current_user <> 'postgres'
    OR pg_catalog.current_setting('circles.dbpolicy_approval', true) IS DISTINCT FROM 'DBPOLICY_OWNER_APPROVED_V1' THEN
    RAISE EXCEPTION 'The deny policy requires explicit postgres owner approval';
  END IF;
  IF pg_catalog.to_regclass('circles_app."conversationMutes"') IS NULL THEN
    RAISE EXCEPTION '0066_circles_conversation_mutes must be applied before 0067';
  END IF;
END
$deny_policy$;

DROP POLICY IF EXISTS circles_app_deny_anon_authenticated ON circles_app."conversationMutes";
CREATE POLICY circles_app_deny_anon_authenticated ON circles_app."conversationMutes"
  AS RESTRICTIVE FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);
COMMIT;

-- Extra photos on a post (multi-photo moments).
-- APPLIED live on 8 Dec 2026 with postgres owner approval. Do not run it again.
-- Required: SET circles.dbpolicy_approval = 'DBPOLICY_OWNER_APPROVED_V1'.
-- The first photo stays on posts.media; additional photos live here, ordered by position.
-- The server probes for this table and skips extras until it exists (same pattern as 0058/0068).
--
-- Rollback: DROP TABLE circles_app."postExtraMedia". Existing single-photo posts keep working.
BEGIN;
SET LOCAL lock_timeout = '2s';
SET LOCAL statement_timeout = '30s';
SET LOCAL search_path = pg_catalog;
SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('circles.dbpolicy.v1', 0));

DO $post_extra_media$
BEGIN
  IF session_user <> 'postgres' OR current_user <> 'postgres'
    OR pg_catalog.current_setting('circles.dbpolicy_approval', true) IS DISTINCT FROM 'DBPOLICY_OWNER_APPROVED_V1' THEN
    RAISE EXCEPTION 'Post extra media requires explicit postgres owner approval';
  END IF;
  IF pg_catalog.to_regclass('circles_app.posts') IS NULL THEN
    RAISE EXCEPTION 'circles_app.posts is required first';
  END IF;
END
$post_extra_media$;

CREATE TABLE IF NOT EXISTS circles_app."postExtraMedia" (
  "postId" integer NOT NULL REFERENCES circles_app.posts("id") ON DELETE CASCADE,
  "position" smallint NOT NULL,
  "media" varchar(2048) NOT NULL,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY ("postId", "position"),
  CONSTRAINT "post_extra_media_position_check" CHECK ("position" BETWEEN 1 AND 9),
  CONSTRAINT "post_extra_media_media_check" CHECK ("media" LIKE '/media/social-encrypted/%')
);
CREATE INDEX IF NOT EXISTS "post_extra_media_media_idx" ON circles_app."postExtraMedia" ("media");

ALTER TABLE circles_app."postExtraMedia" ENABLE ROW LEVEL SECURITY;
ALTER TABLE circles_app."postExtraMedia" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS runtime_post_extra_media_policy ON circles_app."postExtraMedia";
CREATE POLICY runtime_post_extra_media_policy ON circles_app."postExtraMedia"
  FOR ALL TO circles_app_runtime USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS circles_app_deny_anon_authenticated ON circles_app."postExtraMedia";
CREATE POLICY circles_app_deny_anon_authenticated ON circles_app."postExtraMedia" AS RESTRICTIVE
  FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);
REVOKE ALL ON TABLE circles_app."postExtraMedia" FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE circles_app."postExtraMedia" TO circles_app_runtime;

COMMIT;

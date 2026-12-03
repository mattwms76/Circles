-- APPLIED live outside the tracked migration history: confirmed in the live catalog on
-- 3 Dec 2026. Do not run it again.
-- Video post posters: one still image per video post, shown in feeds before the video loads.
-- Like 0028-0055, application requires explicit postgres
-- owner approval (SET circles.dbpolicy_approval = 'DBPOLICY_OWNER_APPROVED_V1' in the session).
--
-- The client grabs a frame from a video before upload and uploads it as a normal managed image
-- through social.upload. createPost then links that upload to the new post here. The poster is
-- just another reference to a socialUploads row: GET /api/media/ authorizes it through the same
-- post/circle checks as the video itself, and post deletion releases it the same way.
--
-- This is a separate table rather than a posts column so code that ships before this migration
-- keeps reading posts unchanged; the server probes for the table and skips posters until it
-- exists. Nothing existing is rewritten.
--
-- Rollback: DROP TABLE circles_app."postVideoPosters". Video posts keep working without a poster;
-- the poster uploads become unreferenced and fall to the normal upload reclamation path.
BEGIN;
SET LOCAL lock_timeout = '2s';
SET LOCAL statement_timeout = '30s';
SET LOCAL search_path = pg_catalog;
SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('circles.dbpolicy.v1', 0));

DO $post_video_posters$
BEGIN
  IF session_user <> 'postgres' OR current_user <> 'postgres'
    OR pg_catalog.current_setting('circles.dbpolicy_approval', true) IS DISTINCT FROM 'DBPOLICY_OWNER_APPROVED_V1' THEN
    RAISE EXCEPTION 'Video post posters require explicit postgres owner approval';
  END IF;
  IF pg_catalog.to_regclass('circles_app.posts') IS NULL THEN
    RAISE EXCEPTION 'circles_app.posts is required first';
  END IF;
END
$post_video_posters$;

CREATE TABLE IF NOT EXISTS circles_app."postVideoPosters" (
  "postId" integer PRIMARY KEY REFERENCES circles_app.posts("id") ON DELETE CASCADE,
  "poster" varchar(2048) NOT NULL,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  -- Only a managed encrypted upload can be a poster; never a starter asset or external URL.
  CONSTRAINT "post_video_posters_poster_check" CHECK ("poster" LIKE '/media/social-encrypted/%')
);
-- Media authorization and upload reclamation look posters up by URL.
CREATE INDEX IF NOT EXISTS "post_video_posters_poster_idx"
  ON circles_app."postVideoPosters" ("poster");

ALTER TABLE circles_app."postVideoPosters" ENABLE ROW LEVEL SECURITY;
ALTER TABLE circles_app."postVideoPosters" FORCE ROW LEVEL SECURITY;

-- Runtime access follows the repo pattern (0037, 0052, 0053): the policy lets the runtime role
-- operate; ownership, post type and media checks are enforced by createPost.
DROP POLICY IF EXISTS runtime_post_video_posters_policy ON circles_app."postVideoPosters";
CREATE POLICY runtime_post_video_posters_policy ON circles_app."postVideoPosters"
  FOR ALL TO circles_app_runtime USING (true) WITH CHECK (true);
-- Defence in depth, as 0054 added for every newer table.
DROP POLICY IF EXISTS circles_app_deny_anon_authenticated ON circles_app."postVideoPosters";
CREATE POLICY circles_app_deny_anon_authenticated ON circles_app."postVideoPosters" AS RESTRICTIVE
  FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);

REVOKE ALL ON TABLE circles_app."postVideoPosters" FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE circles_app."postVideoPosters" TO circles_app_runtime;

COMMIT;

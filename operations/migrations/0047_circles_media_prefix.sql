-- APPLIED live outside the tracked migration history: confirmed in the live catalog on
-- 3 Dec 2026. Do not run it again.
-- Buyer handoff: rewrite stored media paths and the admin session provider value.
-- Needs explicit postgres owner approval (see the guard below).
-- Apply after 0046_circles_block_cutoffs.sql through the reviewed private PostgreSQL
-- migration process, in the same window as the API that writes /media/ paths.
-- Safe to re-run.
--
-- What it does
--   * Rewrites the historical managed-media prefix to /media/ on text columns that store it.
--   * Rewrites the nine historical starter photograph URLs to in-repo /starter/ paths.
--   * Replaces circles_stories.stories stories_media_check so new story rows use /media/.
--   * When circles_admin.sessions exists, rewrites auth_provider and the runtime policies
--     that previously required the old provider name.
--
-- The old prefix, host, and provider name appear below because they are the values
-- already stored. Do not run this against a database you do not own.
--
-- Rollback is not automatic: restored rows would need the previous prefix and the
-- previous stories check. Take a backup before applying.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '120s';
DO $owner_approval$
BEGIN
  IF session_user <> 'postgres' OR current_user <> 'postgres'
    OR pg_catalog.current_setting('circles.dbpolicy_approval', true) IS DISTINCT FROM 'DBPOLICY_OWNER_APPROVED_V1' THEN
    RAISE EXCEPTION 'Media prefix rewrite requires explicit postgres owner approval (SET circles.dbpolicy_approval = ''DBPOLICY_OWNER_APPROVED_V1'' in the same session)';
  END IF;
END
$owner_approval$;

SELECT pg_catalog.pg_advisory_xact_lock(
  pg_catalog.hashtextextended('circles_app.media_prefix_v1'::text, 0)
);

ALTER TABLE circles_stories.stories DROP CONSTRAINT IF EXISTS stories_media_check;

UPDATE circles_stories.stories
SET media = replace(media, '/manus-storage/', '/media/')
WHERE media LIKE '/manus-storage/%';

UPDATE circles_app.profiles
SET avatar = replace(avatar, '/manus-storage/', '/media/')
WHERE avatar LIKE '/manus-storage/%';

UPDATE circles_app.profiles
SET cover = replace(cover, '/manus-storage/', '/media/')
WHERE cover LIKE '/manus-storage/%';

UPDATE circles_app.circles
SET image = replace(image, '/manus-storage/', '/media/')
WHERE image LIKE '/manus-storage/%';

UPDATE circles_app.posts
SET media = replace(media, '/manus-storage/', '/media/')
WHERE media LIKE '/manus-storage/%';

UPDATE circles_app.messages
SET media = replace(media, '/manus-storage/', '/media/')
WHERE media LIKE '/manus-storage/%';

UPDATE circles_app."socialUploads"
SET url = replace(url, '/manus-storage/', '/media/')
WHERE url LIKE '/manus-storage/%';

UPDATE circles_app.streams
SET thumbnail = replace(thumbnail, '/manus-storage/', '/media/')
WHERE thumbnail LIKE '/manus-storage/%';

UPDATE circles_app."liveChat"
SET avatar = replace(avatar, '/manus-storage/', '/media/')
WHERE avatar LIKE '/manus-storage/%';

-- Historical starter photographs. Exact URL match only.
UPDATE circles_app.profiles AS row
SET avatar = starter.path
FROM (
  VALUES
    ('https://files.manuscdn.com/search-media/310519663989254838/h8FkA94wGqT5j3lFnFB1M8/ZgGJzfWyY9fwJoZLPkvxrP.jpg', '/starter/mountains.jpg'),
    ('https://files.manuscdn.com/search-media/310519663989254838/h8FkA94wGqT5j3lFnFB1M8/zbRoFfVCeGtCAfdL7AfjC.jpg', '/starter/lake.jpg'),
    ('https://files.manuscdn.com/search-media/310519663989254838/h8FkA94wGqT5j3lFnFB1M8/VNHqQTYTLh8nDJ2u4aeb8i.jpeg', '/starter/coffee.jpeg'),
    ('https://files.manuscdn.com/search-media/310519663989254838/h8FkA94wGqT5j3lFnFB1M8/NUTTRxAHJdmYnRhkq42pfE.jpeg', '/starter/portrait-1.jpeg'),
    ('https://files.manuscdn.com/search-media/310519663989254838/h8FkA94wGqT5j3lFnFB1M8/8FZ5aYhFA4zqa3ZhJHqiJj.jpg', '/starter/portrait-2.jpg'),
    ('https://files.manuscdn.com/search-media/310519663989254838/h8FkA94wGqT5j3lFnFB1M8/gFnPS8tbb4u6WyHZo9Ax5c.jpg', '/starter/portrait-3.jpg'),
    ('https://files.manuscdn.com/search-media/310519663989254838/h8FkA94wGqT5j3lFnFB1M8/PdFjW97bZiC7Up8biFK6Fo.jpg', '/starter/portrait-4.jpg'),
    ('https://files.manuscdn.com/search-media/310519663989254838/h8FkA94wGqT5j3lFnFB1M8/bRVqsyasnfvtCASQLyRKfG.jpeg', '/starter/portrait-5.jpeg'),
    ('https://files.manuscdn.com/search-media/310519663989254838/h8FkA94wGqT5j3lFnFB1M8/hetf6jCCnRySviFFgCKUTf.jpg', '/starter/portrait-6.jpg')
) AS starter(legacy, path)
WHERE row.avatar = starter.legacy;

UPDATE circles_app.profiles AS row
SET cover = starter.path
FROM (
  VALUES
    ('https://files.manuscdn.com/search-media/310519663989254838/h8FkA94wGqT5j3lFnFB1M8/ZgGJzfWyY9fwJoZLPkvxrP.jpg', '/starter/mountains.jpg'),
    ('https://files.manuscdn.com/search-media/310519663989254838/h8FkA94wGqT5j3lFnFB1M8/zbRoFfVCeGtCAfdL7AfjC.jpg', '/starter/lake.jpg'),
    ('https://files.manuscdn.com/search-media/310519663989254838/h8FkA94wGqT5j3lFnFB1M8/VNHqQTYTLh8nDJ2u4aeb8i.jpeg', '/starter/coffee.jpeg')
) AS starter(legacy, path)
WHERE row.cover = starter.legacy;

UPDATE circles_app.circles AS row
SET image = starter.path
FROM (
  VALUES
    ('https://files.manuscdn.com/search-media/310519663989254838/h8FkA94wGqT5j3lFnFB1M8/ZgGJzfWyY9fwJoZLPkvxrP.jpg', '/starter/mountains.jpg'),
    ('https://files.manuscdn.com/search-media/310519663989254838/h8FkA94wGqT5j3lFnFB1M8/zbRoFfVCeGtCAfdL7AfjC.jpg', '/starter/lake.jpg'),
    ('https://files.manuscdn.com/search-media/310519663989254838/h8FkA94wGqT5j3lFnFB1M8/VNHqQTYTLh8nDJ2u4aeb8i.jpeg', '/starter/coffee.jpeg')
) AS starter(legacy, path)
WHERE row.image = starter.legacy;

ALTER TABLE circles_stories.stories
  ADD CONSTRAINT stories_media_check
  CHECK (
    media IS NULL
    OR media ~ '^/media/social-encrypted/[1-9][0-9]*/[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.(jpg|png|webp|mp4)\.enc$'
  );

DO $admin_sessions$
BEGIN
  IF to_regclass('circles_admin.sessions') IS NULL THEN
    RETURN;
  END IF;

  UPDATE circles_admin.sessions
  SET auth_provider = 'email'
  WHERE auth_provider = 'manus';

  EXECUTE 'DROP POLICY IF EXISTS circles_admin_runtime_sessions_insert ON circles_admin.sessions';
  EXECUTE $policy$
    CREATE POLICY circles_admin_runtime_sessions_insert
    ON circles_admin.sessions
    FOR INSERT
    TO circles_admin_runtime
    WITH CHECK ((auth_provider)::text = 'email'::text)
  $policy$;

  EXECUTE 'DROP POLICY IF EXISTS circles_admin_runtime_sessions_update ON circles_admin.sessions';
  EXECUTE $policy$
    CREATE POLICY circles_admin_runtime_sessions_update
    ON circles_admin.sessions
    FOR UPDATE
    TO circles_admin_runtime
    USING (true)
    WITH CHECK ((auth_provider)::text = ANY ((ARRAY['email'::character varying, 'supabase'::character varying])::text[]))
  $policy$;
END
$admin_sessions$;

COMMIT;

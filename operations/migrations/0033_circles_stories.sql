-- Stories v1, PREPARED ONLY. Do not apply without exact owner approval and matching backup scope.
-- Visibility expires after 24 hours. This file itself does not purge rows or stored media and
-- changes no existing circles_app table, record, health function or cron schedule. Later
-- migrations build on it: 0040 adds circles_stories.purge_expired_stories() and its daily
-- circles-stories-purge-v1 cron job (rows and media are purged seven days after expiry), and
-- 0047 replaces stories_media_check so new rows use the /media/ prefix.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';
DO $preflight$
BEGIN
  IF current_user <> 'postgres' THEN
    RAISE EXCEPTION 'Stories installation requires the schema owner';
  END IF;
  IF pg_catalog.to_regclass('circles_app.users') IS NULL
     OR pg_catalog.to_regclass('circles_app.circles') IS NULL
     OR NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'circles_app_runtime') THEN
    RAISE EXCEPTION 'Stories prerequisites are unavailable';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_namespace WHERE nspname = 'circles_stories') THEN
    RAISE EXCEPTION 'Stories schema already exists; inspect before proceeding';
  END IF;
END
$preflight$;
CREATE SCHEMA circles_stories AUTHORIZATION postgres;
REVOKE ALL ON SCHEMA circles_stories FROM PUBLIC, anon, authenticated, service_role;
GRANT USAGE ON SCHEMA circles_stories TO circles_app_runtime;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA circles_stories REVOKE ALL ON TABLES FROM PUBLIC;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA circles_stories REVOKE ALL ON SEQUENCES FROM PUBLIC;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA circles_stories REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;

CREATE TABLE circles_stories.stories (
  id integer GENERATED ALWAYS AS IDENTITY,
  "authorId" integer NOT NULL,
  "circleId" integer,
  "operationId" character varying(96) NOT NULL,
  "payloadHash" character varying(64) NOT NULL,
  text text NOT NULL,
  media character varying(2048),
  "mediaType" character varying(8) NOT NULL,
  "createdAt" timestamp with time zone NOT NULL DEFAULT pg_catalog.statement_timestamp(),
  "expiresAt" timestamp with time zone NOT NULL DEFAULT (pg_catalog.statement_timestamp() + interval '24 hours'),
  "deletedAt" timestamp with time zone,
  CONSTRAINT stories_pkey PRIMARY KEY (id),
  CONSTRAINT stories_author_id_fkey FOREIGN KEY ("authorId") REFERENCES circles_app.users(id) ON DELETE CASCADE,
  CONSTRAINT stories_circle_id_fkey FOREIGN KEY ("circleId") REFERENCES circles_app.circles(id) ON DELETE CASCADE,
  CONSTRAINT stories_author_operation_unique UNIQUE ("authorId", "operationId"),
  CONSTRAINT stories_operation_id_check CHECK ("operationId" ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  CONSTRAINT stories_payload_hash_check CHECK ("payloadHash" ~ '^[0-9a-f]{64}$'),
  CONSTRAINT stories_expiry_check CHECK ("expiresAt" = "createdAt" + interval '24 hours'),
  CONSTRAINT stories_text_check CHECK (pg_catalog.char_length(text) <= 2000),
  CONSTRAINT stories_content_check CHECK (
    ("mediaType" = 'text' AND media IS NULL AND pg_catalog.btrim(text) <> '')
    OR ("mediaType" IN ('photo', 'video') AND media IS NOT NULL)
  ),
  CONSTRAINT stories_media_check CHECK (media IS NULL OR media ~ '^/manus-storage/social-encrypted/[1-9][0-9]*/[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.(jpg|png|webp|mp4)\.enc$')
);
CREATE INDEX stories_author_created_idx ON circles_stories.stories ("authorId", "createdAt" DESC, id DESC);
CREATE INDEX stories_expires_idx ON circles_stories.stories ("expiresAt", "authorId");
CREATE INDEX stories_media_idx ON circles_stories.stories (media) WHERE media IS NOT NULL;
CREATE INDEX stories_circle_idx ON circles_stories.stories ("circleId") WHERE "circleId" IS NOT NULL;

CREATE TABLE circles_stories.story_views (
  "storyId" integer NOT NULL,
  "viewerId" integer NOT NULL,
  "watchedAt" timestamp with time zone NOT NULL DEFAULT pg_catalog.statement_timestamp(),
  CONSTRAINT story_views_pkey PRIMARY KEY ("storyId", "viewerId"),
  CONSTRAINT story_views_story_id_fkey FOREIGN KEY ("storyId") REFERENCES circles_stories.stories(id) ON DELETE CASCADE,
  CONSTRAINT story_views_viewer_id_fkey FOREIGN KEY ("viewerId") REFERENCES circles_app.users(id) ON DELETE CASCADE
);
CREATE INDEX story_views_viewer_idx ON circles_stories.story_views ("viewerId", "storyId");
ALTER TABLE circles_stories.stories ENABLE ROW LEVEL SECURITY;
ALTER TABLE circles_stories.stories FORCE ROW LEVEL SECURITY;
ALTER TABLE circles_stories.story_views ENABLE ROW LEVEL SECURITY;
ALTER TABLE circles_stories.story_views FORCE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA circles_stories FROM PUBLIC, anon, authenticated, service_role, circles_app_runtime;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA circles_stories FROM PUBLIC, anon, authenticated, service_role, circles_app_runtime;
-- The runtime can read and publish, but cannot edit media/content/audience/time after publication.
GRANT SELECT ON circles_stories.stories TO circles_app_runtime;
GRANT INSERT ("authorId", "circleId", "operationId", "payloadHash", text, media, "mediaType") ON circles_stories.stories TO circles_app_runtime;
GRANT UPDATE ("deletedAt") ON circles_stories.stories TO circles_app_runtime;
GRANT USAGE ON SEQUENCE circles_stories.stories_id_seq TO circles_app_runtime;
GRANT SELECT ON circles_stories.story_views TO circles_app_runtime;
GRANT INSERT ("storyId", "viewerId") ON circles_stories.story_views TO circles_app_runtime;
CREATE POLICY stories_runtime_select ON circles_stories.stories FOR SELECT TO circles_app_runtime USING (true);
CREATE POLICY stories_runtime_insert ON circles_stories.stories FOR INSERT TO circles_app_runtime WITH CHECK (true);
CREATE POLICY stories_runtime_update ON circles_stories.stories FOR UPDATE TO circles_app_runtime USING (true) WITH CHECK (true);
CREATE POLICY story_views_runtime_select ON circles_stories.story_views FOR SELECT TO circles_app_runtime USING (true);
CREATE POLICY story_views_runtime_insert ON circles_stories.story_views FOR INSERT TO circles_app_runtime WITH CHECK (true);
-- These policies grant only the private server role, not a client JWT role. Per-viewer resource
-- authorization belongs to the API's authenticated transactions, as in the other private schemas.
COMMIT;

-- Live catalog objects the app, the database, and the admin contract share.
-- Idempotent: a database that already has these relations is unchanged.
-- Activity kinds include membership_requested because that is the live check.
BEGIN;
SET LOCAL lock_timeout = '2s';
SET LOCAL statement_timeout = '30s';
SET LOCAL search_path = pg_catalog;

CREATE TABLE IF NOT EXISTS circles_app."circleEvents" (
  id integer GENERATED ALWAYS AS IDENTITY,
  "circleId" integer NOT NULL,
  "creatorId" integer NOT NULL,
  title character varying(120) NOT NULL,
  description character varying(2000) NOT NULL DEFAULT ''::character varying,
  location character varying(200) NOT NULL DEFAULT ''::character varying,
  "startsAt" timestamp with time zone NOT NULL,
  "endsAt" timestamp with time zone,
  "createdAt" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "circleEvents_pkey" PRIMARY KEY (id),
  CONSTRAINT "circleEvents_circleId_fkey" FOREIGN KEY ("circleId") REFERENCES circles_app.circles(id) ON DELETE CASCADE,
  CONSTRAINT "circleEvents_creatorId_fkey" FOREIGN KEY ("creatorId") REFERENCES circles_app.users(id) ON DELETE CASCADE,
  CONSTRAINT circle_events_ends_after_starts_check CHECK ("endsAt" IS NULL OR "endsAt" > "startsAt"),
  CONSTRAINT circle_events_title_check CHECK (length(btrim(title::text)) > 0)
);

CREATE TABLE IF NOT EXISTS circles_app."circleEventRsvps" (
  "eventId" integer NOT NULL,
  "userId" integer NOT NULL,
  status character varying(8) NOT NULL,
  "updatedAt" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "circleEventRsvps_pkey" PRIMARY KEY ("eventId", "userId"),
  CONSTRAINT "circleEventRsvps_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES circles_app."circleEvents"(id) ON DELETE CASCADE,
  CONSTRAINT "circleEventRsvps_userId_fkey" FOREIGN KEY ("userId") REFERENCES circles_app.users(id) ON DELETE CASCADE,
  CONSTRAINT circle_event_rsvps_status_check CHECK (status::text = ANY (ARRAY['going'::character varying, 'maybe'::character varying, 'no'::character varying]::text[]))
);

CREATE TABLE IF NOT EXISTS circles_app."commentClientIds" (
  "authorId" integer NOT NULL,
  "postId" integer NOT NULL,
  "clientCommentId" character varying(96) NOT NULL,
  "commentId" integer NOT NULL,
  "createdAt" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "commentClientIds_pkey" PRIMARY KEY ("authorId", "postId", "clientCommentId"),
  CONSTRAINT "commentClientIds_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES circles_app.users(id) ON DELETE CASCADE,
  CONSTRAINT "commentClientIds_commentId_fkey" FOREIGN KEY ("commentId") REFERENCES circles_app.comments(id) ON DELETE CASCADE,
  CONSTRAINT "commentClientIds_postId_fkey" FOREIGN KEY ("postId") REFERENCES circles_app.posts(id) ON DELETE CASCADE,
  CONSTRAINT comment_client_ids_id_check CHECK ("clientCommentId"::text ~ '^[A-Za-z0-9][A-Za-z0-9_-]{15,95}$'::text)
);

CREATE TABLE IF NOT EXISTS circles_app."conversationMutes" (
  "userId" integer NOT NULL,
  "conversationId" integer NOT NULL,
  "createdAt" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "conversationMutes_pkey" PRIMARY KEY ("userId", "conversationId"),
  CONSTRAINT "conversationMutes_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES circles_app.conversations(id) ON DELETE CASCADE,
  CONSTRAINT "conversationMutes_userId_fkey" FOREIGN KEY ("userId") REFERENCES circles_app.users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS circles_app."messageReactions" (
  "messageId" integer NOT NULL,
  "userId" integer NOT NULL,
  emoji character varying(16) NOT NULL,
  "createdAt" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "messageReactions_pkey" PRIMARY KEY ("messageId", "userId"),
  CONSTRAINT "messageReactions_messageId_fkey" FOREIGN KEY ("messageId") REFERENCES circles_app.messages(id) ON DELETE CASCADE,
  CONSTRAINT "messageReactions_userId_fkey" FOREIGN KEY ("userId") REFERENCES circles_app.users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS circles_app."messageReplies" (
  "messageId" integer NOT NULL,
  "replyToId" integer NOT NULL,
  "createdAt" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "messageReplies_pkey" PRIMARY KEY ("messageId"),
  CONSTRAINT "messageReplies_messageId_fkey" FOREIGN KEY ("messageId") REFERENCES circles_app.messages(id) ON DELETE CASCADE,
  CONSTRAINT "messageReplies_replyToId_fkey" FOREIGN KEY ("replyToId") REFERENCES circles_app.messages(id) ON DELETE CASCADE,
  CONSTRAINT message_replies_not_self_check CHECK ("messageId" <> "replyToId")
);

CREATE TABLE IF NOT EXISTS circles_app."postMediaAlts" (
  "postId" integer NOT NULL,
  alt character varying(1000) NOT NULL,
  "updatedAt" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "postMediaAlts_pkey" PRIMARY KEY ("postId"),
  CONSTRAINT "postMediaAlts_postId_fkey" FOREIGN KEY ("postId") REFERENCES circles_app.posts(id) ON DELETE CASCADE,
  CONSTRAINT post_media_alts_alt_check CHECK (length(btrim(alt::text)) > 0)
);

DO $parity_indexes$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_class WHERE relname = 'circle_event_rsvps_user_idx') THEN
    CREATE INDEX circle_event_rsvps_user_idx ON circles_app."circleEventRsvps" ("userId");
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_class WHERE relname = 'circle_events_circle_starts_idx') THEN
    CREATE INDEX circle_events_circle_starts_idx ON circles_app."circleEvents" ("circleId", "startsAt");
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_class WHERE relname = 'comment_client_ids_comment_idx') THEN
    CREATE UNIQUE INDEX comment_client_ids_comment_idx ON circles_app."commentClientIds" ("commentId");
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_class WHERE relname = 'conversation_mutes_conversation_idx') THEN
    CREATE INDEX conversation_mutes_conversation_idx ON circles_app."conversationMutes" ("conversationId");
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_class WHERE relname = 'message_reactions_message_idx') THEN
    CREATE INDEX message_reactions_message_idx ON circles_app."messageReactions" ("messageId");
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_class WHERE relname = 'message_replies_reply_to_idx') THEN
    CREATE INDEX message_replies_reply_to_idx ON circles_app."messageReplies" ("replyToId");
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_class WHERE relname = 'comments_author_idx') THEN
    CREATE INDEX comments_author_idx ON circles_app.comments ("authorId");
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_class WHERE relname = 'messages_author_idx') THEN
    CREATE INDEX messages_author_idx ON circles_app.messages ("authorId");
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_class WHERE relname = 'reports_reporter_idx') THEN
    CREATE INDEX reports_reporter_idx ON circles_app.reports ("reporterId");
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_class WHERE relname = 'moderation_cases_subject_user_idx') THEN
    CREATE INDEX moderation_cases_subject_user_idx ON circles_app."moderationCases" ("subjectUserId");
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_class WHERE relname = 'circles_app_circles_pinned_post_id_fk_idx') THEN
    CREATE INDEX circles_app_circles_pinned_post_id_fk_idx ON circles_app.circles ("pinnedPostId");
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_class WHERE relname = 'circles_pinned_post_same_circle_db17_idx') THEN
    CREATE INDEX circles_pinned_post_same_circle_db17_idx ON circles_app.circles ("pinnedPostId", id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_constraint WHERE conname = 'circles_posts_id_circle_id_db17_key') THEN
    ALTER TABLE circles_app.posts
      ADD CONSTRAINT circles_posts_id_circle_id_db17_key UNIQUE (id, "circleId");
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_constraint WHERE conname = 'circles_pinned_post_same_circle_db17_fkey') THEN
    ALTER TABLE circles_app.circles
      ADD CONSTRAINT circles_pinned_post_same_circle_db17_fkey
      FOREIGN KEY ("pinnedPostId", id) REFERENCES circles_app.posts (id, "circleId")
      ON DELETE SET NULL ("pinnedPostId");
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_constraint WHERE conname = 'circles_category_check') THEN
    ALTER TABLE circles_app.circles
      ADD CONSTRAINT circles_category_check
      CHECK (category::text = ANY (ARRAY['Lifestyle'::character varying, 'Outdoors'::character varying, 'Design'::character varying, 'Photography'::character varying, 'Fitness'::character varying, 'Music'::character varying, 'Food'::character varying, 'Travel'::character varying, 'Books'::character varying, 'Gaming'::character varying, 'Technology'::character varying, 'Art'::character varying]::text[]));
  END IF;
END
$parity_indexes$;

ALTER TABLE circles_app."activityItems" DROP CONSTRAINT IF EXISTS activity_items_kind_check;
ALTER TABLE circles_app."activityItems" ADD CONSTRAINT activity_items_kind_check
  CHECK (kind::text = ANY (ARRAY['comment_on_your_post'::character varying, 'membership_requested'::character varying, 'membership_approved'::character varying, 'moderation_post_removed'::character varying, 'moderation_appeal_received'::character varying, 'moderation_appeal_decided'::character varying]::text[]));
ALTER TABLE circles_app."activityItems" DROP CONSTRAINT IF EXISTS activity_items_target_shape_check;
ALTER TABLE circles_app."activityItems" ADD CONSTRAINT activity_items_target_shape_check
  CHECK ((kind::text <> ALL (ARRAY['membership_approved'::character varying, 'membership_requested'::character varying]::text[])) OR "postId" IS NULL);

ALTER TABLE circles_app.streams VALIDATE CONSTRAINT live_stream_host_history_fkey;

DO $parity_rls$
DECLARE
  rel text;
BEGIN
  FOREACH rel IN ARRAY ARRAY['circleEvents','circleEventRsvps','commentClientIds','conversationMutes','messageReactions','messageReplies','postMediaAlts']
  LOOP
    EXECUTE format('ALTER TABLE circles_app.%I ENABLE ROW LEVEL SECURITY', rel);
    EXECUTE format('ALTER TABLE circles_app.%I FORCE ROW LEVEL SECURITY', rel);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON circles_app.%I TO circles_app_runtime', rel);
    IF NOT EXISTS (
      SELECT 1 FROM pg_catalog.pg_policies
      WHERE schemaname = 'circles_app' AND tablename = rel AND policyname = 'circles_app_deny_anon_authenticated'
    ) THEN
      EXECUTE format(
        'CREATE POLICY circles_app_deny_anon_authenticated ON circles_app.%I AS RESTRICTIVE FOR ALL TO anon, authenticated USING (false) WITH CHECK (false)',
        rel
      );
    END IF;
  END LOOP;
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_policies WHERE schemaname='circles_app' AND tablename='circleEvents' AND policyname='runtime_circle_events_policy') THEN
    CREATE POLICY runtime_circle_events_policy ON circles_app."circleEvents" FOR ALL TO circles_app_runtime USING (true) WITH CHECK (true);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_policies WHERE schemaname='circles_app' AND tablename='circleEventRsvps' AND policyname='runtime_circle_event_rsvps_policy') THEN
    CREATE POLICY runtime_circle_event_rsvps_policy ON circles_app."circleEventRsvps" FOR ALL TO circles_app_runtime USING (true) WITH CHECK (true);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_policies WHERE schemaname='circles_app' AND tablename='commentClientIds' AND policyname='runtime_comment_client_ids_policy') THEN
    CREATE POLICY runtime_comment_client_ids_policy ON circles_app."commentClientIds" FOR ALL TO circles_app_runtime USING (true) WITH CHECK (true);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_policies WHERE schemaname='circles_app' AND tablename='conversationMutes' AND policyname='runtime_conversation_mutes_policy') THEN
    CREATE POLICY runtime_conversation_mutes_policy ON circles_app."conversationMutes" FOR ALL TO circles_app_runtime USING (true) WITH CHECK (true);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_policies WHERE schemaname='circles_app' AND tablename='messageReactions' AND policyname='runtime_message_reactions_policy') THEN
    CREATE POLICY runtime_message_reactions_policy ON circles_app."messageReactions" FOR ALL TO circles_app_runtime USING (true) WITH CHECK (true);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_policies WHERE schemaname='circles_app' AND tablename='messageReplies' AND policyname='runtime_message_replies_policy') THEN
    CREATE POLICY runtime_message_replies_policy ON circles_app."messageReplies" FOR ALL TO circles_app_runtime USING (true) WITH CHECK (true);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_policies WHERE schemaname='circles_app' AND tablename='postMediaAlts' AND policyname='runtime_post_media_alts_policy') THEN
    CREATE POLICY runtime_post_media_alts_policy ON circles_app."postMediaAlts" FOR ALL TO circles_app_runtime USING (true) WITH CHECK (true);
  END IF;
END
$parity_rls$;

COMMIT;

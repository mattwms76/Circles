-- Prepared only. Apply after accepted 0061-0063 in the assembled chain; never apply from a feature worktree.
-- Receipt hashes contain no plaintext. Parent IDs deliberately have no FK: parent deletion must
-- preserve actor/operation/payload tombstones. Actor deletion intentionally erases these receipts.
BEGIN;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='30s';
SET LOCAL search_path=pg_catalog;
DO $guard$
BEGIN
  IF session_user <> 'postgres' OR current_user <> 'postgres' OR current_setting('circles.dbpolicy_approval', true) IS DISTINCT FROM 'DBPOLICY_OWNER_APPROVED_V1' THEN
    RAISE EXCEPTION 'Owner approval is required';
  END IF;
END
$guard$;

CREATE TABLE circles_publish."commentWriteReceipts" (
  "actorId" integer NOT NULL,
  "operationId" varchar(96) NOT NULL,
  "payloadHash" varchar(64) NOT NULL,
  "parentId" integer NOT NULL,
  "contentId" integer,
  "createdAt" timestamptz NOT NULL DEFAULT pg_catalog.clock_timestamp(),
  CONSTRAINT comment_write_receipts_pkey PRIMARY KEY ("actorId", "operationId"),
  CONSTRAINT comment_write_receipts_actor_fkey FOREIGN KEY ("actorId") REFERENCES circles_app.users(id) ON DELETE CASCADE,
  CONSTRAINT comment_write_receipts_content_fkey FOREIGN KEY ("contentId") REFERENCES circles_app.comments(id) ON DELETE SET NULL,
  CONSTRAINT comment_write_receipts_operation_check CHECK ("operationId" ~ '^[A-Za-z0-9][A-Za-z0-9_-]{15,95}$'),
  CONSTRAINT comment_write_receipts_hash_check CHECK ("payloadHash" ~ '^[0-9a-f]{64}$'),
  CONSTRAINT comment_write_receipts_parent_check CHECK ("parentId" > 0)
);
CREATE INDEX comment_write_receipts_content_idx ON circles_publish."commentWriteReceipts" ("contentId");

CREATE TABLE circles_publish."messageWriteReceipts" (
  "actorId" integer NOT NULL,
  "operationId" varchar(96) NOT NULL,
  "payloadHash" varchar(64) NOT NULL,
  "parentId" integer NOT NULL,
  "contentId" integer,
  "createdAt" timestamptz NOT NULL DEFAULT pg_catalog.clock_timestamp(),
  CONSTRAINT message_write_receipts_pkey PRIMARY KEY ("actorId", "operationId"),
  CONSTRAINT message_write_receipts_actor_fkey FOREIGN KEY ("actorId") REFERENCES circles_app.users(id) ON DELETE CASCADE,
  CONSTRAINT message_write_receipts_content_fkey FOREIGN KEY ("contentId") REFERENCES circles_app.messages(id) ON DELETE SET NULL,
  CONSTRAINT message_write_receipts_operation_check CHECK ("operationId" ~ '^[A-Za-z0-9][A-Za-z0-9_-]{15,95}$'),
  CONSTRAINT message_write_receipts_hash_check CHECK ("payloadHash" ~ '^[0-9a-f]{64}$'),
  CONSTRAINT message_write_receipts_parent_check CHECK ("parentId" > 0)
);
CREATE INDEX message_write_receipts_content_idx ON circles_publish."messageWriteReceipts" ("contentId");

ALTER TABLE circles_publish."commentWriteReceipts" OWNER TO postgres;
ALTER TABLE circles_publish."messageWriteReceipts" OWNER TO postgres;
REVOKE ALL ON TABLE circles_publish."commentWriteReceipts", circles_publish."messageWriteReceipts" FROM PUBLIC, anon, authenticated, service_role, circles_app_runtime;
GRANT SELECT, INSERT ON TABLE circles_publish."commentWriteReceipts", circles_publish."messageWriteReceipts" TO circles_app_runtime;
-- No runtime UPDATE/DELETE, sequences, routines or public grants. Only FK owner actions clear pointers.
ALTER TABLE circles_publish."commentWriteReceipts" ENABLE ROW LEVEL SECURITY;
ALTER TABLE circles_publish."commentWriteReceipts" FORCE ROW LEVEL SECURITY;
ALTER TABLE circles_publish."messageWriteReceipts" ENABLE ROW LEVEL SECURITY;
ALTER TABLE circles_publish."messageWriteReceipts" FORCE ROW LEVEL SECURITY;
CREATE POLICY comment_write_receipts_runtime_select ON circles_publish."commentWriteReceipts" FOR SELECT TO circles_app_runtime USING (true);
CREATE POLICY comment_write_receipts_runtime_insert ON circles_publish."commentWriteReceipts" FOR INSERT TO circles_app_runtime WITH CHECK (true);
CREATE POLICY message_write_receipts_runtime_select ON circles_publish."messageWriteReceipts" FOR SELECT TO circles_app_runtime USING (true);
CREATE POLICY message_write_receipts_runtime_insert ON circles_publish."messageWriteReceipts" FOR INSERT TO circles_app_runtime WITH CHECK (true);
CREATE INDEX messages_actor_client_operation_idx ON circles_app.messages ("authorId", "clientMessageId") WHERE "clientMessageId" IS NOT NULL;
-- Preserve every existing post receipt/state/grant and message nonce; no unsafe legacy hash backfill.
COMMIT;

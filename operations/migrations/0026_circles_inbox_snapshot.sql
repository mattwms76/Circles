-- SOC-03: immutable full insertion transaction IDs for stateless inbox continuation.
-- Apply only in a separately authorized, reviewed migration window, before patched code.
-- Existing rows become eligible at this migration's commit. No IDs/content/access rules change.
BEGIN;
SET LOCAL lock_timeout = '2s';
SET LOCAL statement_timeout = '30s';
SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('circles.inbox-snapshot.v1', 0));

ALTER TABLE circles_app.conversations
  ADD COLUMN "inboxCreatedXid" bigint NOT NULL DEFAULT (pg_catalog.pg_current_xact_id()::text::bigint);
ALTER TABLE circles_app.messages
  ADD COLUMN "inboxCreatedXid" bigint NOT NULL DEFAULT (pg_catalog.pg_current_xact_id()::text::bigint);

-- The runtime may never supply or mutate the eligibility stamp. A BEFORE trigger
-- assigns the top-level full XID on insert (including savepoints) and retains it on
-- update. Unlike xmin, VACUUM FREEZE and later updatedAt writes cannot change it.
CREATE FUNCTION circles_app.keep_inbox_created_xid()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog
AS $function$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW."inboxCreatedXid" := pg_catalog.pg_current_xact_id()::text::bigint;
  ELSE
    NEW."inboxCreatedXid" := OLD."inboxCreatedXid";
  END IF;
  RETURN NEW;
END;
$function$;
ALTER FUNCTION circles_app.keep_inbox_created_xid() OWNER TO postgres;
REVOKE ALL ON FUNCTION circles_app.keep_inbox_created_xid() FROM PUBLIC, anon, authenticated, service_role, circles_app_runtime;

CREATE TRIGGER conversations_inbox_created_xid_trigger
BEFORE INSERT OR UPDATE ON circles_app.conversations
FOR EACH ROW EXECUTE FUNCTION circles_app.keep_inbox_created_xid();
CREATE TRIGGER messages_inbox_created_xid_trigger
BEFORE INSERT OR UPDATE ON circles_app.messages
FOR EACH ROW EXECUTE FUNCTION circles_app.keep_inbox_created_xid();
COMMIT;

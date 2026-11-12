-- B33 / DB-17 PREPARED ONLY. No row deletion, history rewrite, CASCADE or validation.
-- Parent entities are retained as tombstones by keeping their rows; personal content
-- link streams.circleId and operational lease pointer clear only on future deletion.
-- Rollback: operations/remediation/dbpolicy-owner-runbook.md; remove only these seven
-- new FKs/helper, not the existing same-parent pin contract. Purged rows need backup.
BEGIN;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='30s';
SET LOCAL search_path=pg_catalog;
SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('circles.dbpolicy.v1',0));
DO $relationships$
DECLARE r record; existing text;
BEGIN
  IF session_user<>'postgres' OR current_user<>'postgres'
    OR pg_catalog.current_setting('circles.dbpolicy_approval',true) IS DISTINCT FROM 'DBPOLICY_OWNER_APPROVED_V1' THEN
    RAISE EXCEPTION 'Live history requires explicit postgres owner approval';
  END IF;
  FOR r IN SELECT * FROM (VALUES
    ('streams','live_stream_host_history_fkey','FOREIGN KEY ("hostId") REFERENCES circles_app.users(id) ON DELETE RESTRICT NOT VALID'),
    ('streams','live_stream_circle_tombstone_fkey','FOREIGN KEY ("circleId") REFERENCES circles_app.circles(id) ON DELETE SET NULL NOT VALID'),
    ('activeHostLeases','live_lease_host_fkey','FOREIGN KEY ("hostId") REFERENCES circles_app.users(id) ON DELETE RESTRICT NOT VALID'),
    ('activeHostLeases','live_lease_stream_fkey','FOREIGN KEY ("streamId") REFERENCES circles_app.streams(id) ON DELETE SET NULL NOT VALID'),
    ('liveViewers','live_viewer_stream_fkey','FOREIGN KEY ("streamId") REFERENCES circles_app.streams(id) ON DELETE RESTRICT NOT VALID'),
    ('liveSignals','live_signal_stream_fkey','FOREIGN KEY ("streamId") REFERENCES circles_app.streams(id) ON DELETE RESTRICT NOT VALID'),
    ('liveChat','live_chat_stream_history_fkey','FOREIGN KEY ("streamId") REFERENCES circles_app.streams(id) ON DELETE RESTRICT NOT VALID')
  ) AS relationships(table_name,constraint_name,definition) LOOP
    SELECT pg_catalog.pg_get_constraintdef(oid) INTO existing FROM pg_catalog.pg_constraint
      WHERE conrelid=pg_catalog.to_regclass(pg_catalog.format('circles_app.%I',r.table_name)) AND conname=r.constraint_name;
    IF FOUND THEN
      IF pg_catalog.replace(existing,' NOT VALID','')<>pg_catalog.replace(r.definition,' NOT VALID','') THEN
        RAISE EXCEPTION 'Live relationship definition drift: %',r.constraint_name;
      END IF;
    ELSE
      EXECUTE pg_catalog.format('ALTER TABLE circles_app.%I ADD CONSTRAINT %I %s',r.table_name,r.constraint_name,r.definition);
    END IF;
  END LOOP;
END;
$relationships$;
-- Exact PG17 definition fingerprint includes arguments/defaults, body, return shape,
-- language, SECURITY DEFINER and all SET options. Unknown state is not an upgrade.
DO $routine_drift$
DECLARE p record; expected_oid oid:=pg_catalog.to_regprocedure('circles_retention.purge_live_ephemera(text,boolean,integer)');
BEGIN
  FOR p IN SELECT f.* FROM pg_catalog.pg_proc f JOIN pg_catalog.pg_namespace n ON n.oid=f.pronamespace
    WHERE n.nspname='circles_retention' AND f.proname='purge_live_ephemera'
  LOOP
    IF p.oid IS DISTINCT FROM expected_oid OR p.prokind<>'f' OR p.proowner<>'postgres'::regrole
      OR p.proacl IS DISTINCT FROM ARRAY['postgres=X/postgres']::aclitem[]
      OR pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(pg_catalog.pg_get_functiondef(p.oid),'UTF8')),'hex')<>'8c6de786ae3ea815a5f7e3eb34a6f8e90e24d81e91def8af90e1eba998efd5cc' THEN
      RAISE EXCEPTION 'Live purge routine definition/owner/ACL/overload drift';
    END IF;
  END LOOP;
END;
$routine_drift$;
CREATE OR REPLACE FUNCTION circles_retention.purge_live_ephemera(p_approval text DEFAULT NULL,p_dry_run boolean DEFAULT true,p_batch_size integer DEFAULT 100)
RETURNS TABLE(target text,candidate_count integer,deleted_count integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog
SET lock_timeout='500ms' SET statement_timeout='5s'
AS $purge$
DECLARE n integer; ids integer[]; pairs tid[]; cutoff timestamptz:=pg_catalog.statement_timestamp();
BEGIN
  IF p_approval IS DISTINCT FROM 'PURGE_LIVE_EPHEMERA_APPROVED_V1'
     OR p_dry_run IS NULL OR p_batch_size IS NULL OR p_batch_size<1 OR p_batch_size>100 THEN
    RAISE EXCEPTION 'Separate live-ephemera approval, explicit mode and batch size 1-100 required';
  END IF;
  LOCK TABLE circles_retention.holds IN SHARE MODE;
  SELECT COALESCE(array_agg(x.ctid),ARRAY[]::tid[]) INTO pairs FROM (
    SELECT v.ctid FROM circles_app."liveViewers" v
    JOIN circles_app.streams s ON s.id=v."streamId"
    WHERE s.status='ended' AND s."endedAt"<cutoff-interval '30 days'
      AND COALESCE(v."leftAt",s."endedAt")<cutoff-interval '30 days'
      AND NOT EXISTS (SELECT 1 FROM circles_retention.holds h WHERE h.target IN ('all','live')
        AND h.record_key IN ('*','stream:'||s.id::text)
        AND (h.hold_until IS NULL OR h.hold_until>cutoff))
    ORDER BY v."streamId",v."userId" LIMIT p_batch_size FOR UPDATE OF v SKIP LOCKED
  ) x;
  n:=0;
  IF NOT p_dry_run THEN
    DELETE FROM circles_app."liveViewers" WHERE ctid=ANY(pairs); GET DIAGNOSTICS n=ROW_COUNT;
  END IF;
  RETURN QUERY SELECT 'viewers'::text,cardinality(pairs),n;
  SELECT COALESCE(array_agg(x.id),ARRAY[]::integer[]) INTO ids FROM (
    SELECT v.id FROM circles_app."liveSignals" v JOIN circles_app.streams s ON s.id=v."streamId"
    WHERE s.status='ended' AND s."endedAt"<cutoff-interval '30 days' AND v."createdAt"<cutoff-interval '30 days'
      AND NOT EXISTS (SELECT 1 FROM circles_retention.holds h WHERE h.target IN ('all','live')
        AND h.record_key IN ('*','stream:'||s.id::text) AND (h.hold_until IS NULL OR h.hold_until>cutoff))
    ORDER BY v."createdAt",v.id LIMIT p_batch_size FOR UPDATE OF v SKIP LOCKED
  ) x;
  n:=0;
  IF NOT p_dry_run THEN
    DELETE FROM circles_app."liveSignals" WHERE id=ANY(ids); GET DIAGNOSTICS n=ROW_COUNT;
  END IF;
  RETURN QUERY SELECT 'signals'::text,cardinality(ids),n;
  SELECT COALESCE(array_agg(x."hostId"),ARRAY[]::integer[]) INTO ids FROM (
    SELECT v."hostId" FROM circles_app."activeHostLeases" v
    LEFT JOIN circles_app.streams s ON s.id=v."streamId"
    WHERE v."lastHeartbeatAt"<cutoff-interval '30 days'
      AND (v."streamId" IS NULL OR (s.status='ended' AND s."endedAt"<cutoff-interval '30 days'))
      AND NOT EXISTS (SELECT 1 FROM circles_retention.holds h WHERE h.target IN ('all','live')
        AND h.record_key IN ('*','host:'||v."hostId"::text,'stream:'||v."streamId"::text)
        AND (h.hold_until IS NULL OR h.hold_until>cutoff))
    ORDER BY v."lastHeartbeatAt",v."hostId" LIMIT p_batch_size FOR UPDATE OF v SKIP LOCKED
  ) x;
  n:=0;
  IF NOT p_dry_run THEN
    DELETE FROM circles_app."activeHostLeases" WHERE "hostId"=ANY(ids); GET DIAGNOSTICS n=ROW_COUNT;
  END IF;
  RETURN QUERY SELECT 'leases'::text,cardinality(ids),n;
END;
$purge$;
ALTER FUNCTION circles_retention.purge_live_ephemera(text,boolean,integer) OWNER TO postgres;
REVOKE ALL ON FUNCTION circles_retention.purge_live_ephemera(text,boolean,integer) FROM PUBLIC,anon,authenticated,service_role,circles_app_runtime,circles_admin_runtime,circles_admin_native_executor;
GRANT EXECUTE ON FUNCTION circles_retention.purge_live_ephemera(text,boolean,integer) TO postgres;
COMMIT;

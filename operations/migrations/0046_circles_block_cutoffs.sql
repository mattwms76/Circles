-- APPLIED live on 1 Dec 2026 as migration version 20261201051738. Do not run it again.
-- Phase 1 safety review fix (20 Nov 2026): store the block cutoff separately from message requests.
-- Needs explicit postgres owner approval (see the guard below). Apply after 0045_circles_takedown_source.sql (numbered 0046 because 0044-0045 are the live-host and takedown-source migrations) through the reviewed
-- private PostgreSQL migration process. Safe to re-run: every statement is IF NOT EXISTS / guarded.
--
-- What it does
--   * circles_app."userBlockCutoffs": the most recent time A blocked B, one row per
--     (blocker, blocked). Kept after an unblock so the "already replied" fallback in
--     hasDirectMessageConsent only counts messages written since the last block.
--   * It replaces the marker row that blocking used to write into "directMessageRequests": a
--     block never sent anything, so that row could be accepted as if it were a real request
--     (fabricating consent) and counted against the blocked person's daily request quota.
--   * Backfills one cutoff row per block still in force.
--
-- Rollback:
--   DROP TABLE IF EXISTS circles_app."userBlockCutoffs";
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';
DO $owner_approval$
BEGIN
  IF session_user <> 'postgres' OR current_user <> 'postgres'
    OR pg_catalog.current_setting('circles.dbpolicy_approval', true) IS DISTINCT FROM 'DBPOLICY_OWNER_APPROVED_V1' THEN
    RAISE EXCEPTION 'Block cutoff separation requires explicit postgres owner approval (SET circles.dbpolicy_approval = ''DBPOLICY_OWNER_APPROVED_V1'' in the same session)';
  END IF;
END
$owner_approval$;

SELECT pg_catalog.pg_advisory_xact_lock(
  pg_catalog.hashtextextended('circles_app.block_cutoffs_v1'::text, 0)
);

DO $block_cutoffs_prerequisites$
BEGIN
  IF pg_catalog.to_regclass('circles_app."userBlocks"') IS NULL THEN
    RAISE EXCEPTION '0038_circles_dm_safety must be applied before 0046_circles_block_cutoffs';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'circles_app_runtime') THEN
    RAISE EXCEPTION 'circles_app_runtime role is required before 0046_circles_block_cutoffs';
  END IF;
END;
$block_cutoffs_prerequisites$;

CREATE TABLE IF NOT EXISTS circles_app."userBlockCutoffs" (
  "blockerId" integer NOT NULL,
  "blockedId" integer NOT NULL
    CONSTRAINT "userBlockCutoffs_blockedId_fkey" REFERENCES circles_app.users(id) ON DELETE CASCADE,
  "blockedAt" timestamptz NOT NULL,
  CONSTRAINT user_block_cutoffs_pair_unique UNIQUE ("blockerId", "blockedId"),
  CONSTRAINT user_block_cutoffs_not_self_check CHECK ("blockerId" <> "blockedId")
);
CREATE INDEX IF NOT EXISTS user_block_cutoffs_blocked_idx
  ON circles_app."userBlockCutoffs" ("blockedId");

-- Seed a cutoff for every block still in force. Rows that earlier unblocks left behind are not
-- touched: they are declined requests now that answering them can never grant consent, so they
-- keep their old cutoff meaning without any data surgery.
INSERT INTO circles_app."userBlockCutoffs" ("blockerId", "blockedId", "blockedAt")
  SELECT b."blockerId", b."blockedId", b."createdAt"
  FROM circles_app."userBlocks" b
  ON CONFLICT ("blockerId", "blockedId") DO NOTHING;

ALTER TABLE circles_app."userBlockCutoffs" OWNER TO postgres;
REVOKE ALL ON TABLE circles_app."userBlockCutoffs" FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE circles_app."userBlockCutoffs" TO circles_app_runtime;

ALTER TABLE circles_app."userBlockCutoffs" ENABLE ROW LEVEL SECURITY;
ALTER TABLE circles_app."userBlockCutoffs" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS runtime_user_block_cutoffs_policy ON circles_app."userBlockCutoffs";
CREATE POLICY runtime_user_block_cutoffs_policy
  ON circles_app."userBlockCutoffs"
  FOR ALL TO circles_app_runtime
  USING (true) WITH CHECK (true);

COMMIT;

-- Prepared source only. Apply after 0061 through the approved owner workflow.
-- Existing JWT signing/media keys and provider configuration are unchanged.
BEGIN;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='30s';
SET LOCAL search_path=pg_catalog;
SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('circles.dbpolicy.v1',0));
DO $approval$ BEGIN
  IF session_user <> 'postgres' OR current_user <> 'postgres' OR current_setting('circles.dbpolicy_approval',true) IS DISTINCT FROM 'DBPOLICY_OWNER_APPROVED_V1' THEN
    RAISE EXCEPTION 'Auth lifecycle migration requires explicit postgres owner approval';
  END IF;
END $approval$;
CREATE SEQUENCE circles_auth.security_order_seq AS bigint;
ALTER TABLE circles_app."applicationSessions" ADD COLUMN "authOrder" bigint NOT NULL DEFAULT 0;
CREATE TABLE circles_auth.security_authorities (
  account_fingerprint varchar(64) PRIMARY KEY,
  generation bigint NOT NULL DEFAULT 0 CHECK (generation >= 0),
  intent_id uuid,
  pending_until timestamptz,
  CHECK ((intent_id IS NULL) = (pending_until IS NULL))
);
CREATE TABLE circles_identity.google_subjects (
  issuer varchar(64) NOT NULL CHECK (issuer = 'https://accounts.google.com'),
  subject varchar(255) NOT NULL CHECK (subject ~ '^[A-Za-z0-9_-]+$'),
  user_id integer NOT NULL UNIQUE REFERENCES circles_app.users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT pg_catalog.clock_timestamp(),
  PRIMARY KEY (issuer, subject)
);
CREATE TABLE circles_auth.google_flows (
  state_fingerprint varchar(64) PRIMARY KEY,
  client_kind varchar(8) NOT NULL CHECK (client_kind IN ('web','native')),
  purpose varchar(8) NOT NULL CHECK (purpose IN ('sign_in','link','delete')),
  binding_fingerprint varchar(64),
  device_fingerprint varchar(64),
  actor_id integer REFERENCES circles_app.users(id) ON DELETE CASCADE,
  session_fingerprint varchar(64),
  auth_order bigint NOT NULL,
  expires_at timestamptz NOT NULL,
  CHECK ((purpose = 'sign_in') = (actor_id IS NULL)),
  CHECK ((purpose = 'sign_in') = (session_fingerprint IS NULL)),
  CHECK ((client_kind = 'native') = (device_fingerprint IS NOT NULL))
);
CREATE INDEX google_flows_expiry_idx ON circles_auth.google_flows(expires_at);
CREATE TABLE circles_auth.google_handoffs (
  ticket_fingerprint varchar(64) PRIMARY KEY,
  device_fingerprint varchar(64) NOT NULL,
  purpose varchar(8) NOT NULL CHECK (purpose IN ('sign_in','link','delete')),
  user_id integer NOT NULL REFERENCES circles_app.users(id) ON DELETE CASCADE,
  auth_order bigint NOT NULL,
  expires_at timestamptz NOT NULL
);
CREATE INDEX google_handoffs_expiry_idx ON circles_auth.google_handoffs(expires_at);
CREATE TABLE circles_auth.google_deletion_proofs (
  proof_fingerprint varchar(64) PRIMARY KEY,
  user_id integer NOT NULL REFERENCES circles_app.users(id) ON DELETE CASCADE,
  issuer varchar(64) NOT NULL,
  subject varchar(255) NOT NULL,
  expires_at timestamptz NOT NULL
);
CREATE TABLE circles_auth.provider_erasure_receipts (
  receipt_fingerprint varchar(64) PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT pg_catalog.clock_timestamp(),
  upstream_unavailable boolean NOT NULL DEFAULT false
);
CREATE TABLE circles_auth.provider_erasure_jobs (
  id uuid PRIMARY KEY,
  receipt_fingerprint varchar(64) NOT NULL REFERENCES circles_auth.provider_erasure_receipts(receipt_fingerprint) ON DELETE CASCADE,
  provider varchar(16) NOT NULL CHECK (provider IN ('supabase','google')),
  issuer varchar(128) NOT NULL,
  subject varchar(255) NOT NULL,
  status varchar(16) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','complete','unavailable')),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 12),
  next_attempt_at timestamptz NOT NULL DEFAULT pg_catalog.clock_timestamp(),
  lease_id uuid,
  lease_until timestamptz,
  last_error varchar(24),
  UNIQUE (receipt_fingerprint, provider, issuer, subject),
  CHECK ((lease_id IS NULL) = (lease_until IS NULL))
);
CREATE INDEX provider_erasure_due_idx ON circles_auth.provider_erasure_jobs(status,next_attempt_at);
CREATE TABLE circles_auth.age_verification_requests (
  request_id uuid PRIMARY KEY,
  user_id integer NOT NULL UNIQUE REFERENCES circles_app.users(id) ON DELETE CASCADE,
  method varchar(32) NOT NULL CHECK (method ~ '^[a-z0-9_]+$'),
  band varchar(8) NOT NULL CHECK (band IN ('teen','adult')),
  status varchar(16) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','verified','rejected')),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 12),
  lease_id uuid,
  lease_until timestamptz,
  next_attempt_at timestamptz NOT NULL DEFAULT pg_catalog.clock_timestamp(),
  CHECK ((lease_id IS NULL) = (lease_until IS NULL))
);
-- Only the trusted result column is mutable; DOB and refusal remain immutable.
GRANT UPDATE ("verificationStatus", "verificationMethod") ON circles_app."userAgeRecords" TO circles_app_runtime;
CREATE POLICY age_verification_result_runtime_update ON circles_app."userAgeRecords"
  AS RESTRICTIVE FOR UPDATE TO circles_app_runtime USING (status = 'accepted') WITH CHECK (status = 'accepted');
GRANT USAGE ON SEQUENCE circles_auth.security_order_seq TO circles_app_runtime;
DO $migration$
DECLARE item text;
BEGIN
  FOREACH item IN ARRAY ARRAY[
    'circles_auth.security_authorities', 'circles_identity.google_subjects',
    'circles_auth.google_flows', 'circles_auth.google_handoffs',
    'circles_auth.google_deletion_proofs', 'circles_auth.provider_erasure_receipts',
    'circles_auth.provider_erasure_jobs', 'circles_auth.age_verification_requests'
  ] LOOP
    EXECUTE format('ALTER TABLE %s OWNER TO postgres', item);
    EXECUTE format('REVOKE ALL ON TABLE %s FROM PUBLIC, anon, authenticated, service_role, circles_app_runtime', item);
    EXECUTE format('ALTER TABLE %s ENABLE ROW LEVEL SECURITY', item);
    EXECUTE format('ALTER TABLE %s FORCE ROW LEVEL SECURITY', item);
    EXECUTE format('GRANT SELECT, INSERT ON TABLE %s TO circles_app_runtime', item);
    EXECUTE format('CREATE POLICY auth_runtime_select ON %s FOR SELECT TO circles_app_runtime USING (true)', item);
    EXECUTE format('CREATE POLICY auth_runtime_insert ON %s FOR INSERT TO circles_app_runtime WITH CHECK (true)', item);
    IF item NOT IN ('circles_identity.google_subjects', 'circles_auth.provider_erasure_receipts') THEN
      EXECUTE format('GRANT UPDATE, DELETE ON TABLE %s TO circles_app_runtime', item);
      EXECUTE format('CREATE POLICY auth_runtime_update ON %s FOR UPDATE TO circles_app_runtime USING (true) WITH CHECK (true)', item);
      EXECUTE format('CREATE POLICY auth_runtime_delete ON %s FOR DELETE TO circles_app_runtime USING (true)', item);
    END IF;
  END LOOP;
END $migration$;
REVOKE ALL ON SEQUENCE circles_auth.security_order_seq FROM PUBLIC, anon, authenticated, service_role;
COMMIT;

-- Disposable stand-in for the objects a hosted Supabase project (and the original private
-- admin rollout) provide before the Circles migration chain runs. Used ONLY by
-- scripts/replay-migration-chain.mjs on a throwaway PostgreSQL 17 cluster. Never apply it to a
-- real database: it fabricates provider roles, schemas and a pg_cron catalog.

-- Supabase API roles and the provider superuser stand-in.
CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE ROLE service_role NOLOGIN;
CREATE ROLE supabase_admin NOLOGIN;

-- The original private admin rollout (outside this repository's chain).
CREATE ROLE circles_admin_runtime LOGIN NOINHERIT NOBYPASSRLS;
CREATE ROLE circles_admin_native_executor NOLOGIN NOINHERIT NOBYPASSRLS;
CREATE SCHEMA circles_admin;
REVOKE ALL ON SCHEMA circles_admin FROM PUBLIC;
CREATE TABLE circles_admin.operators (id integer PRIMARY KEY, status varchar(32), role varchar(32));
CREATE TABLE circles_admin.audit (actor_operator_id integer, actor_role varchar(32));
ALTER TABLE circles_admin.audit ENABLE ROW LEVEL SECURITY;
ALTER TABLE circles_admin.audit FORCE ROW LEVEL SECURITY;
CREATE FUNCTION circles_admin.touch_updated_at() RETURNS trigger
  LANGUAGE plpgsql SECURITY INVOKER AS $$BEGIN RETURN NEW; END$$;
CREATE FUNCTION circles_admin.reject_audit_mutation() RETURNS trigger
  LANGUAGE plpgsql SECURITY INVOKER AS $$BEGIN RETURN NEW; END$$;
REVOKE ALL ON FUNCTION circles_admin.touch_updated_at() FROM PUBLIC;
REVOKE ALL ON FUNCTION circles_admin.reject_audit_mutation() FROM PUBLIC;

-- The pre-Circles legacy public tables that 0028 locks down (uuid-keyed, RLS enabled).
CREATE TABLE public.circles (id uuid PRIMARY KEY);
CREATE TABLE public.profiles (id uuid PRIMARY KEY);
CREATE TABLE public.follows (follower_id uuid NOT NULL, following_id uuid NOT NULL);
ALTER TABLE public.circles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.follows ENABLE ROW LEVEL SECURITY;

-- A minimal pg_cron catalog: the job table, schedule/unschedule by name, and the seven
-- provider jobs (1-7) the production project already runs. Nothing here ever executes a job.
CREATE SCHEMA cron;
CREATE TABLE cron.job (
  jobid bigserial PRIMARY KEY,
  schedule text NOT NULL,
  command text NOT NULL,
  nodename text NOT NULL DEFAULT 'localhost',
  nodeport integer NOT NULL DEFAULT 5432,
  database text NOT NULL DEFAULT pg_catalog.current_database(),
  username text NOT NULL DEFAULT CURRENT_USER,
  active boolean NOT NULL DEFAULT true,
  jobname text UNIQUE
);
INSERT INTO cron.job (jobid, schedule, command, jobname)
SELECT n, CASE WHEN n = 7 THEN '15 3 * * *' ELSE '0 4 * * *' END,
       'SELECT 1', 'provider-baseline-job-' || n
FROM pg_catalog.generate_series(1, 7) AS n;
SELECT pg_catalog.setval('cron.job_jobid_seq', 7);
CREATE FUNCTION cron.schedule(job_name text, schedule text, command text) RETURNS bigint
LANGUAGE sql AS $$
  INSERT INTO cron.job (schedule, command, jobname) VALUES (schedule, command, job_name)
  ON CONFLICT (jobname) DO UPDATE SET schedule = EXCLUDED.schedule, command = EXCLUDED.command
  RETURNING jobid
$$;
CREATE FUNCTION cron.unschedule(job_name text) RETURNS boolean
LANGUAGE sql AS $$
  WITH removed AS (DELETE FROM cron.job WHERE jobname = job_name RETURNING 1)
  SELECT EXISTS (SELECT 1 FROM removed)
$$;

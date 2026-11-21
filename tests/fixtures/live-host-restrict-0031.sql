-- Test fixture only. The two host links exactly as 0031_circles_live_history_policy.sql adds them
-- (0031 itself needs pg_cron, which the disposable cluster lacks), so the safety suites run against
-- the production relationship state that 0044 then relaxes.
ALTER TABLE circles_app.streams
  ADD CONSTRAINT live_stream_host_history_fkey
  FOREIGN KEY ("hostId") REFERENCES circles_app.users(id) ON DELETE RESTRICT NOT VALID;
ALTER TABLE circles_app."activeHostLeases"
  ADD CONSTRAINT live_lease_host_fkey
  FOREIGN KEY ("hostId") REFERENCES circles_app.users(id) ON DELETE RESTRICT NOT VALID;

# Scheduled maintenance: physical media deletion and upload reclamation

Deleting an account, post, story or upload removes the database rows and the app route
immediately, but the encrypted object in storage can only be removed by a separately authorized
operator capability. Content deletion therefore _queues_ a job (`circles_app."mediaDeletionJobs"`);
`server/maintenance-scheduler.ts` is the in-server runner that works through that queue.

## What runs

| Job                 | What it does                                                                                                         | Default interval |
| ------------------- | -------------------------------------------------------------------------------------------------------------------- | ---------------- |
| `mediaDeletion`     | `drainConfiguredMediaDeletions`: deletes up to 25 queued objects, retries with backoff, marks `confirmed` / `failed` | 5 minutes        |
| `uploadReclamation` | `reconcileExpiredMediaUploads`: expires uploads abandoned for 24 h and releases their quota after confirmed deletion | 1 hour           |
| `removedContentPurge` | `purgeDueRemovedContent`: deletes removed posts whose 90-day hold has ended (no pending appeal), queues their media and poster, sets `purgedAt` (needs 0060; does nothing before) | 1 day (first run 10 min after start) |

The story purge (`circles_stories.purge_expired_stories`) is **not** run here. Migration 0040
schedules it daily with `pg_cron` (Supabase has it) and the app's database role has no `EXECUTE`
on that SECURITY DEFINER function. If `pg_cron` is missing, schedule
`SELECT circles_stories.purge_expired_stories();` from any scheduler as the owner. Since 0060 it keeps
a taken-down story until its 90-day hold ends (`contentTakedowns."purgeAfter"`), then deletes it.

## Safe defaults

- **On only in production** (`NODE_ENV=production`). Override with `CIRCLES_MAINTENANCE_JOBS=on|off`.
- **Inert until deletion is genuinely possible.** Both jobs need `CIRCLES_STORAGE_OPERATOR_KEY` _and_ a
  provider-delete implementation registered with `registerStorageOperatorDelete(fn)`
  (`server/storage.ts`). Without them nothing touches storage; queued jobs just wait. At startup the
  server logs `maintenance.started_inert_without_storage_operator` or `maintenance.started`.
- One run at a time per process and per cluster (a PostgreSQL advisory lock), so several instances
  do not double-run a job.
- Failures are logged by category only (`maintenance.job_failed`, with the error class name), never
  object keys or content, and retried on the next tick.
- Intervals: `CIRCLES_MEDIA_DELETION_INTERVAL_SECONDS`, `CIRCLES_UPLOAD_RECLAMATION_INTERVAL_SECONDS`
  (minimum 60).

## What the owner still has to do

The provider-delete implementation is deliberately not guessed (see `docs/cba06-media-lifecycle.md`).
Write one that deletes the exact object via the owner-authorized storage API, returns
`{ deleted: true }` only when absence is confirmed, and throws on anything ambiguous; then call
`registerStorageOperatorDelete(yourFunction)` once at startup (for example in `server/_core/index.ts`
before `startMaintenanceScheduler()`), and set `CIRCLES_STORAGE_OPERATOR_KEY` on the server.

`tests/media-deletion-scheduler.test.ts` proves, against a real disposable PostgreSQL, that deleting an
account queues its file, the runner does nothing while no operator is configured, and the file is
deleted and the job confirmed once one is.

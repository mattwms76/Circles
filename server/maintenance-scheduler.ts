/**
 * In-server scheduled maintenance.
 *
 * Deleting an account, post or upload only *queues* a physical-deletion job; nothing used to run
 * that queue, so deleted media stayed in storage. This module is the missing runner. It owns four
 * recurring jobs and starts with the API server:
 *
 *   - mediaDeletion:     drains the physical-deletion queue (server/media-deletion.ts)
 *   - uploadReclamation: expires abandoned uploads and releases their quota (server/media-upload-reclamation.ts)
 *   - scheduledStreamReminders: pushes hosts 15 minutes before a scheduled stream (server/scheduled-streams.ts)
 *   - graduationReminders: tells teens once that Teen Space closes on their birthday (server/teen-graduation.ts)
 *   - removedContentPurge: daily, permanently deletes removed posts at the end of their 90-day hold
 *     and queues their media for deletion (server/removed-content-purge.ts)
 *
 * Safe defaults
 *   - On by default only in production (NODE_ENV=production); off in dev and tests.
 *     CIRCLES_MAINTENANCE_JOBS=on|off overrides either way.
 *   - Inert until deletion is genuinely possible: both jobs require CIRCLES_STORAGE_OPERATOR_KEY
 *     plus a registered provider-delete implementation. Without them nothing touches storage and
 *     queued jobs simply wait. A single startup line says which state the server is in.
 *   - One run at a time per process, and one per cluster: each run takes a transaction-scoped
 *     PostgreSQL advisory lock, so several server instances never run the same job together.
 *   - A failing run is logged by category (never keys or content) and retried on the next tick.
 *
 * The story purge is deliberately NOT here: migration 0040 schedules it inside the database with
 * pg_cron, and the runtime role has no EXECUTE on that SECURITY DEFINER function. Migration 0060
 * makes that function keep taken-down stories for the same 90-day hold.
 */

import { sql } from "drizzle-orm";
import { reconcileProviderErasures } from "./provider-erasure";
import { reconcilePendingAgeVerifications } from "./age-pending";
import { reconcileSecurityChanges } from "./_core/security-order";
import { cleanupGoogleFlows } from "./_core/google-auth";
import { repairAllCircleGovernance } from "./circle-governance";
import { securityControlsArmed } from "./_core/strict-runtime";
import { drainConfiguredMediaDeletions } from "./media-deletion";
import { reconcileExpiredMediaUploads } from "./media-upload-reclamation";
import { requireDb } from "./require-db";
import { sendDueScheduleReminders } from "./scheduled-streams";
import { sendGraduationReminders } from "./teen-graduation";
import {
  purgeDueRemovedContent,
  REMOVED_CONTENT_PURGE_DEFAULT_BATCH,
} from "./removed-content-purge";
import { storageOperatorDeletion } from "./storage";
import { errorKind, logError, logWarning } from "./log";
import type { CirclesDatabase } from "./db";
import { liveMaintenanceJobs } from "./live-maintenance";

export type MaintenanceJobName =
  | "authLifecycle"
  | "liveExpiry"
  | "liveReconciliation"
  | "liveCleanup"
  | "mediaDeletion"
  | "uploadReclamation"
  | "circleGovernance"
  | "scheduledStreamReminders"
  | "graduationReminders"
  | "removedContentPurge";

export type MaintenanceJob = {
  name: MaintenanceJobName;
  intervalMs: number;
  /**
   * Whether the job needs a physical-delete implementation to do any useful work.
   * Reclamation does not: it still expires abandoned reservations and reports the
   * charged-but-undeletable set. Gating it behind the operator key meant an
   * unconfigured deployment accumulated permanent budget charges with no runner
   * ever looking at them.
   */
  requiresDeletion: boolean;
  /**
   * First run this long after start instead of a full interval. Lets a daily job run even when the
   * server restarts more often than once a day.
   */
  initialDelayMs?: number;
  /** Stable advisory-lock key so only one instance runs this job at a time. */
  lockKey: string;
  run: (db: CirclesDatabase) => Promise<Record<string, number | string>>;
};

const MIN_INTERVAL_MS = 60_000;

export function maintenanceJobsEnabled(
  env: Record<string, string | undefined> = process.env,
): boolean {
  const flag = env.CIRCLES_MAINTENANCE_JOBS?.trim().toLowerCase();
  if (flag === "on" || flag === "true" || flag === "1") return true;
  if (flag === "off" || flag === "false" || flag === "0") return false;
  return securityControlsArmed(env);
}

function intervalMs(raw: string | undefined, fallbackSeconds: number): number {
  const seconds = Number(raw);
  const chosen =
    Number.isFinite(seconds) && seconds > 0 ? seconds : fallbackSeconds;
  return Math.max(MIN_INTERVAL_MS, Math.round(chosen * 1000));
}

function batchSize(raw: string | undefined, fallback: number): number {
  const value = Number(raw);
  return Number.isInteger(value) && value > 0
    ? Math.min(value, 1_000)
    : fallback;
}

export function defaultMaintenanceJobs(
  env: Record<string, string | undefined> = process.env,
): MaintenanceJob[] {
  return [
    {
      name: "authLifecycle",
      requiresDeletion: false,
      intervalMs: 60_000,
      initialDelayMs: 15_000,
      lockKey: "circles.maintenance.auth-lifecycle.v1",
      async run() {
        const securityChanges = await reconcileSecurityChanges(16);
        const providerErasures = await reconcileProviderErasures({ limit: 8 });
        const ageVerifications = await reconcilePendingAgeVerifications(8);
        await cleanupGoogleFlows(32);
        return { securityChanges, providerErasures, ageVerifications };
      },
    },
    {
      name: "mediaDeletion",
      requiresDeletion: true,
      intervalMs: intervalMs(env.CIRCLES_MEDIA_DELETION_INTERVAL_SECONDS, 300),
      lockKey: "circles.maintenance.media-deletion.v1",
      async run(db) {
        const result = await drainConfiguredMediaDeletions(
          db as unknown as Parameters<typeof drainConfiguredMediaDeletions>[0],
          25,
        );
        return {
          confirmed: result.confirmed,
          retried: result.retried,
          failed: result.failed,
        };
      },
    },
    {
      name: "uploadReclamation",
      requiresDeletion: false,
      intervalMs: intervalMs(
        env.CIRCLES_UPLOAD_RECLAMATION_INTERVAL_SECONDS,
        3_600,
      ),
      lockKey: "circles.maintenance.upload-reclamation.v1",
      async run(db) {
        const page = await reconcileExpiredMediaUploads(db, { limit: 50 });
        const deleted = page.results.filter(
          (item) => item.action === "deleted",
        ).length;
        return { examined: page.results.length, deleted };
      },
    },
    {
      name: "circleGovernance",
      // Governance repairs ownership records; it never deletes storage.
      requiresDeletion: false,
      intervalMs: intervalMs(
        env.CIRCLES_CIRCLE_GOVERNANCE_INTERVAL_SECONDS,
        300,
      ),
      lockKey: "circles.maintenance.circle-governance.v1",
      async run(db) {
        return db.transaction(async (tx) => repairAllCircleGovernance(tx));
      },
    },
    {
      // Pushes each host 15 minutes before a scheduled stream. Every reminder is claimed in the
      // database before it is sent, so overlapping runs never send one twice.
      name: "scheduledStreamReminders",
      requiresDeletion: false,
      intervalMs: intervalMs(env.CIRCLES_STREAM_REMINDER_INTERVAL_SECONDS, 60),
      lockKey: "circles.maintenance.scheduled-stream-reminders.v1",
      async run() {
        return sendDueScheduleReminders();
      },
    },
    {
      // Tells a teen, once, that Teen Space closes on their 18th birthday.
      name: "graduationReminders",
      requiresDeletion: false,
      intervalMs: intervalMs(
        env.CIRCLES_GRADUATION_REMINDER_INTERVAL_SECONDS,
        3_600,
      ),
      lockKey: "circles.maintenance.graduation-reminders.v1",
      async run() {
        return sendGraduationReminders();
      },
    },
    {
      // Permanently deletes removed posts once their 90-day hold has ended (no pending appeal).
      // It only queues storage deletion, so it does not need the storage operator itself.
      name: "removedContentPurge",
      requiresDeletion: false,
      intervalMs: intervalMs(
        env.CIRCLES_REMOVED_CONTENT_PURGE_INTERVAL_SECONDS,
        86_400,
      ),
      initialDelayMs: 10 * 60_000,
      lockKey: "circles.maintenance.removed-content-purge.v1",
      async run(db) {
        return purgeDueRemovedContent(db, {
          limit: batchSize(
            env.CIRCLES_REMOVED_CONTENT_PURGE_BATCH,
            REMOVED_CONTENT_PURGE_DEFAULT_BATCH,
          ),
        });
      },
    },
    ...liveMaintenanceJobs(),
  ];
}

/** True when both the operator key and a provider-delete implementation are present. */
export function physicalDeletionAvailable(): boolean {
  return storageOperatorDeletion().available;
}

type RunOutcome =
  | { status: "skipped"; reason: "deletion_unavailable" | "lock_held" }
  | { status: "ok"; counts: Record<string, number | string> }
  | { status: "failed"; kind: string };

/** Runs one job once. Exported for tests and for operators who want to trigger a run. */
export async function runMaintenanceJob(
  job: MaintenanceJob,
  options: { deletionAvailable?: () => boolean } = {},
): Promise<RunOutcome> {
  const deletionAvailable =
    options.deletionAvailable ?? physicalDeletionAvailable;
  if (job.requiresDeletion && !deletionAvailable())
    return { status: "skipped", reason: "deletion_unavailable" };
  try {
    const db = await requireDb();
    // The advisory lock lives for this transaction; the job itself uses its own connections.
    return await db.transaction(async (tx) => {
      const locked = await tx.execute(
        sql`SELECT pg_catalog.pg_try_advisory_xact_lock(pg_catalog.hashtextextended(${job.lockKey}, 0)) AS locked`,
      );
      const row = (locked.rows as { locked?: boolean }[])[0];
      if (row?.locked !== true)
        return { status: "skipped", reason: "lock_held" } as const;
      return { status: "ok", counts: await job.run(db) } as const;
    });
  } catch (error) {
    logWarning("maintenance.job_failed", {
      job: job.name,
      kind: errorKind(error),
    });
    return { status: "failed", kind: errorKind(error) };
  }
}

type MaintenanceScheduler = { stop: () => void };

/**
 * Starts the recurring jobs. Timers are unref'd so they never keep the process alive, and a job
 * that is still running when its next tick fires is skipped rather than overlapped.
 */
export function startMaintenanceScheduler(
  options: {
    env?: Record<string, string | undefined>;
    jobs?: MaintenanceJob[];
    deletionAvailable?: () => boolean;
  } = {},
): MaintenanceScheduler | null {
  const env = options.env ?? process.env;
  if (!maintenanceJobsEnabled(env)) return null;
  const jobs = options.jobs ?? defaultMaintenanceJobs(env);
  const deletionAvailable =
    options.deletionAvailable ?? physicalDeletionAvailable;
  const inert = jobs
    .filter((job) => job.requiresDeletion && !deletionAvailable())
    .map((job) => job.name);
  logWarning(
    inert.length === 0
      ? "maintenance.started"
      : "maintenance.started_inert_without_storage_operator",
    {
      jobs: jobs.map((job) => job.name).join(","),
      ...(inert.length > 0 ? { inert: inert.join(",") } : {}),
    },
  );

  const running = new Set<MaintenanceJobName>();
  const timers = jobs.map((job) => {
    const tick = async () => {
      if (running.has(job.name)) return;
      running.add(job.name);
      try {
        const outcome = await runMaintenanceJob(job, { deletionAvailable });
        if (outcome.status === "ok") {
          const worked = Object.values(outcome.counts).some(
            (value) => typeof value === "number" && value > 0,
          );
          if (worked)
            logWarning("maintenance.job_ran", {
              job: job.name,
              ...outcome.counts,
            });
        }
      } catch (error) {
        logError("maintenance.job_crashed", {
          job: job.name,
          kind: errorKind(error),
        });
      } finally {
        running.delete(job.name);
      }
    };
    const timer = setInterval(() => void tick(), job.intervalMs);
    timer.unref?.();
    const first =
      job.initialDelayMs !== undefined && job.initialDelayMs < job.intervalMs
        ? setTimeout(() => void tick(), job.initialDelayMs)
        : null;
    first?.unref?.();
    return { timer, first };
  });
  return {
    stop: () =>
      timers.forEach(({ timer, first }) => {
        clearInterval(timer);
        if (first) clearTimeout(first);
      }),
  };
}

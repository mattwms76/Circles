import { getDb, type CirclesDatabase } from "../db";
import { isLiveFeatureEnabled } from "../platform-settings";
import { describeRateLimitStore } from "../rate-limit";
import { describeLiveMediaTransport } from "../live-transport";
import { getMediaUploadBudgetStatus } from "../media-upload-budget-contract";
import { withOperationDeadline } from "./bounded-network";
import {
  DATABASE_READINESS_SQL,
  getSourceOperationalStatus,
  type DatabaseReadinessEvidence,
} from "./database-contracts";
import { getEmailAuthStatus, isEmailAuthEnabled } from "./email-auth";

const READINESS_DATABASE_DEADLINE_MS = 5_000;

type ReadinessEvidence = DatabaseReadinessEvidence;

type BackendReadinessStatus = {
  ok: boolean;
  database: boolean;
  oauthState: boolean;
  rateLimitStore: boolean;
  liveRelay: boolean;
  mediaUploadBudget: boolean;
  emailAuth?: boolean;
};

type PublicReadinessStatus = {
  ok: boolean;
  liveRelay: boolean;
  liveReady: boolean;
  rateLimitStore: boolean;
  mediaUploadBudget: boolean;
  mediaUploadReady: boolean;
};

/**
 * The historical 27-table floor remains a compatibility check, not current coverage.
 * checkBackendReadiness additionally requires the whole exact actual49 source/runtime
 * contract whenever any current-only marker is present, or the complete approved
 * product successor and owner-only0063 seal on ANY product marker. Neither predecessor
 * health nor an isolated field/helper is product readiness. Native/provider acceptance is separate.
 */
export const MIN_APP_TABLE_COUNT = 27;

export function readinessFromEvidence(evidence: ReadinessEvidence | null) {
  const database =
    evidence?.runtime_role === "circles_app_runtime" &&
    Number(evidence.app_table_count) >= MIN_APP_TABLE_COUNT &&
    evidence.critical_contract_ready === true;
  const oauthState = database && evidence?.oauth_store_ready === true;
  const rateLimitStore = evidence?.rate_limit_store_ready === true;
  return {
    ok: database && oauthState && rateLimitStore,
    database,
    oauthState,
    rateLimitStore,
  };
}

/**
 * Safe public deployment signal. Core readiness intentionally remains independent from the
 * optional live relay, while a live-enabled deployment must require this composite boolean.
 */
export function publicReadinessFromStatus(
  status: Pick<
    BackendReadinessStatus,
    "ok" | "liveRelay" | "rateLimitStore" | "mediaUploadBudget"
  >,
): PublicReadinessStatus {
  return {
    ok: status.ok,
    liveRelay: status.liveRelay,
    liveReady: status.ok && status.liveRelay,
    rateLimitStore: status.rateLimitStore,
    mediaUploadBudget: status.mediaUploadBudget,
    mediaUploadReady: status.ok && status.mediaUploadBudget,
  };
}

/** Catalog/permission aggregates only: no user rows, credentials or host names. */
const READINESS_SQL = DATABASE_READINESS_SQL;

type ReadinessDependencies = {
  getDatabase?: typeof getDb;
  databaseDeadlineMs?: number;
  emailAuthEnabled?: boolean;
  getEmailStatus?: typeof getEmailAuthStatus;
  isLiveFeatureEnabled?: typeof isLiveFeatureEnabled;
  describeRateLimitStore?: typeof describeRateLimitStore;
};

export async function checkBackendReadiness(
  dependencies: ReadinessDependencies = {},
): Promise<BackendReadinessStatus> {
  let evidence: ReadinessEvidence | null = null;
  let database: CirclesDatabase | null = null;
  try {
    const deadline =
      dependencies.databaseDeadlineMs ?? READINESS_DATABASE_DEADLINE_MS;
    database = await withOperationDeadline(
      (dependencies.getDatabase ?? getDb)(),
      deadline,
    );
    if (database) {
      const result = await withOperationDeadline(
        database.$client.query<ReadinessEvidence>(READINESS_SQL),
        deadline,
      );
      evidence = result.rows[0] ?? null;
    }
    const source = await getSourceOperationalStatus(database, deadline);
    if (evidence && source.required && !source.ready) {
      evidence = { ...evidence, critical_contract_ready: false };
    }
  } catch {
    // Readiness is fail-closed; raw driver errors never reach the response.
  }
  const mediaUploadBudget = (
    await getMediaUploadBudgetStatus({
      database,
      deadlineMs:
        dependencies.databaseDeadlineMs ?? READINESS_DATABASE_DEADLINE_MS,
    })
  ).ready;
  let liveRelay = false;
  try {
    const liveReleaseAccepted =
      process.env.NODE_ENV !== "production" ||
      (process.env.CIRCLES_LIVE_RELEASE_ACCEPTED === "true" &&
        process.env.CIRCLES_PLATFORM_SETTINGS_ENABLED === "true");
    const liveAdminEnabled =
      process.env.NODE_ENV !== "production" ||
      (liveReleaseAccepted &&
        database !== null &&
        (await (dependencies.isLiveFeatureEnabled ?? isLiveFeatureEnabled)(
          database,
        )));
    liveRelay =
      liveReleaseAccepted &&
      liveAdminEnabled &&
      // A LiveKit SFU, or P2P with a validated TURN relay. A partial LiveKit
      // configuration is never silently downgraded to P2P.
      describeLiveMediaTransport().configured;
  } catch {
    // Missing acceptance, admin enablement, or a safe media transport disables Live, not unrelated API routes.
  }
  const baseline = readinessFromEvidence(evidence);
  const rateLimitStoreConfiguration = (
    dependencies.describeRateLimitStore ?? describeRateLimitStore
  )();
  const rateLimitStore =
    baseline.rateLimitStore &&
    rateLimitStoreConfiguration.configured !== "memory" &&
    !rateLimitStoreConfiguration.fellBackToMemory;
  const coreBaseline = {
    ...baseline,
    ok: baseline.ok && rateLimitStore,
    rateLimitStore,
  };
  if (!(dependencies.emailAuthEnabled ?? isEmailAuthEnabled())) {
    return { ...coreBaseline, liveRelay, mediaUploadBudget };
  }
  let emailAuth = false;
  try {
    const status = await withOperationDeadline(
      (dependencies.getEmailStatus ?? getEmailAuthStatus)(),
      dependencies.databaseDeadlineMs ?? READINESS_DATABASE_DEADLINE_MS,
    );
    emailAuth = status.enabled && status.ready && status.emailEnabled;
  } catch {
    // Never expose provider/configuration/driver details or mark missing identity storage ready.
  }
  return {
    ...baseline,
    ok: coreBaseline.ok && emailAuth,
    database: coreBaseline.database,
    oauthState: coreBaseline.oauthState,
    rateLimitStore: coreBaseline.rateLimitStore,
    liveRelay,
    mediaUploadBudget,
    emailAuth,
  };
}

import { offlineText } from "./text-outbox-copy";
import { invalidateGoogleAuthWork } from "./google-auth-fence";
import { clearOfflineDraftOutbox } from "./offline-draft-outbox";
import { awaitTextOutboxCleanup } from "./text-outbox";
import { clearOfflineQueryCache } from "./offline-query-cache";
import type { QueryClient } from "@tanstack/react-query";
import { t } from "./i18n";

export type LocalCredentialCleanupOutcome = {
  platform: "native" | "web";
  nativeBearer: "cleared" | "failed" | "not_applicable";
  cachedUserInfo: "cleared" | "failed";
  /** HttpOnly cookies can only be cleared by a successful server response. */
  httpOnlySessionCookie: "not_applicable" | "server_required";
};

export type ClientSessionPurgeOptions = {
  clearLocalCredentials?: () =>
    | Promise<LocalCredentialCleanupOutcome | void>
    | LocalCredentialCleanupOutcome
    | void;
  clearPrivateImageCaches?: () => Promise<void> | void;
  resetProtectedNavigation?: () => void;
};

export type CredentialAdmissionBarrierOptions = {
  /** Confirms the non-secret incomplete-logout marker was durably written. */
  confirmPersisted: () => Promise<boolean> | boolean;
  /** Removes that marker only after every other logout fence has succeeded. */
  clearAfterConfirmedLogout: () => Promise<boolean> | boolean;
};

export type CleanupAttempt<T> = {
  status: "cleared" | "failed" | "not_requested";
  result?: T;
};

export type ClientSessionPurgeOutcome = {
  localCredentials: CleanupAttempt<LocalCredentialCleanupOutcome | void>;
  privateImageCaches: CleanupAttempt<void>;
  protectedNavigation: CleanupAttempt<void>;
  /** Optional only for historical serialized recovery records; all current purges report it. */
  textOutbox?: CleanupAttempt<void>;
};

export type CredentialAdmissionBarrierOutcome = {
  persistence: CleanupAttempt<void>;
  removal: CleanupAttempt<void>;
};

export type ClientLogoutOutcome = {
  remoteRevocation: "confirmed" | "unconfirmed";
  purge: ClientSessionPurgeOutcome;
  credentialAdmission: CredentialAdmissionBarrierOutcome;
};

export type ClientLogoutRecovery = {
  complete: boolean;
  blocksAuthenticatedContinuation: boolean;
  message: string;
  remoteStatus: string;
  localCredentialStatus: string;
  privateImageCacheStatus: string;
  protectedNavigationStatus: string;
  credentialAdmissionStatus: string;
};

async function runCleanup<T>(
  cleanup: (() => Promise<T> | T) | undefined,
): Promise<CleanupAttempt<T>> {
  if (!cleanup) return { status: "not_requested" };
  try {
    return { status: "cleared", result: await cleanup() };
  } catch {
    return { status: "failed" };
  }
}

async function runConfirmedCleanup(
  cleanup: (() => Promise<boolean> | boolean) | undefined,
): Promise<CleanupAttempt<void>> {
  if (!cleanup) return { status: "not_requested" };
  try {
    return (await cleanup()) ? { status: "cleared" } : { status: "failed" };
  } catch {
    return { status: "failed" };
  }
}

function localCredentialCleanupFailed(
  outcome: LocalCredentialCleanupOutcome | void | undefined,
): boolean {
  return (
    !!outcome &&
    (outcome.nativeBearer === "failed" || outcome.cachedUserInfo === "failed")
  );
}

function localCredentialStatus(outcome: ClientLogoutOutcome): string {
  const attempt = outcome.purge.localCredentials;
  if (attempt.status === "failed") {
    return t("auth.localCredentialCleanupCouldNotBe2");
  }
  if (attempt.status === "not_requested" || !attempt.result) {
    return t("auth.localCredentialCleanupWasNotReported");
  }

  const credentials = attempt.result;
  if (credentials.platform === "web") {
    if (credentials.cachedUserInfo === "failed") {
      return t("auth.browserProfileDataCouldNotBe");
    }
    return outcome.remoteRevocation === "confirmed"
      ? t("auth.browserProfileDataWasClearedAnd")
      : t("auth.browserProfileDataWasClearedBut");
  }

  if (credentials.nativeBearer === "failed") {
    return t("auth.thisDeviceCouldNotRemoveIts");
  }
  if (credentials.cachedUserInfo === "failed") {
    return t("auth.thisDeviceRemovedItsSecureCredential");
  }
  return t("auth.thisDeviceRemovedItsSecureCredential2");
}

function privateImageCacheStatus(outcome: ClientLogoutOutcome): string {
  switch (outcome.purge.privateImageCaches.status) {
    case "cleared":
      return t("auth.privateImageCacheCleanupCompleted");
    case "failed":
      return t("auth.privateImageCacheCleanupCouldNot2");
    default:
      return t("auth.privateImageCacheCleanupWasNot");
  }
}

function protectedNavigationStatus(outcome: ClientLogoutOutcome): string {
  switch (outcome.purge.protectedNavigation.status) {
    case "cleared":
      return t("auth.protectedNavigationWasReset");
    case "failed":
      return t("auth.protectedNavigationCouldNotBeReset");
    default:
      return t("auth.protectedNavigationResetWasNotRequested");
  }
}

function credentialAdmissionStatus(outcome: ClientLogoutOutcome): string {
  const barrier = outcome.credentialAdmission;
  if (barrier.persistence.status === "not_requested") {
    return t("auth.credentialAdmissionMarkerWasNotRequested");
  }
  if (barrier.persistence.status === "failed") {
    return t("auth.theIncompleteSignOutRecoveryMarker2");
  }
  if (barrier.removal.status === "cleared") {
    return t("auth.credentialAdmissionReopenedAfterConfirmedSecure");
  }
  if (barrier.removal.status === "failed") {
    return t("auth.secureSignOutCompletedItsOther");
  }
  return t("auth.credentialAdmissionRemainsClosedUntilSecure2");
}

/**
 * Converts non-secret cleanup facts into user-facing status. In particular, a
 * web client never calls an HttpOnly cookie locally cleared: it requires the
 * remote logout response that owns that cookie.
 */
export function describeClientLogoutOutcome(
  outcome: ClientLogoutOutcome,
): ClientLogoutRecovery {
  const credentialResult = outcome.purge.localCredentials.result;
  const remoteFailed = outcome.remoteRevocation === "unconfirmed";
  const localFailed =
    outcome.purge.localCredentials.status === "failed" ||
    localCredentialCleanupFailed(credentialResult);
  const cacheFailed = outcome.purge.privateImageCaches.status === "failed";
  const outboxFailed = outcome.purge.textOutbox?.status === "failed";
  const navigationFailed =
    outcome.purge.protectedNavigation.status === "failed";
  const barrierRequired =
    outcome.credentialAdmission.persistence.status !== "not_requested";
  const barrierFailed =
    barrierRequired &&
    (outcome.credentialAdmission.persistence.status !== "cleared" ||
      outcome.credentialAdmission.removal.status !== "cleared");
  const complete =
    !remoteFailed &&
    !localFailed &&
    !cacheFailed &&
    !outboxFailed &&
    !navigationFailed &&
    !barrierFailed;

  let message = t("auth.secureSignOutCompleted");
  if (!complete && remoteFailed && credentialResult?.platform === "web") {
    message = t("auth.secureSignOutIsIncompleteThis");
  } else if (
    !complete &&
    remoteFailed &&
    credentialResult?.platform === "native" &&
    credentialResult.nativeBearer === "failed"
  ) {
    message = t("auth.secureSignOutIsIncompleteThe");
  } else if (!complete && localFailed) {
    message = t("auth.secureSignOutIsIncompleteBecause");
  } else if (!complete && cacheFailed) {
    message = t("auth.secureSignOutIsIncompleteBecause2");
  } else if (!complete && outboxFailed) {
    message = offlineText("logoutIncomplete");
  } else if (!complete && navigationFailed) {
    message = t("auth.secureSignOutIsIncompleteBecause3");
  } else if (!complete && barrierFailed) {
    message = t("auth.secureSignOutIsIncompleteBecause4");
  } else if (!complete && remoteFailed) {
    message = t("auth.secureSignOutCouldNotBe");
  }

  return {
    complete,
    blocksAuthenticatedContinuation: !complete,
    message,
    remoteStatus:
      outcome.remoteRevocation === "confirmed"
        ? t("auth.remoteSessionRevocationWasConfirmed")
        : t("auth.remoteSessionRevocationCouldNotBe"),
    localCredentialStatus: localCredentialStatus(outcome),
    privateImageCacheStatus: privateImageCacheStatus(outcome),
    protectedNavigationStatus: protectedNavigationStatus(outcome),
    credentialAdmissionStatus: credentialAdmissionStatus(outcome),
  };
}

/** An incomplete logout carries only redacted status facts, never a credential. */
export class ClientSessionLogoutIncompleteError extends Error {
  readonly outcome: ClientLogoutOutcome;

  constructor(outcome: ClientLogoutOutcome, cause?: unknown) {
    super(
      cause instanceof Error
        ? cause.message
        : t("auth.secureSignOutCouldNotBe2"),
    );
    this.name = "ClientSessionLogoutIncompleteError";
    this.outcome = outcome;
  }
}

export function clientLogoutOutcomeFromError(
  error: unknown,
): ClientLogoutOutcome | null {
  return error instanceof ClientSessionLogoutIncompleteError
    ? error.outcome
    : null;
}

/**
 * Removes account-derived client state before another account can render.
 *
 * QueryClient.clear() removes query and mutation caches. Cancellation is
 * requested first so an active request cannot repopulate an attached observer
 * after the cache is removed. Cleanup outcomes are retained so a caller can
 * distinguish a failed credential/cache removal from a completed removal.
 */
export async function purgeClientSession(
  queryClient: QueryClient,
  options: ClientSessionPurgeOptions = {},
): Promise<ClientSessionPurgeOutcome> {
  clearOfflineQueryCache();
  clearOfflineDraftOutbox();
  let cancellation: Promise<void> | undefined;
  try {
    cancellation = queryClient.cancelQueries();
  } catch {
    // Continue fail-closed: clearing retained account data takes precedence.
  }

  try {
    queryClient.clear();
  } catch {
    // Continue attempting independently owned local privacy cleanup.
  }

  await invalidateGoogleAuthWork().catch(() => undefined);
  const localCredentials = runCleanup(options.clearLocalCredentials);
  const privateImageCaches = runCleanup(options.clearPrivateImageCaches);

  try {
    await cancellation;
  } catch {
    // Aborted requests normally reject. They are detached from the cleared cache.
  }

  const [localCredentialOutcome, privateImageCacheOutcome] = await Promise.all([
    localCredentials,
    privateImageCaches,
  ]);
  const textOutbox = await awaitTextOutboxCleanup();
  const protectedNavigation = await runCleanup(
    options.resetProtectedNavigation,
  );

  return {
    localCredentials: localCredentialOutcome,
    privateImageCaches: privateImageCacheOutcome,
    protectedNavigation,
    textOutbox: { status: textOutbox.status },
  };
}

/**
 * Starts local removal before waiting for server revocation. A remote failure,
 * or a reported failed credential/cache cleanup, rejects with a typed outcome
 * so the UI can state exactly what remains incomplete and offer an explicit
 * retry instead of claiming a completed local sign-out.
 */
export async function logoutAndPurgeClientSession(
  remoteLogout: () => Promise<void>,
  queryClient: QueryClient,
  options: ClientSessionPurgeOptions = {},
  credentialAdmissionOptions?: CredentialAdmissionBarrierOptions,
): Promise<ClientLogoutOutcome> {
  const persistence = await runConfirmedCleanup(
    credentialAdmissionOptions?.confirmPersisted,
  );
  // A failed durable barrier must not delete the only remaining native proof.
  // Account query/image/navigation state is still detached promptly and safely.
  const localPurge = purgeClientSession(queryClient, {
    ...options,
    clearLocalCredentials:
      persistence.status === "failed"
        ? undefined
        : options.clearLocalCredentials,
  });
  let remoteRevocation: ClientLogoutOutcome["remoteRevocation"] = "confirmed";
  let remoteError: unknown;
  try {
    await remoteLogout();
  } catch (error) {
    remoteRevocation = "unconfirmed";
    remoteError = error;
  }

  const purge = await localPurge;
  const localCredentialsCleared =
    purge.localCredentials.status === "cleared" &&
    !localCredentialCleanupFailed(purge.localCredentials.result);
  const allPurgeFencesCleared =
    localCredentialsCleared &&
    purge.privateImageCaches.status === "cleared" &&
    purge.protectedNavigation.status === "cleared" &&
    purge.textOutbox?.status === "cleared";
  const removal =
    persistence.status === "cleared" &&
    remoteRevocation === "confirmed" &&
    allPurgeFencesCleared
      ? await runConfirmedCleanup(
          credentialAdmissionOptions?.clearAfterConfirmedLogout,
        )
      : { status: "not_requested" as const };

  const outcome: ClientLogoutOutcome = {
    remoteRevocation,
    purge,
    credentialAdmission: {
      persistence,
      removal,
    },
  };
  const recovery = describeClientLogoutOutcome(outcome);
  if (!recovery.complete) {
    throw new ClientSessionLogoutIncompleteError(outcome, remoteError);
  }
  return outcome;
}

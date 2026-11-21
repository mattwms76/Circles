import { parseProtectedLogoutRecoveryRecord } from "./logout-recovery";

export const INCOMPLETE_LOGOUT_SENTINEL_KEY = "circles.sec27.incomplete-logout";

const INCOMPLETE_LOGOUT_SENTINEL_VALUE = "v1";

export type CredentialAdmissionStorage = {
  getItem: (key: string) => Promise<string | null>;
  setItem: (key: string, value: string) => Promise<void>;
  removeItem: (key: string) => Promise<void>;
};

export type CredentialAdmissionPersistence =
  | "not_configured"
  | "not_needed"
  | "pending"
  | "persisted"
  | "failed"
  | "removing";

export type CredentialAdmissionSnapshot = {
  /** A request is admitted only after storage has been checked and no marker remains. */
  admitted: boolean;
  /** The marker read completed. Before this is true, credential transport fails closed. */
  hydrated: boolean;
  /** Increments synchronously whenever a logout barrier begins. */
  generation: number;
  /** Non-secret marker lifecycle; no credential is represented here. */
  persistence: CredentialAdmissionPersistence;
};

export type CredentialAdmissionLogoutAttempt = {
  generation: number;
  /** Waits for this exact attempt's marker to be persisted (snapshot is non-secret). */
  confirmPersisted: () => Promise<boolean>;
};

export type CredentialAdmissionController = {
  configureStorage: (
    storage: CredentialAdmissionStorage,
    options?: { protectedRecovery: boolean },
  ) => Promise<void>;
  beginIncompleteLogout: () => CredentialAdmissionLogoutAttempt;
  clearAfterConfirmedLogout: (
    attempt: CredentialAdmissionLogoutAttempt,
  ) => Promise<boolean>;
  captureCredentialForIncompleteLogoutRecovery: (
    credential: string | null,
  ) => string | null;
  /**
   * Recovery-only: this never reads storage and is available only while the
   * incomplete-logout barrier remains closed. Undefined means no value was
   * captured or hydrated from protected storage in this process.
   */
  getCapturedCredentialForIncompleteLogoutRecovery: () =>
    | string
    | null
    | undefined;
  persistCredentialForIncompleteLogoutRecovery: (
    credential: string | null,
  ) => Promise<boolean>;
  confirmRemoteLogout: () => Promise<boolean>;
  isRemoteLogoutConfirmed: () => boolean;
  getSnapshot: () => CredentialAdmissionSnapshot;
  isGenerationAdmitted: (generation: number) => boolean;
  subscribe: (listener: () => void) => () => void;
  /** Applies the current barrier at the final request-dispatch point. */
  prepareRequest: (options?: RequestInit) => RequestInit;
};

function copySnapshot(
  admitted: boolean,
  hydrated: boolean,
  generation: number,
  persistence: CredentialAdmissionPersistence,
): CredentialAdmissionSnapshot {
  return { admitted, hydrated, generation, persistence };
}

/**
 * Until marker hydration succeeds, all credentials are denied. Web persistence
 * is non-secret only. Native protected storage may retain a logout-only proof
 * or a confirmed receipt in the marker itself, so there is no crash window
 * between deleting a separate recovery record and removing the barrier.
 */
export function createCredentialAdmissionController(): CredentialAdmissionController {
  let storage: CredentialAdmissionStorage | null = null;
  let protectedRecovery = false;
  let markerReadSucceeded = false;
  let recoveryPersisted = false;
  let remoteConfirmed = false;
  let admitted = false;
  let hydrated = false;
  let generation = 0;
  let persistence: CredentialAdmissionPersistence = "not_configured";
  let hydration: Promise<void> | null = null;
  let latestPersistence: Promise<boolean> | null = null;
  let capturedRecoveryCredential: string | null | undefined;
  let storageTail: Promise<void> = Promise.resolve();
  const listeners = new Set<() => void>();

  const notify = () => {
    for (const listener of listeners) listener();
  };

  const snapshot = () =>
    copySnapshot(admitted, hydrated, generation, persistence);

  const enqueueStorage = <T>(operation: () => Promise<T>): Promise<T> => {
    const operationResult = storageTail.then(operation);
    storageTail = operationResult.then(
      () => undefined,
      () => undefined,
    );
    return operationResult;
  };

  const markerValue = () =>
    protectedRecovery && recoveryPersisted
      ? JSON.stringify({
          version: 2,
          credential: remoteConfirmed
            ? null
            : (capturedRecoveryCredential ?? null),
          remoteConfirmed,
        })
      : INCOMPLETE_LOGOUT_SENTINEL_VALUE;

  const persistBarrier = (attemptGeneration: number): Promise<boolean> => {
    if (!storage || attemptGeneration !== generation || admitted) {
      return Promise.resolve(false);
    }

    persistence = "pending";
    notify();
    const write = enqueueStorage(async () => {
      if (protectedRecovery && !markerReadSucceeded) {
        // A transient read failure must not overwrite the sole restart proof.
        const marker = await storage!.getItem(INCOMPLETE_LOGOUT_SENTINEL_KEY);
        const recovery =
          marker === null ? null : parseProtectedLogoutRecoveryRecord(marker);
        if (
          marker !== null &&
          marker !== INCOMPLETE_LOGOUT_SENTINEL_VALUE &&
          !recovery
        ) {
          throw new Error("Protected logout marker could not be checked.");
        }
        if (recovery) {
          capturedRecoveryCredential = recovery.credential;
          remoteConfirmed = recovery.remoteConfirmed;
          recoveryPersisted = true;
        }
        markerReadSucceeded = true;
      }
      await storage!.setItem(INCOMPLETE_LOGOUT_SENTINEL_KEY, markerValue());
      return true;
    }).then(
      () => {
        if (attemptGeneration !== generation || admitted) return false;
        persistence = "persisted";
        notify();
        return true;
      },
      () => {
        if (attemptGeneration === generation && !admitted) {
          persistence = "failed";
          notify();
        }
        return false;
      },
    );
    latestPersistence = write;
    return write;
  };

  const confirmPersisted = async (
    attemptGeneration: number,
  ): Promise<boolean> => {
    if (attemptGeneration !== generation || admitted || !storage) return false;
    if (persistence === "persisted") return true;
    if (persistence === "pending" && latestPersistence) {
      return latestPersistence;
    }
    return persistBarrier(attemptGeneration);
  };

  return {
    configureStorage(nextStorage, options) {
      if (storage && storage !== nextStorage) {
        // The platform storage is fixed for a process. A replacement could make
        // a checked marker appear to disappear, so remain fail-closed instead.
        admitted = false;
        hydrated = true;
        persistence = "failed";
        notify();
        return Promise.resolve();
      }
      if (hydration) return hydration;

      storage = nextStorage;
      protectedRecovery = options?.protectedRecovery === true;
      hydrated = false;
      admitted = false;
      persistence = "pending";
      notify();
      const hydrationGeneration = generation;
      hydration = enqueueStorage(async () => {
        let marker: string | null;
        try {
          marker = await nextStorage.getItem(INCOMPLETE_LOGOUT_SENTINEL_KEY);
        } catch {
          if (hydrationGeneration === generation) {
            hydrated = true;
            admitted = false;
            persistence = "failed";
            notify();
          }
          return;
        }

        const recovery =
          marker !== null && protectedRecovery
            ? parseProtectedLogoutRecoveryRecord(marker)
            : null;
        markerReadSucceeded =
          !protectedRecovery ||
          marker === null ||
          marker === INCOMPLETE_LOGOUT_SENTINEL_VALUE ||
          recovery !== null;
        // A retry may synchronously close admission before hydration settles.
        // Adopt protected recovery first, so its queued marker write cannot
        // erase an offline restart proof/receipt merely due to that generation.
        if (recovery && !admitted) {
          capturedRecoveryCredential = recovery.credential;
          remoteConfirmed = recovery.remoteConfirmed;
          recoveryPersisted = true;
        }
        if (hydrationGeneration !== generation) {
          hydrated = true;
          notify();
          return;
        }
        hydrated = true;
        if (marker === null) {
          admitted = true;
          persistence = "not_needed";
        } else {
          admitted = false;
          persistence =
            marker === INCOMPLETE_LOGOUT_SENTINEL_VALUE || recovery
              ? "persisted"
              : "failed";
        }
        notify();
      });
      return hydration;
    },

    beginIncompleteLogout() {
      const wasBlocked = !admitted && hydrated;
      generation += 1;
      admitted = false;
      // Preserve a previously captured raw value through explicit retries, but
      // never across a completed barrier.
      if (!wasBlocked) {
        capturedRecoveryCredential = undefined;
        recoveryPersisted = false;
        remoteConfirmed = false;
      }
      if (!storage) {
        hydrated = true;
        persistence = "not_configured";
        notify();
      } else {
        persistence = "pending";
        notify();
        void persistBarrier(generation);
      }
      const attemptGeneration = generation;
      return {
        generation: attemptGeneration,
        confirmPersisted: () => confirmPersisted(attemptGeneration),
      };
    },

    async clearAfterConfirmedLogout(attempt) {
      if (
        attempt.generation !== generation ||
        admitted ||
        !(await confirmPersisted(attempt.generation)) ||
        !storage
      ) {
        return false;
      }

      persistence = "removing";
      notify();
      const attemptGeneration = attempt.generation;
      try {
        await enqueueStorage(() =>
          storage!.removeItem(INCOMPLETE_LOGOUT_SENTINEL_KEY),
        );
      } catch {
        if (attemptGeneration === generation && !admitted) {
          persistence = "failed";
          notify();
        }
        return false;
      }

      // A newer synchronous logout barrier queues its write after this removal.
      // It must remain closed even though this stale removal completed.
      if (attemptGeneration !== generation || admitted) return false;
      capturedRecoveryCredential = undefined;
      recoveryPersisted = false;
      remoteConfirmed = false;
      hydrated = true;
      admitted = true;
      persistence = "not_needed";
      notify();
      return true;
    },

    captureCredentialForIncompleteLogoutRecovery(credential) {
      if (admitted) return null;
      if (capturedRecoveryCredential === undefined) {
        capturedRecoveryCredential = credential;
      }
      return capturedRecoveryCredential;
    },

    getCapturedCredentialForIncompleteLogoutRecovery() {
      return admitted ? undefined : capturedRecoveryCredential;
    },

    async persistCredentialForIncompleteLogoutRecovery(credential) {
      if (admitted || !storage || !protectedRecovery) return false;
      if (recoveryPersisted) return true;
      const attemptGeneration = generation;
      if (!(await confirmPersisted(attemptGeneration))) return false;
      // confirmPersisted can recover a previously unreadable protected marker.
      if (recoveryPersisted) return true;
      capturedRecoveryCredential = credential;
      try {
        await enqueueStorage(async () => {
          if (attemptGeneration !== generation || admitted)
            throw new Error("Stale recovery write");
          await storage!.setItem(
            INCOMPLETE_LOGOUT_SENTINEL_KEY,
            JSON.stringify({
              version: 2,
              credential,
              remoteConfirmed: false,
            }),
          );
        });
        if (attemptGeneration !== generation || admitted) return false;
        recoveryPersisted = true;
        return true;
      } catch {
        return false;
      }
    },

    async confirmRemoteLogout() {
      if (admitted || !storage) return false;
      if (!protectedRecovery) return true; // Web retries its cookie-owned logout.
      const attemptGeneration = generation;
      try {
        await enqueueStorage(async () => {
          if (attemptGeneration !== generation || admitted)
            throw new Error("Stale logout receipt");
          await storage!.setItem(
            INCOMPLETE_LOGOUT_SENTINEL_KEY,
            JSON.stringify({
              version: 2,
              credential: null,
              remoteConfirmed: true,
            }),
          );
        });
        if (attemptGeneration !== generation || admitted) return false;
        remoteConfirmed = true;
        recoveryPersisted = true;
        capturedRecoveryCredential = null;
        return true;
      } catch {
        return false;
      }
    },

    isRemoteLogoutConfirmed() {
      return !admitted && remoteConfirmed;
    },

    getSnapshot: snapshot,

    isGenerationAdmitted(candidateGeneration) {
      return hydrated && admitted && candidateGeneration === generation;
    },

    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    prepareRequest(options = {}) {
      const headers = new Headers(options.headers);
      if (!hydrated || !admitted) {
        // This final dispatch fence covers a logout that begins after async
        // headers resolved but before a queued request reaches fetch.
        headers.delete("Authorization");
        return { ...options, headers, credentials: "omit" };
      }
      return {
        ...options,
        headers,
        credentials: options.credentials ?? "include",
      };
    },
  };
}

/** Shared app controller. Its storage adapter is supplied by lib/_core/auth. */
export const credentialAdmission = createCredentialAdmissionController();

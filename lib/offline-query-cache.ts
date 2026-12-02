import type { QueryClient, QueryKey } from "@tanstack/react-query";

export const OFFLINE_QUERY_CACHE_STORAGE_KEY = "circles.offline-query-cache.v1";
export const OFFLINE_CACHE_MAX_AGE_MS = 24 * 60 * 60 * 1000;
export const OFFLINE_CACHE_MAX_BYTES = 256 * 1024;
export const OFFLINE_CACHE_MAX_ENTRIES = 24;

const ALLOWED_OFFLINE_QUERY_PATHS = new Set([
  "social.feedPage",
  "social.circles",
  "social.circlesPage",
  "social.profile",
  "social.profilesPage",
]);

export type OfflineQueryCacheEntry = {
  queryKey: QueryKey;
  data: unknown;
  dataUpdatedAt: number;
};

export type OfflineQueryCacheSnapshot = {
  version: 1;
  actorId: number;
  savedAt: number;
  entries: OfflineQueryCacheEntry[];
};

let memorySnapshot: string | null = null;
let activeSubscriptionCleanup: (() => void) | null = null;

function isPositiveSafeActorId(actorId: unknown): actorId is number {
  return (
    typeof actorId === "number" && Number.isSafeInteger(actorId) && actorId > 0
  );
}

/**
 * Only non-sensitive browse/profile read queries may be persisted for offline reading.
 * Auth, messages, conversations, live streams, safety, and moderation are never persisted.
 */
export function isAllowedOfflineQueryKey(queryKey: unknown): boolean {
  if (!Array.isArray(queryKey) || queryKey.length === 0) return false;
  const path = queryKey[0];
  if (!Array.isArray(path) || path.length !== 2) return false;
  const joined = `${String(path[0])}.${String(path[1])}`;
  return ALLOWED_OFFLINE_QUERY_PATHS.has(joined);
}

function readSyncStorage(): string | null {
  try {
    if (
      typeof window !== "undefined" &&
      typeof window.localStorage?.getItem === "function"
    ) {
      return window.localStorage.getItem(OFFLINE_QUERY_CACHE_STORAGE_KEY);
    }
  } catch {
    // Fall back to the in-memory mirror.
  }
  return memorySnapshot;
}

function writeSyncStorage(serialized: string): void {
  memorySnapshot = serialized;
  try {
    if (
      typeof window !== "undefined" &&
      typeof window.localStorage?.setItem === "function"
    ) {
      window.localStorage.setItem(OFFLINE_QUERY_CACHE_STORAGE_KEY, serialized);
    }
  } catch {
    // Ignore quota errors; in-memory mirror still holds the snapshot.
  }
}

/**
 * Synchronously wipes any persisted offline query snapshot so account switches and logouts
 * never retain a prior actor's cached feed or profile data.
 */
export function clearOfflineQueryCache(): void {
  const detach = activeSubscriptionCleanup;
  activeSubscriptionCleanup = null;
  detach?.();
  memorySnapshot = null;
  try {
    if (
      typeof window !== "undefined" &&
      typeof window.localStorage?.removeItem === "function"
    ) {
      window.localStorage.removeItem(OFFLINE_QUERY_CACHE_STORAGE_KEY);
    }
  } catch {
    // Ignore web storage errors after clearing the memory mirror.
  }
}

export function serializeOfflineQueryCache(
  queryClient: Pick<QueryClient, "getQueryCache">,
  actorId: number,
  now = Date.now(),
): string | null {
  if (!isPositiveSafeActorId(actorId)) return null;
  const queries = queryClient.getQueryCache().getAll();
  const entries: OfflineQueryCacheEntry[] = [];

  for (const query of queries) {
    if (!isAllowedOfflineQueryKey(query.queryKey)) continue;
    if (query.state.status !== "success" || query.state.data === undefined) {
      continue;
    }
    entries.push({
      queryKey: query.queryKey,
      data: query.state.data,
      dataUpdatedAt: query.state.dataUpdatedAt || now,
    });
    if (entries.length >= OFFLINE_CACHE_MAX_ENTRIES) break;
  }

  const snapshot: OfflineQueryCacheSnapshot = {
    version: 1,
    actorId,
    savedAt: now,
    entries,
  };
  const serialized = JSON.stringify(snapshot);
  if (serialized.length > OFFLINE_CACHE_MAX_BYTES) return null;
  return serialized;
}

export function saveOfflineQueryCache(
  queryClient: Pick<QueryClient, "getQueryCache">,
  actorId: number,
  now = Date.now(),
): boolean {
  const serialized = serializeOfflineQueryCache(queryClient, actorId, now);
  if (!serialized) return false;
  writeSyncStorage(serialized);
  return true;
}

export function hydrateOfflineQueryCache(
  queryClient: Pick<QueryClient, "getQueryState" | "setQueryData">,
  actorId: number,
  now = Date.now(),
): number {
  if (!isPositiveSafeActorId(actorId)) return 0;
  const raw = readSyncStorage();
  if (!raw || raw.length > OFFLINE_CACHE_MAX_BYTES) return 0;

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    clearOfflineQueryCache();
    return 0;
  }
  if (!parsed || typeof parsed !== "object") return 0;
  const snapshot = parsed as Partial<OfflineQueryCacheSnapshot>;
  if (
    snapshot.version !== 1 ||
    snapshot.actorId !== actorId ||
    typeof snapshot.savedAt !== "number" ||
    now - snapshot.savedAt > OFFLINE_CACHE_MAX_AGE_MS ||
    now < snapshot.savedAt - 60_000 ||
    !Array.isArray(snapshot.entries)
  ) {
    clearOfflineQueryCache();
    return 0;
  }

  let hydrated = 0;
  for (const entry of snapshot.entries.slice(0, OFFLINE_CACHE_MAX_ENTRIES)) {
    if (!entry || typeof entry !== "object") continue;
    if (!isAllowedOfflineQueryKey(entry.queryKey)) continue;
    if (entry.data === undefined) continue;
    const existing = queryClient.getQueryState(entry.queryKey);
    if (
      existing?.status === "success" &&
      existing.dataUpdatedAt >= (entry.dataUpdatedAt || 0)
    ) {
      continue;
    }
    queryClient.setQueryData(entry.queryKey, entry.data, {
      updatedAt:
        typeof entry.dataUpdatedAt === "number" ? entry.dataUpdatedAt : now,
    });
    hydrated += 1;
  }
  return hydrated;
}

/**
 * Hydrates the admitted actor's offline cache on mount and persists allowlisted query updates
 * while that actor remains active.
 */
export function attachOfflineQueryCache(
  queryClient: QueryClient,
  actorId: number | null | undefined,
  getCurrentActorId?: () => number | null | undefined,
): () => void {
  if (
    !isPositiveSafeActorId(actorId) ||
    typeof (queryClient as { getQueryCache?: unknown }).getQueryCache !==
      "function"
  ) {
    return () => undefined;
  }
  const previousCleanup = activeSubscriptionCleanup;
  activeSubscriptionCleanup = null;
  previousCleanup?.();

  hydrateOfflineQueryCache(queryClient, actorId);
  const cache = queryClient.getQueryCache();
  if (typeof cache?.subscribe !== "function") {
    return () => undefined;
  }
  let detached = false;
  const unsubscribe = cache.subscribe((event) => {
    if (detached) return;
    if (getCurrentActorId && getCurrentActorId() !== actorId) {
      clearOfflineQueryCache();
      return;
    }
    if (
      event?.type === "updated" &&
      event.query?.state?.status === "success" &&
      isAllowedOfflineQueryKey(event.query.queryKey)
    ) {
      saveOfflineQueryCache(queryClient, actorId);
    }
  });
  const cleanup = () => {
    if (detached) return;
    detached = true;
    if (activeSubscriptionCleanup === cleanup) {
      activeSubscriptionCleanup = null;
    }
    unsubscribe();
  };
  activeSubscriptionCleanup = cleanup;
  return cleanup;
}

import {
  publishRealtimeAudience,
  type LiveRealtimeKind,
  type RealtimeAudience,
  type RealtimeEvent,
} from "./realtime-bus";

/**
 * Post-commit realtime hints for live streams. Every publisher here is fire-and-forget: it runs
 * only after the authoritative mutation resolved, never throws into the caller, and only ever
 * says "something changed in stream N" — clients refetch live.chat / live.list through the
 * ordinary authorized queries. Polling remains the correctness fallback for anything dropped.
 *
 * Fan-out cost is bounded in three places:
 *  1. Audience fan-out (realtime-bus): one NOTIFY per hint, resolved per instance against only
 *     its connected subscribers, instead of one publish per member of a circle or age space.
 *  2. Coalescing (below): a burst of chat lines, reactions or joins collapses into a leading
 *     hint plus at most one trailing hint per window.
 *  3. Viewer counts publish on join, leave and observed lease expiry — never on a heartbeat
 *     that did not change the count.
 */

/** Coalescing windows per hint. A zero window publishes every occurrence. */
export const LIVE_REALTIME_WINDOWS_MS: Readonly<
  Record<LiveRealtimeKind | "list", number>
> = {
  chat: 250,
  chat_removed: 250,
  reaction: 1_000,
  viewers: 1_000,
  state: 0,
  list: 1_000,
};

/** How often one instance re-counts a stream's viewers on heartbeats to notice lease expiry. */
export const LIVE_VIEWER_COUNT_CHECK_MS = 5_000;
/** Bounded bookkeeping: beyond this many tracked keys, hints are shed to the polling fallback. */
export const MAX_LIVE_REALTIME_TRACKED_KEYS = 5_000;

type ThrottleEntry = { pending: (() => void) | null };

/**
 * Leading + trailing keyed throttle. The first call in a window runs at once; later calls in the
 * same window replace one pending trailing call. Timers never keep the process alive.
 */
export function createKeyedThrottle(maxKeys = MAX_LIVE_REALTIME_TRACKED_KEYS) {
  const entries = new Map<string, ThrottleEntry>();
  const timers = new Set<ReturnType<typeof setTimeout>>();

  const run = (key: string, windowMs: number, fn: () => void): void => {
    if (windowMs <= 0) {
      fn();
      return;
    }
    const existing = entries.get(key);
    if (existing) {
      existing.pending = fn;
      return;
    }
    if (entries.size >= maxKeys) return;
    const entry: ThrottleEntry = { pending: null };
    entries.set(key, entry);
    fn();
    const timer = setTimeout(() => {
      timers.delete(timer);
      entries.delete(key);
      const trailing = entry.pending;
      if (trailing) run(key, windowMs, trailing);
    }, windowMs);
    timer.unref?.();
    timers.add(timer);
  };

  const clear = (): void => {
    for (const timer of timers) clearTimeout(timer);
    timers.clear();
    entries.clear();
  };

  return { run, clear, size: () => entries.size };
}

const throttle = createKeyedThrottle();

function safePublish(audience: RealtimeAudience, event: RealtimeEvent): void {
  try {
    publishRealtimeAudience(audience, event);
  } catch {
    // A realtime failure never surfaces to the mutation that already committed.
  }
}

function isStreamId(streamId: number): boolean {
  return Number.isSafeInteger(streamId) && streamId > 0;
}

function publishStreamHint(
  streamId: number,
  kind: LiveRealtimeKind,
  actorId?: number,
): void {
  if (!isStreamId(streamId)) return;
  const actor =
    actorId !== undefined && Number.isSafeInteger(actorId) && actorId > 0
      ? actorId
      : undefined;
  const key = `live:${streamId}:${kind}:${actor ?? ""}`;
  throttle.run(key, LIVE_REALTIME_WINDOWS_MS[kind], () =>
    safePublish(
      actor === undefined
        ? { type: "live_stream", streamId }
        : { type: "live_stream", streamId, actorId: actor },
      { type: "live", streamId, kind },
    ),
  );
}

function publishListHint(streamId: number): void {
  if (!isStreamId(streamId)) return;
  throttle.run(`list:${streamId}`, LIVE_REALTIME_WINDOWS_MS.list, () =>
    safePublish({ type: "live_discovery", streamId }, { type: "live_list" }),
  );
}

/** A chat line was written by `authorId`. People who cannot see the author are not told. */
export function notifyLiveChat(streamId: number, authorId: number): void {
  publishStreamHint(streamId, "chat", authorId);
}

export function notifyLiveReaction(streamId: number, authorId: number): void {
  publishStreamHint(streamId, "reaction", authorId);
}

export function notifyLiveChatRemoved(streamId: number): void {
  publishStreamHint(streamId, "chat_removed");
}

/** The stream became ready (discoverable): its audience and its discovery audience refetch. */
export function notifyLiveStreamStarted(streamId: number): void {
  publishStreamHint(streamId, "state");
  publishListHint(streamId);
}

export function notifyLiveStreamEnded(streamId: number): void {
  viewerCounts.delete(streamId);
  viewerCountCheckedAt.delete(streamId);
  publishStreamHint(streamId, "state");
  publishListHint(streamId);
}

// Last viewer count this instance observed per stream, to publish only real changes.
const viewerCounts = new Map<number, number>();
const viewerCountCheckedAt = new Map<number, number>();

function rememberBounded<K, V>(map: Map<K, V>, key: K, value: V): void {
  map.delete(key);
  if (map.size >= MAX_LIVE_REALTIME_TRACKED_KEYS) {
    const oldest = map.keys().next();
    if (!oldest.done) map.delete(oldest.value);
  }
  map.set(key, value);
}

type ViewerCounter = (streamId: number) => Promise<number>;

async function defaultViewerCounter(streamId: number): Promise<number> {
  const [{ requireDb }, { viewerCount }] = await Promise.all([
    import("./require-db"),
    import("./live-service"),
  ]);
  return viewerCount(await requireDb(), streamId);
}

let countViewers: ViewerCounter = defaultViewerCounter;

/** Test seam for the viewer counter. Pass null to restore the database-backed one. */
export function setLiveViewerCounterForTests(counter: ViewerCounter | null) {
  countViewers = counter ?? defaultViewerCounter;
}

/** Test seam: forget throttle windows and remembered counts between tests. */
export function resetLiveRealtimeForTests(): void {
  throttle.clear();
  viewerCounts.clear();
  viewerCountCheckedAt.clear();
}

/**
 * A viewer joined or left: the count may have changed. Publishes immediately (coalesced) and
 * re-seeds the remembered count so the next heartbeat check compares against fresh data.
 */
export function notifyLiveViewersChanged(streamId: number): void {
  if (!isStreamId(streamId)) return;
  publishStreamHint(streamId, "viewers");
  rememberBounded(viewerCountCheckedAt, streamId, Date.now());
  void countViewers(streamId)
    .then((total) => rememberBounded(viewerCounts, streamId, total))
    .catch(() => viewerCounts.delete(streamId));
}

/**
 * Heartbeats never publish by themselves. At most every LIVE_VIEWER_COUNT_CHECK_MS per stream
 * this instance re-counts active viewer leases; a count that differs from the remembered one
 * means a lease expired (or a join/leave landed on another instance), and only then is a
 * viewers hint published. The first observation only seeds the remembered value.
 */
export function noteLiveHeartbeat(
  streamId: number,
  ready: boolean | undefined,
  now = Date.now(),
): Promise<void> {
  if (!isStreamId(streamId)) return Promise.resolve();
  if (ready === true) notifyLiveStreamStarted(streamId);
  const checkedAt = viewerCountCheckedAt.get(streamId);
  if (checkedAt !== undefined && now - checkedAt < LIVE_VIEWER_COUNT_CHECK_MS) {
    return Promise.resolve();
  }
  rememberBounded(viewerCountCheckedAt, streamId, now);
  return countViewers(streamId)
    .then((total) => {
      const previous = viewerCounts.get(streamId);
      rememberBounded(viewerCounts, streamId, total);
      if (previous !== undefined && previous !== total) {
        publishStreamHint(streamId, "viewers");
      }
    })
    .catch(() => undefined);
}

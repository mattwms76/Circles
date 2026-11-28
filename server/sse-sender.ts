/**
 * Writes to a server-sent-events response without letting a slow or stalled
 * client grow the API process's heap.
 *
 * `res.write()` returns false once Node's socket buffer is full. Ignoring that
 * return value makes every later event accumulate in process memory until the
 * TCP connection is finally torn down, which for a stalled mobile client can be
 * minutes. Instead, delivery pauses on backpressure, events queue behind a
 * bounded cap, and `drain` flushes the queue.
 *
 * Realtime events are a latency optimization only (clients keep their polling
 * fallback and refetch through authorized queries), so when the queue cap is
 * reached the oldest event is dropped rather than the newest: a client that far
 * behind refetches anyway, and the freshest notification is the useful one.
 */

export const SSE_MAX_QUEUED_CHUNKS = 128;

export type SseSender = {
  /** Queue or write a chunk, pausing delivery if the socket buffer is full. */
  send(chunk: string): void;
  /** Resume delivery after a `drain`; no-op while not paused. */
  flush(): void;
  readonly paused: boolean;
  readonly queued: number;
};

type Writable = { write(chunk: string): boolean };

export function createSseSender(res: Writable): SseSender {
  let paused = false;
  const queue: string[] = [];

  const writeChunk = (chunk: string): boolean => res.write(chunk) !== false;

  return {
    send(chunk: string) {
      if (paused) {
        if (queue.length >= SSE_MAX_QUEUED_CHUNKS) queue.shift();
        queue.push(chunk);
        return;
      }
      if (!writeChunk(chunk)) paused = true;
    },
    flush() {
      if (!paused) return;
      paused = false;
      while (queue.length > 0) {
        // Shift before writing: `write` returning false means the chunk was
        // accepted into the socket but the buffer is full, so it must not be
        // delivered a second time on the next drain.
        const next = queue.shift() as string;
        if (!writeChunk(next)) {
          paused = true;
          return;
        }
      }
    },
    get paused() {
      return paused;
    },
    get queued() {
      return queue.length;
    },
  };
}

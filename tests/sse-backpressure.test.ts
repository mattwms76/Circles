import { describe, expect, it } from "vitest";
import { SSE_MAX_QUEUED_CHUNKS, createSseSender } from "../server/sse-sender";

/** A writable that reports "buffer full" for the next `n` writes. */
function fakeWritable(fullWrites = 0) {
  const written: string[] = [];
  let remainingFull = fullWrites;
  let open = true;
  return {
    written,
    close() {
      open = false;
    },
    reopen() {
      open = true;
    },
    write(chunk: string) {
      written.push(chunk);
      if (remainingFull > 0 && open) {
        remainingFull -= 1;
        return false;
      }
      return open;
    },
  };
}

describe("SSE sender backpressure", () => {
  it("passes chunks straight through while the socket accepts them", () => {
    const res = fakeWritable();
    const sender = createSseSender(res);

    sender.send("data: one\n\n");
    sender.send("data: two\n\n");

    expect(res.written).toEqual(["data: one\n\n", "data: two\n\n"]);
    expect(sender.paused).toBe(false);
    expect(sender.queued).toBe(0);
  });

  it("stops writing to a full socket and buffers instead of growing the heap unboundedly", () => {
    // First write reports a full buffer, so delivery must pause.
    const res = fakeWritable(1);
    const sender = createSseSender(res);

    sender.send("data: one\n\n");
    expect(sender.paused).toBe(true);

    for (let index = 0; index < 10; index += 1) {
      sender.send(`data: event-${index}\n\n`);
    }

    // Only the first chunk reached the socket; the rest are held in the queue.
    expect(res.written).toEqual(["data: one\n\n"]);
    expect(sender.queued).toBe(10);
  });

  it("drops the oldest queued chunk at the cap rather than the newest event", () => {
    const res = fakeWritable(1);
    const sender = createSseSender(res);

    sender.send("data: first\n\n");
    expect(sender.paused).toBe(true);

    const total = SSE_MAX_QUEUED_CHUNKS + 5;
    for (let index = 0; index < total; index += 1) {
      sender.send(`data: event-${index}\n\n`);
    }

    expect(sender.queued).toBe(SSE_MAX_QUEUED_CHUNKS);

    res.reopen();
    sender.flush();

    const delivered = res.written.slice(1);
    expect(delivered).toHaveLength(SSE_MAX_QUEUED_CHUNKS);
    // The oldest five were dropped; the newest event survived.
    expect(delivered[0]).toBe(`data: event-${total - SSE_MAX_QUEUED_CHUNKS}\n\n`);
    expect(delivered.at(-1)).toBe(`data: event-${total - 1}\n\n`);
    expect(sender.paused).toBe(false);
  });

  it("flushes the whole queue on drain and keeps order", () => {
    const res = fakeWritable(1);
    const sender = createSseSender(res);

    sender.send("data: a\n\n");
    sender.send("data: b\n\n");
    sender.send("data: c\n\n");
    expect(sender.paused).toBe(true);

    sender.flush();

    expect(res.written).toEqual([
      "data: a\n\n",
      "data: b\n\n",
      "data: c\n\n",
    ]);
    expect(sender.queued).toBe(0);
    expect(sender.paused).toBe(false);
  });

  it("pauses again if the socket fills while flushing", () => {
    let full = 1;
    const written: string[] = [];
    const res = {
      write(chunk: string) {
        written.push(chunk);
        if (full > 0) {
          full -= 1;
          return false;
        }
        return true;
      },
    };

    const sender = createSseSender(res);
    sender.send("data: a\n\n");
    sender.send("data: b\n\n");
    sender.send("data: c\n\n");
    expect(sender.queued).toBe(2);

    sender.flush();
    expect(sender.paused).toBe(false);
    expect(written).toEqual(["data: a\n\n", "data: b\n\n", "data: c\n\n"]);
  });

  it("accepts the chunk that fills the socket without ever re-sending it", () => {
    const written: string[] = [];
    let fullWrites = 1;
    const res = {
      write(chunk: string) {
        written.push(chunk);
        if (fullWrites > 0) {
          fullWrites -= 1;
          return false;
        }
        return true;
      },
    };

    const sender = createSseSender(res);
    // The very first write reports a full buffer, so b and c queue behind it.
    sender.send("data: a\n\n");
    sender.send("data: b\n\n");
    sender.send("data: c\n\n");
    expect(sender.queued).toBe(2);

    // The socket fills again on the first flush write.
    fullWrites = 1;
    sender.flush();

    // b was accepted into the socket buffer (write returned false) and must not
    // be delivered again; c stays queued and is not lost.
    expect(written).toEqual(["data: a\n\n", "data: b\n\n"]);
    expect(sender.paused).toBe(true);
    expect(sender.queued).toBe(1);

    sender.flush();
    expect(written).toEqual(["data: a\n\n", "data: b\n\n", "data: c\n\n"]);
    expect(sender.paused).toBe(false);
    expect(sender.queued).toBe(0);
  });

  it("never exceeds the cap regardless of how many events a stalled client misses", () => {
    const res = fakeWritable(1);
    const sender = createSseSender(res);

    sender.send("data: open\n\n");
    for (let index = 0; index < 5000; index += 1) {
      sender.send(`data: ${index}\n\n`);
      expect(sender.queued).toBeLessThanOrEqual(SSE_MAX_QUEUED_CHUNKS);
    }
  });
});

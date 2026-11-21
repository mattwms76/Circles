import { describe, expect, it, vi } from "vitest";
import { createReadReceiptCoordinator } from "../lib/read-receipt-coordinator";

type Deferred = {
  promise: Promise<void>;
  resolve: () => void;
  reject: (error?: unknown) => void;
};
function deferred(): Deferred {
  let resolve!: () => void;
  let reject!: () => void;
  const promise = new Promise<void>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
}

async function settle() {
  // Drain the microtask queue enough for an await chain to finish.
  for (let i = 0; i < 6; i++) await Promise.resolve();
}

function harness() {
  const markReadCalls: number[] = [];
  const pending: Deferred[] = [];
  const markRead = vi.fn(
    (input: { conversationId: number; throughMessageId: number }) => {
      markReadCalls.push(input.throughMessageId);
      const gate = deferred();
      pending.push(gate);
      return gate.promise;
    },
  );
  const scheduledRetries: (() => void)[] = [];
  const coordinator = createReadReceiptCoordinator({
    scheduleRetry: (run) => {
      scheduledRetries.push(run);
    },
  });
  const onAuthorityLoss = vi.fn();
  const call = {
    conversationId: 20,
    markRead,
    onAuthorityLoss,
  };
  return {
    coordinator,
    markRead,
    markReadCalls,
    pending,
    scheduledRetries,
    onAuthorityLoss,
    call,
  };
}

describe("read receipt coordinator", () => {
  it("acknowledges the newest delivered message", async () => {
    const { coordinator, markReadCalls, pending, call } = harness();
    coordinator.sync("7:20", 100, call);
    pending[0].resolve();
    await settle();
    expect(markReadCalls).toEqual([100]);
    expect(coordinator.snapshot().acknowledgedThrough).toBe(100);
  });

  it("picks up a message delivered while an acknowledgement is in flight", async () => {
    const { coordinator, markReadCalls, pending, call } = harness();
    coordinator.sync("7:20", 100, call);
    // Message 101 is delivered while the mark-read for 100 is still awaiting.
    coordinator.sync("7:20", 101, call);
    // The first request settles. No further render or effect run happens.
    pending[0].resolve();
    await settle();
    expect(markReadCalls).toEqual([100, 101]);
    pending[1].resolve();
    await settle();
    expect(coordinator.snapshot().acknowledgedThrough).toBe(101);
  });

  it("kicks to the advanced target even when the in-flight request fails", async () => {
    const { coordinator, markReadCalls, pending, call } = harness();
    coordinator.sync("7:20", 100, call);
    coordinator.sync("7:20", 101, call);
    pending[0].reject(new Error("network gone"));
    await settle();
    // The failed acknowledgement for 100 must not strand 101: the follow-up
    // marks through the newest delivered message, which covers 100 as well.
    expect(markReadCalls).toEqual([100, 101]);
  });

  it("does not acknowledge again once the target is covered", async () => {
    const { coordinator, markReadCalls, pending, call } = harness();
    coordinator.sync("7:20", 100, call);
    pending[0].resolve();
    await settle();
    coordinator.sync("7:20", 100, call);
    expect(markReadCalls).toEqual([100]);
  });

  it("schedules a bounded retry when an acknowledgement fails", async () => {
    const { coordinator, markReadCalls, pending, scheduledRetries, call } =
      harness();
    coordinator.sync("7:20", 100, call);
    pending[0].reject(new Error("network gone"));
    await settle();
    expect(markReadCalls).toEqual([100]);
    expect(scheduledRetries).toHaveLength(1);
    scheduledRetries[0]();
    await settle();
    expect(markReadCalls).toEqual([100, 100]);
  });

  it("stops follow-up work after dispose", async () => {
    const { coordinator, markReadCalls, pending, call } = harness();
    coordinator.sync("7:20", 100, call);
    coordinator.dispose();
    pending[0].resolve();
    await settle();
    expect(markReadCalls).toEqual([100]);
  });
});

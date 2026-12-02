import { afterEach, describe, expect, it, vi } from "vitest";
import { connectRealtime } from "../lib/realtime-client";

const mocks = vi.hoisted(() => ({
  getSessionToken: vi.fn<() => Promise<string | null>>(),
}));

vi.mock("@/lib/_core/auth", () => ({
  getSessionToken: mocks.getSessionToken,
}));
vi.mock("../constants/oauth", () => ({
  getApiRequestUrl: (path: string) => `https://api.example.test${path}`,
}));

// Captured before any test installs fake timers, so it is always the real one.
const realSetImmediate = globalThis.setImmediate;

/**
 * Lets every pending promise settle. A real macrotask only runs once the microtask queue is
 * empty, so this does not depend on how many await steps the stream reader takes (a fixed count
 * of Promise.resolve() turns broke when Vitest 5 changed that number).
 */
async function flushMicrotasks() {
  for (let i = 0; i < 3; i += 1) {
    await new Promise<void>((resolve) => realSetImmediate(() => resolve()));
  }
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  mocks.getSessionToken.mockReset();
});

describe("realtime client recovery", () => {
  it("recovers after an ended stream with a fresh token and no duplicate connection", async () => {
    vi.useFakeTimers();
    vi.spyOn(Math, "random").mockReturnValue(0);
    mocks.getSessionToken
      .mockResolvedValueOnce("expired-session")
      .mockResolvedValue("fresh-session");

    const fetchMock = vi.fn(
      async (_input: RequestInfo | URL, init?: RequestInit) => {
        if (fetchMock.mock.calls.length === 1) {
          return new Response(
            new ReadableStream<Uint8Array>({
              start(controller) {
                controller.close();
              },
            }),
            { headers: { "Content-Type": "text/event-stream; charset=utf-8" } },
          );
        }
        return new Response(
          new ReadableStream<Uint8Array>({
            start(controller) {
              controller.enqueue(new TextEncoder().encode(": connected\n\n"));
              init?.signal?.addEventListener(
                "abort",
                () => controller.error(new Error("aborted")),
                { once: true },
              );
            },
          }),
          { headers: { "Content-Type": "text/event-stream; charset=utf-8" } },
        );
      },
    );
    vi.stubGlobal("fetch", fetchMock);

    const states: boolean[] = [];
    const connection = connectRealtime(
      () => undefined,
      (state) => states.push(state),
    );
    await flushMicrotasks();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(states).toContain(false);

    await vi.advanceTimersByTimeAsync(499);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    await flushMicrotasks();
    expect(states).toContain(true);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(mocks.getSessionToken).toHaveBeenCalledTimes(2);
    expect(
      fetchMock.mock.calls.map(([, init]) =>
        new Headers(init?.headers).get("Authorization"),
      ),
    ).toEqual(["Bearer expired-session", "Bearer fresh-session"]);

    // A live stream must not cause another attempt simply because time passes.
    await vi.advanceTimersByTimeAsync(120_000);
    expect(fetchMock).toHaveBeenCalledTimes(2);

    connection.close();
    expect(fetchMock.mock.calls[1]?.[1]?.signal?.aborted).toBe(true);
    await vi.advanceTimersByTimeAsync(120_000);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("does not mark an HTML response as a connected realtime stream", async () => {
    vi.useFakeTimers();
    vi.spyOn(Math, "random").mockReturnValue(0);
    mocks.getSessionToken.mockResolvedValue("session");
    const fetchMock = vi.fn(
      async () =>
        new Response("<!DOCTYPE html>", {
          headers: { "Content-Type": "text/html; charset=utf-8" },
        }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const states: boolean[] = [];
    const connection = connectRealtime(
      () => undefined,
      (state) => states.push(state),
    );

    await flushMicrotasks();
    expect(states).toEqual([false]);
    await vi.advanceTimersByTimeAsync(500);
    await flushMicrotasks();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(states).not.toContain(true);
    connection.close();
  });

  it("uses jittered exponential retries and caps the delay", async () => {
    vi.useFakeTimers();
    vi.spyOn(Math, "random").mockReturnValue(1);
    mocks.getSessionToken.mockResolvedValue("session");
    const fetchMock = vi.fn(async () => {
      throw new Error("network down");
    });
    vi.stubGlobal("fetch", fetchMock);

    const connection = connectRealtime(() => undefined);
    await flushMicrotasks();
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // The upper jitter edge makes the uncapped sequence 1500, 3000, 6000,
    // 12000 and 24000 ms; later retries stay at the 30000 ms cap.
    let attempts = 1;
    for (const delay of [1_500, 3_000, 6_000, 12_000, 24_000, 30_000]) {
      await vi.advanceTimersByTimeAsync(delay - 1);
      expect(fetchMock).toHaveBeenCalledTimes(attempts);
      await vi.advanceTimersByTimeAsync(1);
      await flushMicrotasks();
      attempts += 1;
      expect(fetchMock).toHaveBeenCalledTimes(attempts);
    }

    await vi.advanceTimersByTimeAsync(29_999);
    expect(fetchMock).toHaveBeenCalledTimes(attempts);
    await vi.advanceTimersByTimeAsync(1);
    await flushMicrotasks();
    expect(fetchMock).toHaveBeenCalledTimes(attempts + 1);
    connection.close();
  });

  it("cancels a pending retry when the connection is closed", async () => {
    vi.useFakeTimers();
    vi.spyOn(Math, "random").mockReturnValue(0);
    mocks.getSessionToken.mockResolvedValue("session");
    const fetchMock = vi.fn(async () => {
      throw new Error("network down");
    });
    vi.stubGlobal("fetch", fetchMock);

    const states: boolean[] = [];
    const connection = connectRealtime(
      () => undefined,
      (state) => states.push(state),
    );
    await flushMicrotasks();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(states).toEqual([false]);

    connection.close();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(mocks.getSessionToken).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });
});

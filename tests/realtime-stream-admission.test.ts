import { describe, expect, it } from "vitest";
import {
  MAX_REALTIME_STREAMS_PER_USER,
  MAX_REALTIME_STREAMS_TOTAL,
  REALTIME_EVENTS_PATH,
  RealtimeStreamAdmission,
  realtimeStreamAdmission,
} from "../server/_core/realtime";
import { createTransportAdmissionMiddleware } from "../server/_core/index";

describe("realtime stream admission", () => {
  it("caps how many streams one account may hold open", () => {
    const admission = new RealtimeStreamAdmission();
    const held = [];
    for (let i = 0; i < MAX_REALTIME_STREAMS_PER_USER; i++) {
      const result = admission.tryAcquire(7);
      expect(result.kind).toBe("allowed");
      if (result.kind === "allowed") held.push(result.release);
    }
    const rejected = admission.tryAcquire(7);
    expect(rejected.kind).toBe("rejected");
    if (rejected.kind === "rejected") {
      expect(rejected.retryAfterSeconds).toBeGreaterThanOrEqual(1);
    }
    // One account at its cap never blocks another account.
    expect(admission.tryAcquire(8).kind).toBe("allowed");
    // A closed stream frees exactly one slot.
    held[0]();
    expect(admission.tryAcquire(7).kind).toBe("allowed");
  });

  it("releases a slot exactly once even when cleanup runs twice", () => {
    const admission = new RealtimeStreamAdmission();
    const first = admission.tryAcquire(1);
    const second = admission.tryAcquire(1);
    expect(first.kind).toBe("allowed");
    expect(second.kind).toBe("allowed");
    if (first.kind === "allowed") {
      first.release();
      first.release();
    }
    // The double release freed only the first stream's slot: two more streams
    // reach the cap exactly, and the next one is refused.
    expect(admission.tryAcquire(1).kind).toBe("allowed");
    expect(admission.tryAcquire(1).kind).toBe("allowed");
    expect(admission.tryAcquire(1).kind).toBe("rejected");
  });

  it("enforces the process-wide stream cap", () => {
    const admission = new RealtimeStreamAdmission();
    for (let user = 0; user < MAX_REALTIME_STREAMS_TOTAL; user++) {
      expect(admission.tryAcquire(user).kind).toBe("allowed");
    }
    const rejected = admission.tryAcquire(999_999);
    expect(rejected.kind).toBe("rejected");
  });

  it("routes streams through the isolated realtime admission budget", () => {
    const admission = {
      acquired: 0,
      kinds: [] as string[],
      tryAcquire: (_identity: string, kind: string) => {
        admission.acquired += 1;
        admission.kinds.push(kind);
        return {
          kind: "allowed" as const,
          release: () => undefined,
        };
      },
    };
    const middleware = createTransportAdmissionMiddleware(admission as never);
    let passed = 0;
    const response = {
      once: () => undefined,
      setHeader: () => undefined,
      status: () => ({ json: () => undefined }),
    };
    for (let i = 0; i < 150; i++) {
      middleware(
        {
          baseUrl: "",
          originalUrl: REALTIME_EVENTS_PATH,
          path: REALTIME_EVENTS_PATH,
          url: REALTIME_EVENTS_PATH,
          headers: { cookie: "session=abc" },
          ip: "203.0.113.9",
          socket: { remoteAddress: "203.0.113.9" },
          once: () => undefined,
        } as never,
        response as never,
        () => {
          passed += 1;
        },
      );
    }
    expect(passed).toBe(150);
    expect(admission.acquired).toBe(150);
    expect(admission.kinds).toEqual(
      Array.from({ length: 150 }, () => "realtime"),
    );
  });
});

describe("stream endpoint is the exported path the middleware exempts", () => {
  it("keeps the route on the exported constant", () => {
    expect(REALTIME_EVENTS_PATH).toBe("/api/realtime/events");
    expect(realtimeStreamAdmission).toBeInstanceOf(RealtimeStreamAdmission);
  });
});

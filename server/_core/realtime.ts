import type { Express, Request, Response } from "express";
import { publishRealtime, subscribeRealtime } from "../realtime-bus";
import { sdk } from "./sdk";
import { isAuthInfrastructureError } from "./auth-errors";
import { createSseSender } from "../sse-sender";

const HEARTBEAT_MS = 25_000;

/**
 * Path of the streaming endpoint. It is excluded from the ordinary request
 * admission gate (see _core/index.ts): a healthy long-lived stream would
 * otherwise hold one of the process-wide concurrent-request slots for its whole
 * lifetime, so ~100 signed-in apps with the app open exhaust the global cap and
 * every ordinary API call starts returning 429.
 */
export const REALTIME_EVENTS_PATH = "/api/realtime/events";

/** Live streams one process will serve before refusing new ones. */
export const MAX_REALTIME_STREAMS_TOTAL = 2_000;
/** Live streams one account may hold open at once (app, web tab, retries). */
export const MAX_REALTIME_STREAMS_PER_USER = 3;
/** A stream slot frees only on disconnect, so retries are paced rather than tight. */
const REALTIME_RETRY_AFTER_SECONDS = 30;

export type RealtimeStreamAdmissionResult =
  | { kind: "allowed"; release: () => void }
  | { kind: "rejected"; retryAfterSeconds: number };

/**
 * Process-local cap on open streams. Streams are long-lived and do not hold the
 * request-admission slots, so they need their own bound: without one, a single
 * account can open unlimited sockets and a busy deployment can hold unlimited
 * connections. Like the request gate this bounds one process only; the proxy or
 * edge remains the deployment-wide limit.
 */
export class RealtimeStreamAdmission {
  private total = 0;
  private readonly perUser = new Map<number, number>();

  tryAcquire(userId: number): RealtimeStreamAdmissionResult {
    const held = this.perUser.get(userId) ?? 0;
    if (
      this.total >= MAX_REALTIME_STREAMS_TOTAL ||
      held >= MAX_REALTIME_STREAMS_PER_USER
    ) {
      return {
        kind: "rejected",
        retryAfterSeconds: REALTIME_RETRY_AFTER_SECONDS,
      };
    }
    this.total += 1;
    this.perUser.set(userId, held + 1);
    let released = false;
    return {
      kind: "allowed",
      release: () => {
        if (released) return;
        released = true;
        this.total = Math.max(0, this.total - 1);
        const remaining = (this.perUser.get(userId) ?? 1) - 1;
        if (remaining <= 0) this.perUser.delete(userId);
        else this.perUser.set(userId, remaining);
      },
    };
  }
}

export const realtimeStreamAdmission = new RealtimeStreamAdmission();

/**
 * Server-sent events stream for signed-in clients. Authentication reuses the same
 * request authentication as every other API route; the stream carries only
 * change notifications ({type:"activity"} / {type:"message", conversationId}) —
 * never content — and clients refetch through the ordinary authorized queries.
 * Polling remains the fallback for clients that cannot stream.
 */
export function registerRealtimeRoutes(app: Express): void {
  app.get(REALTIME_EVENTS_PATH, async (req: Request, res: Response) => {
    let userId: number;
    try {
      userId = (await sdk.authenticateRequest(req)).id;
    } catch (error) {
      if (isAuthInfrastructureError(error)) {
        res.status(503).json({ error: "Temporarily unavailable" });
        return;
      }
      res.status(401).json({ error: "Unauthorized" });
      return;
    }

    const admission = realtimeStreamAdmission.tryAcquire(userId);
    if (admission.kind === "rejected") {
      res.setHeader("Retry-After", String(admission.retryAfterSeconds));
      res.status(429).json({ error: "Too many open streams" });
      return;
    }

    res.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    });
    const sender = createSseSender(res);
    sender.send(": connected\n\n");

    const unsubscribe = subscribeRealtime(userId, (event) => {
      sender.send(`data: ${JSON.stringify(event)}\n\n`);
    });
    const heartbeat = setInterval(() => {
      // A paused sender already has a full socket buffer, so a queued heartbeat
      // only evicts a real event. Resume on drain carries it from there.
      if (!sender.paused) sender.send(": heartbeat\n\n");
    }, HEARTBEAT_MS);

    // A paused sender holds events behind a bounded queue until the socket
    // accepts more, so one stalled client cannot grow the process heap.
    res.on("drain", () => sender.flush());

    req.on("close", () => {
      clearInterval(heartbeat);
      unsubscribe();
      admission.release();
    });
  });
}

export { publishRealtime };

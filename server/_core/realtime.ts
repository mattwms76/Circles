import type { Express, Request, Response } from "express";
import { subscribeRealtime } from "../realtime-bus";
import { sdk } from "./sdk";
import { isAuthInfrastructureError } from "./auth-errors";
import { createSseSender } from "../sse-sender";
import { readViewerAccess } from "../age-space";
import { requireDb } from "../require-db";

const HEARTBEAT_MS = 25_000;

/**
 * Path of the streaming endpoint. It uses an independent bounded transport
 * admission budget (see _core/index.ts), never an ordinary concurrent-request
 * slot: long-lived streams must not starve ordinary API or authentication calls.
 */
export const REALTIME_EVENTS_PATH = "/api/realtime/events";

/** Live streams one process will serve before refusing new ones. */
export const MAX_REALTIME_STREAMS_TOTAL = 2_000;
/** Live streams one account may hold open at once (app, web tab, retries). */
export const MAX_REALTIME_STREAMS_PER_USER = 3;
/** A stream slot frees only on disconnect, so retries are paced rather than tight. */
const REALTIME_RETRY_AFTER_SECONDS = 30;

type RealtimeStreamAdmissionResult =
  | { kind: "allowed"; release: () => void }
  | { kind: "rejected"; retryAfterSeconds: number };

/**
 * Process-local cap on authenticated streams, in addition to the independent
 * pre-authentication transport budget. This prevents one account spreading its
 * streams across client identities to evade a per-client limit. The proxy or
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

const activeRealtimeClosers = new Set<() => void>();

/** Ends every active SSE stream immediately so graceful HTTP shutdown drains without waiting for timeout. */
export function closeAllRealtimeStreams(): void {
  for (const closeStream of [...activeRealtimeClosers]) {
    closeStream();
  }
}

/**
 * Whether a signed-in viewer may keep receiving stream metadata.
 *
 * JWT validity alone is not enough for a long-lived connection: suspension and
 * an incomplete age step are enforced per request by `spaceProcedure`, and this
 * stream must not outlive them. The default reads the same viewer-access row
 * every social read uses, so a suspended account or one that has not accepted
 * the age step has its stream closed on the next heartbeat instead of quietly
 * continuing to receive routing metadata for minutes or hours.
 *
 * Injectable so the stream can be exercised without a database; production
 * always uses the default.
 */
export type RealtimeViewerAccessCheck = (userId: number) => Promise<boolean>;

async function viewerMayContinue(userId: number): Promise<boolean> {
  const db = await requireDb();
  const state = await readViewerAccess(db, userId);
  return (
    state.suspended !== true && state.status === "accepted" && !!state.band
  );
}

export type RealtimeRouteOptions = {
  viewerMayContinue?: RealtimeViewerAccessCheck;
};

/**
 * Server-sent events stream for signed-in clients. Authentication reuses the same
 * request authentication as every other API route; the stream carries only
 * routing metadata ({type:"activity"} / {type:"message", conversationId, messageId} /
 * {type:"live", streamId, kind} / {type:"live_list"}) —
 * never content — and clients refetch through the ordinary authorized queries.
 * Polling remains the fallback for clients that cannot stream.
 */
export function registerRealtimeRoutes(
  app: Express,
  options: RealtimeRouteOptions = {},
): void {
  const stillPermitted = options.viewerMayContinue ?? viewerMayContinue;
  app.get(REALTIME_EVENTS_PATH, async (req: Request, res: Response) => {
    let userId: number;
    let openId: string;
    try {
      const user = await sdk.authenticateRequest(req);
      // Admission uses the same access rule as every heartbeat: a suspended or
      // un-aged account is refused up front instead of after the first interval.
      if (!(await stillPermitted(user.id))) {
        res.status(403).json({ error: "Forbidden" });
        return;
      }
      userId = user.id;
      openId = user.openId;
    } catch (error) {
      if (res.destroyed || res.writableEnded) return;
      if (isAuthInfrastructureError(error)) {
        res.status(503).json({ error: "Temporarily unavailable" });
        return;
      }
      res.status(401).json({ error: "Unauthorized" });
      return;
    }

    // Authentication may finish after the client has already disconnected.
    if (req.aborted || res.destroyed || res.writableEnded) return;
    const admission = realtimeStreamAdmission.tryAcquire(userId);
    if (admission.kind === "rejected") {
      res.setHeader("Retry-After", String(admission.retryAfterSeconds));
      res.status(429).json({ error: "Too many open streams" });
      return;
    }

    let closed = false;
    let checkingSession = false;
    let heartbeat: ReturnType<typeof setInterval> | undefined;
    let unsubscribe: (() => void) | undefined;
    const sender = createSseSender(res);

    const onRequestClose = () => {
      // IncomingMessage.close also fires after a normal request has been consumed.
      if (!req.complete) close();
    };

    const close = () => {
      if (closed) return;
      closed = true;
      activeRealtimeClosers.delete(close);
      if (heartbeat !== undefined) clearInterval(heartbeat);
      req.off("close", onRequestClose);
      req.off("aborted", close);
      req.off("error", close);
      res.off("close", close);
      res.off("finish", close);
      res.off("error", close);
      res.off("drain", onDrain);
      try {
        unsubscribe?.();
      } finally {
        admission.release();
        if (!res.destroyed && !res.writableEnded) res.end();
      }
    };
    activeRealtimeClosers.add(close);

    const write = (frame: string) => {
      if (closed) return;
      if (res.destroyed || res.writableEnded) {
        close();
        return;
      }
      try {
        sender.send(frame);
      } catch {
        close();
      }
    };
    const onDrain = () => {
      if (closed) return;
      if (res.destroyed || res.writableEnded) {
        close();
        return;
      }
      try {
        sender.flush();
      } catch {
        close();
      }
    };

    req.once("close", onRequestClose);
    req.once("aborted", close);
    req.once("error", close);
    res.once("close", close);
    res.once("finish", close);
    res.once("error", close);
    // A stalled client holds only the sender's bounded queue until drain.
    res.on("drain", onDrain);

    try {
      res.writeHead(200, {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
        "X-Accel-Buffering": "no",
      });
      write(": connected\n\n");
      if (closed) return;

      unsubscribe = subscribeRealtime(userId, (event) => {
        write(`data: ${JSON.stringify(event)}\n\n`);
      });
      heartbeat = setInterval(async () => {
        // Never overlap slow session-store/provider calls on a long-lived stream.
        if (closed || checkingSession) return;
        checkingSession = true;
        try {
          // Reuse this exact request's credential, not another live session for
          // the same account. This rechecks JWT expiry and durable revocation,
          // even while socket backpressure has paused event delivery.
          const user = await sdk.authenticateRequest(req);
          if (closed) return;
          if (user.id !== userId || user.openId !== openId) {
            close();
            return;
          }
          // A durable session stays valid across a suspension, and the age step
          // can lapse, so re-check the same viewer access spaceProcedure
          // enforces. Anything short of "still permitted" ends the stream.
          if (!(await stillPermitted(userId))) {
            close();
            return;
          }
          // Do not let a heartbeat evict a real event from a paused sender's queue.
          if (!sender.paused) write(": heartbeat\n\n");
        } catch {
          // Headers are already sent; even an auth-store outage must fail closed.
          close();
        } finally {
          checkingSession = false;
        }
      }, HEARTBEAT_MS);
    } catch {
      close();
    }
  });
}

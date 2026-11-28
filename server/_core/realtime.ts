import type { Express, Request, Response } from "express";
import { publishRealtime, subscribeRealtime } from "../realtime-bus";
import { readViewerAccess } from "../age-space";
import { getDb } from "../db";
import { sdk } from "./sdk";
import { isAuthInfrastructureError } from "./auth-errors";
import { createSseSender } from "../sse-sender";

const HEARTBEAT_MS = 25_000;

/**
 * Server-sent events stream for signed-in clients. Authentication reuses the same
 * request authentication as every other API route; the stream carries only
 * change notifications ({type:"activity"} / {type:"message", conversationId}) —
 * never content — and clients refetch through the ordinary authorized queries.
 * Polling remains the fallback for clients that cannot stream.
 */
export function registerRealtimeRoutes(app: Express): void {
  app.get("/api/realtime/events", async (req: Request, res: Response) => {
    let userId: number;
    try {
      const user = await sdk.authenticateRequest(req);
      if (user.isCron) {
        res.status(401).json({ error: "Unauthorized" });
        return;
      }
      const db = await getDb();
      if (!db) {
        res.status(503).json({ error: "Temporarily unavailable" });
        return;
      }
      const access = await readViewerAccess(db, user.id);
      if (access.suspended || access.status !== "accepted" || !access.band) {
        res.status(403).json({ error: "Forbidden" });
        return;
      }
      userId = user.id;
    } catch (error) {
      if (isAuthInfrastructureError(error)) {
        res.status(503).json({ error: "Temporarily unavailable" });
        return;
      }
      res.status(401).json({ error: "Unauthorized" });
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
    });
  });
}

export { publishRealtime };

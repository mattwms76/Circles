import { createServer, type Server } from "node:http";
import { connect, type AddressInfo, type Socket } from "node:net";
import { afterEach, describe, expect, it, vi } from "vitest";

// End-to-end guard for the SSE backpressure fix: a real Express route on a real
// HTTP server, a real client that stops reading, and far more events than any
// buffer can hold. Before the fix every event was written into the socket and
// buffered in process memory; the delivered count grew with the publish count.
// Now it is bounded by the socket buffer plus the capped queue, independent of
// how many events are published.

vi.mock("../server/_core/sdk", () => ({
  sdk: { authenticateRequest: vi.fn(async () => ({ id: 1 })) },
}));

const express = (await import("express")).default;
const { registerRealtimeRoutes } = await import("../server/_core/realtime");
const { publishRealtime, realtimeSubscriberCount } = await import(
  "../server/realtime-bus"
);

let server: Server | undefined;
let openSockets: Socket[] = [];

afterEach(async () => {
  for (const socket of openSockets) socket.destroy();
  openSockets = [];
  if (server) {
    server.closeAllConnections?.();
    await new Promise<void>((resolve) => server?.close(() => resolve()));
    server = undefined;
  }
});

async function startRealtimeServer(): Promise<number> {
  const app = express();
  registerRealtimeRoutes(app);
  server = createServer(app);
  await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
  return (server.address() as AddressInfo).port;
}

/**
 * Connects, requests the stream, then stops reading. Returns the number of
 * `data:` events the client eventually receives once it resumes.
 */
async function eventsDeliveredToStalledClient(
  published: number,
): Promise<number> {
  const port = await startRealtimeServer();
  const socket = connect(port, "127.0.0.1");
  openSockets.push(socket);

  const chunks: string[] = [];
  let reading = false;
  socket.on("data", (buffer: Buffer) => {
    chunks.push(buffer.toString("utf8"));
    if (!reading) socket.pause();
  });
  socket.write(
    "GET /api/realtime/events HTTP/1.1\r\nHost: localhost\r\nAccept: text/event-stream\r\n\r\n",
  );

  await vi.waitFor(() => expect(realtimeSubscriberCount(1)).toBe(1), {
    timeout: 3000,
  });

  for (let index = 0; index < published; index += 1) {
    publishRealtime(1, { type: "activity" });
  }

  // Let the paused socket settle, then drain whatever is buffered.
  await new Promise((resolve) => setTimeout(resolve, 100));
  reading = true;
  socket.resume();
  await new Promise((resolve) => setTimeout(resolve, 400));

  return (chunks.join("").match(/^data: /gm) ?? []).length;
}

describe("SSE route under a stalled client", () => {
  it("bounds delivery independently of how many events are published", async () => {
    const small = await eventsDeliveredToStalledClient(20_000);
    const large = await eventsDeliveredToStalledClient(100_000);

    // Some events legitimately land in the kernel socket buffer before
    // write() reports backpressure, so the count is not zero. The invariant is
    // that it does not scale with the publish count: 5x the events must not
    // deliver materially more.
    expect(small).toBeGreaterThan(0);
    expect(large).toBeLessThan(small * 2);
    // And it is nowhere near the published volume.
    expect(large).toBeLessThan(100_000 / 10);
  }, 30_000);

  it("still delivers events in order while the client keeps reading", async () => {
    const port = await startRealtimeServer();
    const socket = connect(port, "127.0.0.1");
    openSockets.push(socket);
    const chunks: string[] = [];
    socket.on("data", (buffer: Buffer) => chunks.push(buffer.toString("utf8")));
    socket.write(
      "GET /api/realtime/events HTTP/1.1\r\nHost: localhost\r\nAccept: text/event-stream\r\n\r\n",
    );

    await vi.waitFor(() => expect(realtimeSubscriberCount(1)).toBe(1), {
      timeout: 3000,
    });

    publishRealtime(1, { type: "activity" });
    publishRealtime(1, { type: "message", conversationId: 7, messageId: 8 });

    await vi.waitFor(
      () => expect(chunks.join("")).toContain('"type":"message"'),
      { timeout: 3000 },
    );

    const body = chunks.join("");
    expect(body).toContain('"type":"activity"');
    expect(body.indexOf('"type":"activity"')).toBeLessThan(
      body.indexOf('"type":"message"'),
    );
  }, 15_000);
});

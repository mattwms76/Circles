import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { request, type IncomingMessage, type Server } from "node:http";
import {
  API_ADMISSION_CLIENTS,
  API_ADMISSION_WINDOW_MS,
  API_MAX_CONCURRENT_REQUESTS,
  API_MAX_REALTIME_STREAMS,
  API_MAX_REALTIME_STREAMS_PER_CLIENT,
  API_MAX_SOCIAL_UPLOADS,
  API_REALTIME_REQUESTS_PER_MINUTE,
  API_SOCIAL_UPLOAD_BODY_BYTES,
  API_SOCIAL_UPLOADS_PER_MINUTE,
  API_STANDARD_BODY_BYTES,
  TransportAdmission,
  apiBodyLimitForPath,
  createApiServer,
} from "../server/_core/index";
import { realtimeSubscriberCount } from "../server/realtime-bus";
import { MAX_REALTIME_STREAMS_PER_USER } from "../server/_core/realtime";

// Exercise the real Express/tRPC adapters and body parsers, without storing media or
// requiring external credentials. Realtime itself and its stream lifecycle are not mocked.
const fixture = vi.hoisted(() => ({
  upload: vi.fn((_input: unknown): unknown => ({ received: true })),
  authenticate: vi.fn(),
}));
vi.mock("../server/routers", async () => {
  const { initTRPC } = await import("@trpc/server");
  const t = initTRPC.create();
  return {
    appRouter: t.router({
      social: t.router({
        upload: t.procedure
          .input((input: unknown) => input)
          .mutation(({ input }) => fixture.upload(input)),
        other: t.procedure.mutation(() => ({ received: true })),
      }),
      platform: t.router({ status: t.procedure.query(() => ({ ok: true })) }),
    }),
  };
});
vi.mock("../server/_core/sdk", () => ({
  sdk: { authenticateRequest: fixture.authenticate },
}));
// Realtime admission re-checks age access. This transport test has no database,
// so it stands in an accepted adult for every synthetic viewer.
vi.mock("../server/age-space", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../server/age-space")>()),
  readViewerAccess: async () => ({
    status: "accepted" as const,
    band: "adult" as const,
    suspended: false,
  }),
}));
vi.mock("../server/require-db", () => ({ requireDb: async () => ({}) }));

let server: Server;
let origin: string;
const streams: IncomingMessage[] = [];
const streamUserIds = new Set<number>();

beforeEach(async () => {
  streamUserIds.clear();
  fixture.upload.mockReset().mockReturnValue({ received: true });
  fixture.authenticate
    .mockReset()
    .mockImplementation((req: { headers: Record<string, unknown> }) => {
      const rawUserId = req.headers["x-transport-test-user"];
      const parsedUserId =
        typeof rawUserId === "string" && /^\d+$/.test(rawUserId)
          ? Number(rawUserId)
          : 301;
      return { id: parsedUserId, openId: `transport-fixture-${parsedUserId}` };
    });
  server = createApiServer().server;
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") {
    throw new Error("isolated transport listener unavailable");
  }
  origin = `http://127.0.0.1:${address.port}`;
});

afterEach(async () => {
  streams.splice(0).forEach((stream) => stream.destroy());
  server.closeAllConnections();
  await new Promise<void>((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve())),
  );
  await vi.waitFor(() => {
    for (const userId of streamUserIds) {
      expect(realtimeSubscriberCount(userId), `user ${userId}`).toBe(0);
    }
  });
  streamUserIds.clear();
});

function post(path: string, body = "{}") {
  return fetch(`${origin}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body,
  });
}

function rawRequest(
  path: string,
  options: {
    localAddress?: string;
    userId?: number;
    body?: string;
    declaredBytes?: number;
    chunked?: boolean;
    method?: string;
  } = {},
): Promise<IncomingMessage> {
  if (options.userId !== undefined) streamUserIds.add(options.userId);
  return new Promise((resolve, reject) => {
    const req = request(
      `${origin}${path}`,
      {
        agent: false,
        localAddress: options.localAddress,
        method: options.method ?? (options.body !== undefined ? "POST" : "GET"),
        headers: {
          "Content-Type": "application/json",
          ...(options.userId !== undefined
            ? { "X-Transport-Test-User": String(options.userId) }
            : {}),
          ...(options.declaredBytes !== undefined
            ? { "Content-Length": options.declaredBytes }
            : {}),
          ...(options.chunked ? { "Transfer-Encoding": "chunked" } : {}),
        },
      },
      (response) => {
        req.setTimeout(0);
        resolve(response);
      },
    );
    req.on("error", reject);
    req.setTimeout(5_000, () =>
      req.destroy(new Error("transport request timed out")),
    );
    if (options.body !== undefined) req.write(options.body);
    req.end();
  });
}

async function consume(response: IncomingMessage): Promise<string> {
  let body = "";
  for await (const chunk of response) body += chunk.toString();
  return body;
}

const uploadAliases = [
  "/api/trpc/social.upload",
  "/api/trpc/social%2Eupload",
  "/api/trpc/%73ocial.upload",
  "/API/TRPC/%73%6f%63%69%61%6c%2e%75%70%6c%6f%61%64",
  // The Express adapter deliberately selects the last raw slash-delimited segment.
  "/api/trpc/ignored/social%2eupload",
];

describe("upload procedure transport admission", () => {
  it.each(uploadAliases)(
    "uses the upload JSON envelope at the actual decoded procedure: %s",
    async (path) => {
      expect(apiBodyLimitForPath(path)).toBe(API_SOCIAL_UPLOAD_BODY_BYTES);
      const response = await post(
        path,
        JSON.stringify({ data: "a".repeat(API_STANDARD_BODY_BYTES) }),
      );
      expect(response.status).toBe(200);
      expect(fixture.upload).toHaveBeenCalledOnce();
    },
  );

  it("supports a single encoded upload through httpBatchLink without weakening its admission", async () => {
    const response = await post(
      "/api/trpc/social%2eupload?batch=1",
      JSON.stringify({ 0: { data: "a".repeat(API_STANDARD_BODY_BYTES) } }),
    );
    expect(response.status).toBe(200);
    expect(fixture.upload).toHaveBeenCalledOnce();
    expect(Array.isArray(await response.json())).toBe(true);
  });

  it("shares per-client concurrency across canonical, encoded, nested and singleton-batch uploads", async () => {
    let complete!: () => void;
    fixture.upload.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          complete = () => resolve({ received: true });
        }),
    );
    const pending = post("/api/trpc/social%2Eupload");
    try {
      await vi.waitFor(() => expect(fixture.upload).toHaveBeenCalledOnce());
      for (const path of [
        ...uploadAliases,
        "/api/trpc/social.upload?batch=1",
      ]) {
        const blocked = await post(path);
        expect(blocked.status, path).toBe(429);
        expect(blocked.headers.get("retry-after")).not.toBeNull();
      }
      expect((await fetch(`${origin}/api/health`)).status).toBe(200);
    } finally {
      complete();
      expect((await pending).status).toBe(200);
    }
    expect((await post("/api/trpc/social.upload")).status).toBe(200);
  });

  it("counts encoded and singleton-batch uploads against the same per-minute allowance", async () => {
    for (let index = 0; index < API_SOCIAL_UPLOADS_PER_MINUTE; index += 1) {
      const response = await post(
        `${uploadAliases[index % uploadAliases.length]}?batch=1`,
        '{"0":{}}',
      );
      expect(response.status).toBe(200);
    }
    expect((await post("/api/trpc/%73ocial%2Eupload")).status).toBe(429);
    expect(fixture.upload).toHaveBeenCalledTimes(API_SOCIAL_UPLOADS_PER_MINUTE);
  });

  it("enforces the global upload pool across encoded procedure aliases from distinct clients", async () => {
    const completions: (() => void)[] = [];
    fixture.upload.mockImplementation(
      () =>
        new Promise((resolve) => {
          completions.push(() => resolve({ received: true }));
        }),
    );
    const pending = Array.from({ length: API_MAX_SOCIAL_UPLOADS }, (_, index) =>
      rawRequest(uploadAliases[index % uploadAliases.length]!, {
        localAddress: `127.0.0.${index + 10}`,
        body: "{}",
      }),
    );
    try {
      await vi.waitFor(() =>
        expect(completions).toHaveLength(API_MAX_SOCIAL_UPLOADS),
      );
      const rejected = await rawRequest("/api/trpc/%73ocial.upload", {
        localAddress: "127.0.0.50",
        body: "{}",
      });
      expect(rejected.statusCode).toBe(429);
      await consume(rejected);
    } finally {
      completions.forEach((complete) => complete());
      for (const response of await Promise.all(pending)) {
        expect(response.statusCode).toBe(200);
        await consume(response);
      }
    }
  });

  it.each([
    "social.upload,social.upload?batch=1",
    "social.upload,social.other?batch=1",
    "social.other,social.upload?batch=1",
    "social%2eupload%2Csocial%2Eupload?batch=1",
    "%73ocial.other%2c%73ocial.upload?%62atch=1",
    "social.upload,social.upload",
  ])(
    "rejects every multi-procedure upload batch before execution: %s",
    async (path) => {
      const response = await post(`/api/trpc/${path}`, '{"0":{},"1":{}}');
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({
        error: "Request was not accepted",
      });
      expect(fixture.upload).not.toHaveBeenCalled();
      expect(fixture.authenticate).not.toHaveBeenCalled();
    },
  );

  it("rejects upload batches before receiving a declared oversized body", async () => {
    const response = await rawRequest(
      "/api/trpc/social%2eupload%2csocial.upload?batch=1",
      {
        method: "POST",
        declaredBytes: API_SOCIAL_UPLOAD_BODY_BYTES + 1,
      },
    );
    expect(response.statusCode).toBe(400);
    await consume(response);
    expect(fixture.upload).not.toHaveBeenCalled();
  });

  it.each(["%", "%2", "%GG", "%C0%AE", "%E0%A4%A", "%zz/social.upload"])(
    "rejects malformed procedure encodings with a fixed response: %s",
    async (path) => {
      const response = await post(`/api/trpc/${path}`);
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({
        error: "Request was not accepted",
      });
      expect(response.headers.get("cache-control")).toBe("private, no-store");
      expect(fixture.upload).not.toHaveBeenCalled();
      expect(fixture.authenticate).not.toHaveBeenCalled();
    },
  );

  it("does not recursively decode procedures or grant the upload envelope to encoded slashes", async () => {
    for (const suffix of [
      "social%252eupload",
      "prefix%2Fsocial.upload",
      "social.upload/",
    ]) {
      const path = `/api/trpc/${suffix}`;
      expect(apiBodyLimitForPath(path)).toBe(API_STANDARD_BODY_BYTES);
      expect(
        (
          await post(
            path,
            JSON.stringify({ data: "a".repeat(API_STANDARD_BODY_BYTES) }),
          )
        ).status,
      ).toBe(413);
    }
    expect(fixture.upload).not.toHaveBeenCalled();
  });

  it("applies the upload ceiling to both declared and chunked encoded uploads", async () => {
    const declared = await rawRequest("/api/trpc/%73ocial%2eupload", {
      method: "POST",
      declaredBytes: API_SOCIAL_UPLOAD_BODY_BYTES + 1,
    });
    expect(declared.statusCode).toBe(413);
    await consume(declared);
    const chunked = await rawRequest("/api/trpc/social%2Eupload", {
      body: JSON.stringify({ data: "a".repeat(API_SOCIAL_UPLOAD_BODY_BYTES) }),
      chunked: true,
    });
    expect(chunked.statusCode).toBe(413);
    await consume(chunked);
    expect(fixture.upload).not.toHaveBeenCalled();
  });

  it("retains ordinary tRPC batching", async () => {
    const response = await fetch(
      `${origin}/api/trpc/platform.status,platform.status?batch=1&input=%7B%7D`,
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toHaveLength(2);
  });
});

describe("separate bounded realtime admission", () => {
  it("keeps ordinary API, auth and recovery available with a full realtime stream pool", async () => {
    // This many long-lived connections exhausted the old ordinary global pool.
    expect(API_MAX_REALTIME_STREAMS).toBeGreaterThanOrEqual(
      API_MAX_CONCURRENT_REQUESTS,
    );
    for (let index = 0; index < API_MAX_REALTIME_STREAMS; index += 1) {
      const userId = 301 + Math.floor(index / MAX_REALTIME_STREAMS_PER_USER);
      const stream = await rawRequest(
        index % 2 ? "/API/REALTIME/EVENTS/" : "/api/realtime/events?fixture=1",
        {
          localAddress: `127.0.0.${10 + Math.floor(index / API_MAX_REALTIME_STREAMS_PER_CLIENT)}`,
          userId,
        },
      );
      streams.push(stream);
      expect(stream.statusCode).toBe(200);
      expect(stream.headers["content-type"]).toBe("text/event-stream");
      if (index + 1 === API_MAX_REALTIME_STREAMS_PER_CLIENT) {
        const perClientRejected = await rawRequest("/api/realtime/events", {
          localAddress: "127.0.0.10",
          userId: 900_001,
        });
        expect(perClientRejected.statusCode).toBe(429);
        await consume(perClientRejected);
      }
    }
    expect(realtimeSubscriberCount(301)).toBe(MAX_REALTIME_STREAMS_PER_USER);
    expect(
      [...streamUserIds].reduce(
        (count, userId) => count + realtimeSubscriberCount(userId),
        0,
      ),
    ).toBe(API_MAX_REALTIME_STREAMS);
    const rejected = await rawRequest("/api/realtime/events", {
      localAddress: "127.0.0.99",
      userId: 900_002,
    });
    expect(rejected.statusCode).toBe(429);
    expect(rejected.headers["retry-after"]).toBeDefined();
    await consume(rejected);
    expect(fixture.authenticate).toHaveBeenCalledTimes(
      API_MAX_REALTIME_STREAMS,
    );

    for (const path of ["/api/health", "/api/auth/me"]) {
      const response = await rawRequest(path, { localAddress: "127.0.0.10" });
      expect(response.statusCode, path).toBe(200);
      await consume(response);
    }
    const recovery = await rawRequest(
      "/api/auth/email/password-reset/request",
      {
        localAddress: "127.0.0.10",
        body: "{",
      },
    );
    // A fixed route-local parser response proves recovery is admitted, without contacting a provider.
    expect(recovery.statusCode).toBe(400);
    expect(JSON.parse(await consume(recovery))).toEqual({
      error: "Email authentication request was not accepted",
      code: "REQUEST_NOT_ACCEPTED",
    });

    streams.shift()!.destroy();
    await vi.waitFor(() =>
      expect(realtimeSubscriberCount(301)).toBe(
        MAX_REALTIME_STREAMS_PER_USER - 1,
      ),
    );
    const replacement = await rawRequest("/api/realtime/events", {
      localAddress: "127.0.0.10",
      userId: 301,
    });
    streams.push(replacement);
    expect(replacement.statusCode).toBe(200);
    expect(realtimeSubscriberCount(301)).toBe(MAX_REALTIME_STREAMS_PER_USER);
    const stillBounded = await rawRequest("/api/realtime/events", {
      localAddress: "127.0.0.99",
      userId: 900_003,
    });
    expect(stillBounded.statusCode).toBe(429);
    await consume(stillBounded);
  });

  it("isolates reconnect rate budgets and releases realtime slots exactly once", () => {
    const admission = new TransportAdmission();
    for (let index = 0; index < API_REALTIME_REQUESTS_PER_MINUTE; index += 1) {
      const result = admission.tryAcquire("same-client", "realtime", 1);
      expect(result.kind).toBe("allowed");
      if (result.kind === "allowed") {
        result.release();
        result.release();
      }
    }
    expect(admission.tryAcquire("same-client", "realtime", 1).kind).toBe(
      "rejected",
    );
    expect(admission.tryAcquire("same-client", "standard", 1).kind).toBe(
      "allowed",
    );
    expect(admission.tryAcquire("same-client", "socialUpload", 1).kind).toBe(
      "allowed",
    );
    expect(
      admission.tryAcquire(
        "same-client",
        "realtime",
        API_ADMISSION_WINDOW_MS + 1,
      ).kind,
    ).toBe("allowed");
  });

  it("does not let realtime reconnect identities fill ordinary API client tracking", () => {
    const admission = new TransportAdmission();
    for (let index = 0; index < API_ADMISSION_CLIENTS; index += 1) {
      const result = admission.tryAcquire(`reconnect-${index}`, "realtime", 1);
      expect(result.kind).toBe("allowed");
      if (result.kind === "allowed") result.release();
    }
    expect(admission.tryAcquire("extra-realtime", "realtime", 1).kind).toBe(
      "rejected",
    );
    expect(admission.tryAcquire("ordinary-client", "standard", 1).kind).toBe(
      "allowed",
    );
    expect(
      admission.tryAcquire(
        "extra-realtime",
        "realtime",
        API_ADMISSION_WINDOW_MS + 1,
      ).kind,
    ).toBe("allowed");
  });
});

describe("LiveKit webhook admission", () => {
  const webhookSecret = "synthetic-webhook-admission-secret-0123456789";

  async function postWebhook(body: string, authorization: string) {
    return fetch(`${origin}/api/livekit/webhook`, {
      method: "POST",
      headers: {
        "content-type": "application/webhook+json",
        authorization,
      },
      body,
    });
  }

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("admits LiveKit's bare-JWT Authorization header only on the webhook path", async () => {
    const { createHash } = await import("node:crypto");
    const { AccessToken } = await import("livekit-server-sdk");
    vi.stubEnv("LIVEKIT_URL", "ws://127.0.0.1:7880");
    vi.stubEnv("LIVEKIT_API_KEY", "devkey");
    vi.stubEnv("LIVEKIT_API_SECRET", webhookSecret);
    const body = JSON.stringify({
      event: "room_finished",
      room: { name: "circles-live-1" },
    });
    const token = new AccessToken("devkey", webhookSecret);
    token.sha256 = createHash("sha256").update(body).digest("base64");
    const jwt = await token.toJwt();

    const accepted = await postWebhook(body, jwt);
    expect(accepted.status).toBe(200);
    expect(accepted.headers.get("cache-control")).toBe("no-store");

    const forged = await postWebhook(`${body} `, jwt);
    expect(forged.status).toBe(401);

    const elsewhere = await fetch(`${origin}/api/trpc/platform.status`, {
      headers: { authorization: jwt },
    });
    expect(elsewhere.status).toBe(431);
  });

  it("is absent while LiveKit is not configured", async () => {
    vi.stubEnv("LIVEKIT_URL", "");
    vi.stubEnv("LIVEKIT_API_KEY", "");
    vi.stubEnv("LIVEKIT_API_SECRET", "");
    const response = await postWebhook("{}", "a.b.c");
    expect(response.status).toBe(404);
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  createLiveMediaSession,
  type LiveConnection,
  type LivePlatform,
} from "../components/live-media-session";
import type { LiveApi } from "../components/live-media-shared";

/**
 * Behavioural tests for the orchestration that used to be duplicated verbatim in
 * live-media.web.tsx and live-media.native.tsx. They drive the real session against a fake
 * transport and fake API, so they assert what the session does (join, signal, recover, tear down)
 * rather than what its source text looks like.
 */

type FakeConnection = LiveConnection & {
  calls: string[];
  emitTrack(stream: unknown): void;
  emitIce(candidate: unknown): void;
  emitConnectionState(state: string): void;
};

function makeConnection(): FakeConnection {
  const calls: string[] = [];
  const connection: FakeConnection = {
    calls,
    signalingState: "stable",
    connectionState: "new",
    remoteDescription: null,
    localDescription: null,
    onicecandidate: null,
    ontrack: null,
    onconnectionstatechange: null,
    async createOffer(options) {
      calls.push(options?.iceRestart ? "createOffer:restart" : "createOffer");
      return { type: "offer", sdp: "local-offer" };
    },
    async createAnswer() {
      calls.push("createAnswer");
      return { type: "answer", sdp: "local-answer" };
    },
    async setLocalDescription(description) {
      calls.push("setLocalDescription");
      connection.localDescription = description;
    },
    async setRemoteDescription(description) {
      calls.push("setRemoteDescription");
      connection.remoteDescription = description;
    },
    async addIceCandidate() {
      calls.push("addIceCandidate");
    },
    addTrack() {
      calls.push("addTrack");
    },
    setConfiguration() {
      calls.push("setConfiguration");
    },
    close() {
      calls.push("close");
      connection.connectionState = "closed";
    },
    emitTrack(stream) {
      connection.ontrack?.({ streams: [stream], track: {} });
    },
    emitIce(candidate) {
      connection.onicecandidate?.({ candidate });
    },
    emitConnectionState(state) {
      connection.connectionState = state;
      connection.onconnectionstatechange?.();
    },
  };
  return connection;
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const RELAY = {
  iceServers: [],
  expiresAt: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
};

const JOIN = {
  hostId: 2,
  generation: 10,
  hostGeneration: 1,
  signalCursor: 0,
  ice: RELAY,
};

function setup(options: { host?: boolean } = {}) {
  const host = options.host ?? false;
  const connections: FakeConnection[] = [];
  const phases: string[] = [];
  const errors: string[] = [];
  const statuses: string[] = [];
  const readyCalls: Array<number | undefined> = [];

  const api = {
    live: {
      join: { mutate: vi.fn(async () => ({ ...JOIN })) },
      relay: {
        query: vi.fn(async () => ({ ice: JOIN.ice })),
      },
      peerAuthority: {
        query: vi.fn(async () => ({
          viewers: [] as Array<{ userId: number; generation: number }>,
        })),
      },
      leave: { mutate: vi.fn(async () => ({ success: true as const })) },
      end: { mutate: vi.fn(async () => ({ success: true as const })) },
      heartbeat: { mutate: vi.fn(async () => ({ success: true as const })) },
      signals: {
        query: vi.fn(
          async (_input: {
            streamId: number;
            generation: number;
            afterId?: number;
          }) => [] as unknown[],
        ),
      },
      signal: {
        mutate: vi.fn(
          async (_input: {
            streamId: number;
            toId: number;
            kind: "offer" | "answer" | "ice";
            generation: number;
            payload: string;
          }) => ({ success: true as const }),
        ),
      },
    },
  };

  let terminalTrigger:
    | ((
        reason: Parameters<
          Parameters<LivePlatform<unknown>["registerTerminalTriggers"]>[0]
        >[0],
      ) => void)
    | null = null;

  const platform: LivePlatform<unknown> = {
    createConnection() {
      const connection = makeConnection();
      connections.push(connection);
      return connection;
    },
    iceConfigurationFor() {
      return { iceServers: [] };
    },
    toIceCandidate(value) {
      return value;
    },
    toSessionDescription(value) {
      return value;
    },
    async acquireLocalStream() {
      return { id: "stream" };
    },
    streamTracks() {
      return [{ id: "track" }];
    },
    stopStream: vi.fn(),
    showLocalStream: vi.fn(),
    acceptRemoteStream(stream) {
      return Boolean(stream);
    },
    showRemoteStream: vi.fn(),
    registerTerminalTriggers(onTerminate) {
      terminalTrigger = onTerminate;
      return () => {
        terminalTrigger = null;
      };
    },
  };

  const session = createLiveMediaSession<unknown>({
    api: api as unknown as LiveApi,
    streamId: 7,
    host,
    currentUserId: 1,
    platform,
    callbacks: {
      onError: (message) => errors.push(message),
      onReady: (generation) => readyCalls.push(generation),
      onMediaPhaseChange: (change) => phases.push(change.phase),
    },
    setStatus: (message) => statuses.push(message),
  });

  return {
    session,
    api,
    connections,
    phases,
    errors,
    statuses,
    readyCalls,
    platform,
    terminate: () => terminalTrigger?.("web-hidden"),
    hasTerminalTrigger: () => terminalTrigger !== null,
  };
}

function offerSignal(overrides: Partial<Record<string, unknown>> = {}) {
  return {
    id: 1,
    fromId: 2,
    toId: null,
    kind: "offer",
    fromGeneration: 1,
    payload: JSON.stringify({
      type: "offer",
      sdp: "remote",
      liveOfferEpoch: 1,
    }),
    ...overrides,
  };
}

afterEach(() => {
  vi.useRealTimers();
});

describe("viewer session", () => {
  it("joins, admits, and reports the joining then admitted phases", async () => {
    const ctx = setup();
    await ctx.session.start();

    expect(ctx.api.live.join.mutate).toHaveBeenCalledWith({ streamId: 7 });
    expect(ctx.phases[0]).toBe("joining");
    expect(ctx.phases).toContain("admitted");
    expect(ctx.statuses).toContain("Waiting for host video…");
  });

  it("answers a tagged offer with the offer's epoch and reaches ready on the first track", async () => {
    const ctx = setup();
    ctx.api.live.signals.query.mockResolvedValueOnce([offerSignal()]);
    await ctx.session.start();

    const connection = ctx.connections[0];
    expect(connection.calls).toContain("setRemoteDescription");
    expect(connection.calls).toContain("createAnswer");
    expect(connection.calls).toContain("setLocalDescription");

    const answer = ctx.api.live.signal.mutate.mock.calls.find(
      (call) => call[0].kind === "answer",
    )?.[0];
    expect(answer).toBeTruthy();
    const payload = JSON.parse(answer!.payload);
    // A tagged offer must echo its epoch, never invent or drop it.
    expect(payload.liveOfferEpoch).toBe(1);

    connection.emitTrack({ id: "remote" });
    expect(ctx.readyCalls).toHaveLength(1);
    expect(ctx.phases).toContain("ready");
    expect(ctx.platform.showRemoteStream).toHaveBeenCalled();
  });

  it("does not report ready twice for a second track", async () => {
    const ctx = setup();
    ctx.api.live.signals.query.mockResolvedValueOnce([offerSignal()]);
    await ctx.session.start();

    const connection = ctx.connections[0];
    connection.emitTrack({ id: "remote" });
    connection.emitTrack({ id: "remote" });
    expect(ctx.readyCalls).toHaveLength(1);
  });

  it("queues tagged ICE received before a remote description and applies it after", async () => {
    const ctx = setup();
    const ice = {
      id: 1,
      fromId: 2,
      toId: null,
      kind: "ice",
      fromGeneration: 1,
      payload: JSON.stringify({ candidate: "cand-1", liveOfferEpoch: 1 }),
    };
    // ICE arrives first, then the offer that establishes the epoch.
    ctx.api.live.signals.query.mockResolvedValueOnce([ice]);
    await ctx.session.start();

    expect(ctx.connections[0].calls).not.toContain("addIceCandidate");

    ctx.api.live.signals.query.mockResolvedValueOnce([offerSignal()]);
    await vi.waitFor(() =>
      expect(ctx.connections[0].calls).toContain("addIceCandidate"),
    );
  });

  it("advances the cursor past a malformed signal so polling cannot deadlock", async () => {
    vi.useFakeTimers();
    const ctx = setup();
    ctx.api.live.signals.query.mockResolvedValue([
      { ...offerSignal(), payload: "not-json" },
      { ...offerSignal(), id: 2, payload: "still-not-json" },
    ]);
    await ctx.session.start();
    ctx.api.live.signals.query.mockClear();

    await vi.advanceTimersByTimeAsync(900);

    // The next poll must ask after the highest id it saw, not id 0.
    expect(ctx.api.live.signals.query).toHaveBeenCalled();
    expect(ctx.api.live.signals.query.mock.calls[0][0].afterId).toBe(2);
  });

  it("leaves its exact generation on stop", async () => {
    const ctx = setup();
    await ctx.session.start();
    await ctx.session.stop();

    expect(ctx.api.live.leave.mutate).toHaveBeenCalledWith({
      streamId: 7,
      generation: 10,
    });
  });
});

describe("viewer recovery", () => {
  it("rejoins when the host signals a newer generation", async () => {
    const ctx = setup();
    ctx.api.live.join.mutate
      .mockResolvedValueOnce({ ...JOIN })
      .mockResolvedValueOnce({ ...JOIN, generation: 11, hostGeneration: 2 });

    ctx.api.live.signals.query.mockResolvedValueOnce([
      offerSignal({
        kind: "join",
        fromId: 2,
        fromGeneration: 2,
        toGeneration: 10,
        payload: JSON.stringify({
          type: "host-generation-restart",
          hostGeneration: 2,
        }),
      }),
    ]);
    await ctx.session.start();

    await vi.waitFor(() =>
      expect(ctx.api.live.join.mutate).toHaveBeenCalledTimes(2),
    );
    // The old generation is released before the replacement is joined.
    expect(ctx.api.live.leave.mutate).toHaveBeenCalledWith({
      streamId: 7,
      generation: 10,
    });
  });

  it("retries a failed peer, then terminates once the retry budget is spent", async () => {
    vi.useFakeTimers();
    const ctx = setup();
    ctx.api.live.signals.query.mockResolvedValueOnce([offerSignal()]);
    // The first join succeeds; every rejoin afterwards fails.
    ctx.api.live.join.mutate.mockResolvedValueOnce({ ...JOIN });
    ctx.api.live.join.mutate.mockRejectedValue(new Error("rejoin failed"));
    await ctx.session.start();

    // A failed viewer peer starts recovery: leave, then attempt a fresh join.
    ctx.connections[0].emitConnectionState("failed");
    await vi.advanceTimersByTimeAsync(0);
    expect(ctx.api.live.leave.mutate).toHaveBeenCalled();

    // The retry budget is bounded; exhausting it terminates rather than looping.
    await vi.advanceTimersByTimeAsync(5_000);
    expect(ctx.errors.some((e) => e.includes("could not be restored"))).toBe(
      true,
    );
  });
});

describe("remount supersession", () => {
  it("a replaced same-stream session stands down instead of releasing", async () => {
    // Two joins race across a remount; if the stale session's generation wins the
    // server race, its release would end the host's stream or remove the
    // viewer's current membership. The replacement must own the release instead.
    const first = setup({ host: true });
    await first.session.start();

    const second = setup({ host: true });
    // Same stream and role: the first session is now superseded.
    await second.session.start();
    await first.session.stop();

    expect(first.api.live.end.mutate).not.toHaveBeenCalled();
    // The replacement still releases its own membership when it stops.
    await second.session.stop();
    expect(second.api.live.end.mutate).toHaveBeenCalledWith({
      streamId: 7,
      generation: 10,
    });
  });

  it("a true unmount with no replacement still releases", async () => {
    const ctx = setup();
    await ctx.session.start();
    await ctx.session.stop();
    expect(ctx.api.live.leave.mutate).toHaveBeenCalledWith({
      streamId: 7,
      generation: 10,
    });
  });
});

describe("host session", () => {
  it("sends setup heartbeats, captures, then marks ready with its own generation", async () => {
    const ctx = setup({ host: true });
    await ctx.session.start();

    expect(ctx.api.live.heartbeat.mutate).toHaveBeenCalledWith(
      expect.objectContaining({ setup: true }),
    );
    expect(ctx.api.live.heartbeat.mutate).toHaveBeenCalledWith(
      expect.objectContaining({ ready: true, generation: 10 }),
    );
    expect(ctx.platform.showLocalStream).toHaveBeenCalled();
    expect(ctx.readyCalls[0]).toBe(10);
  });

  it("ignores retained join signals and only offers from the authority snapshot", async () => {
    const ctx = setup({ host: true });
    ctx.api.live.peerAuthority.query.mockResolvedValue({
      viewers: [{ userId: 3, generation: 5 }],
    });
    await ctx.session.start();

    // The viewer peer comes from peerAuthority, so an offer is created for it.
    const connection = ctx.connections[0];
    expect(connection.calls).toContain("addTrack");
    expect(connection.calls).toContain("createOffer");

    // A retained join row must never resurrect a peer.
    ctx.api.live.signals.query.mockResolvedValueOnce([
      offerSignal({ kind: "join", fromId: 99, fromGeneration: 1 }),
    ]);
    await vi.waitFor(() =>
      expect(ctx.api.live.signals.query.mock.calls.length).toBeGreaterThan(1),
    );
    expect(
      ctx.api.live.signal.mutate.mock.calls.some((call) => call[0].toId === 99),
    ).toBe(false);
  });

  it("rejects an answer from a viewer outside the authority snapshot", async () => {
    const ctx = setup({ host: true });
    await ctx.session.start();

    ctx.api.live.signals.query.mockResolvedValueOnce([
      offerSignal({
        kind: "answer",
        fromId: 42,
        fromGeneration: 1,
        payload: JSON.stringify({
          type: "answer",
          sdp: "a",
          liveOfferEpoch: 1,
        }),
      }),
    ]);
    await vi.waitFor(() =>
      expect(ctx.api.live.signals.query.mock.calls.length).toBeGreaterThan(1),
    );

    // No connection was ever created for the unauthorized viewer.
    expect(ctx.connections).toHaveLength(0);
  });

  it("ends the hosted stream rather than leaving on stop", async () => {
    const ctx = setup({ host: true });
    await ctx.session.start();
    await ctx.session.stop();

    expect(ctx.api.live.end.mutate).toHaveBeenCalledWith({
      streamId: 7,
      generation: 10,
    });
    expect(ctx.api.live.leave.mutate).not.toHaveBeenCalled();
  });
});

describe("terminal triggers", () => {
  it("stops capture and stops listening once terminated", async () => {
    const ctx = setup({ host: true });
    await ctx.session.start();
    expect(ctx.hasTerminalTrigger()).toBe(true);

    ctx.terminate();
    expect(ctx.platform.stopStream).toHaveBeenCalled();
    expect(ctx.errors.length).toBeGreaterThan(0);

    await ctx.session.stop();
    expect(ctx.hasTerminalTrigger()).toBe(false);
  });
});

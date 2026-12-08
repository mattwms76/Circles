import { afterEach, describe, expect, it, vi } from "vitest";

import {
  createLiveMediaSession,
  createLiveMediaSessionCoordinator,
  type LiveMediaSessionCoordinator,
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

function setup(
  options: {
    host?: boolean;
    currentUserId?: number;
    coordinator?: LiveMediaSessionCoordinator;
    api?: LiveApi;
  } = {},
) {
  const host = options.host ?? false;
  const connections: FakeConnection[] = [];
  const phases: string[] = [];
  const errors: string[] = [];
  const statuses: string[] = [];
  const readyCalls: (number | undefined)[] = [];

  const api = {
    live: {
      join: { mutate: vi.fn(async () => ({ ...JOIN })) },
      relay: {
        query: vi.fn(async () => ({ ice: JOIN.ice })),
      },
      peerAuthority: {
        query: vi.fn(async () => ({
          viewers: [] as { userId: number; generation: number }[],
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
    api: options.api ?? (api as unknown as LiveApi),
    streamId: 7,
    host,
    currentUserId: options.currentUserId ?? 1,
    coordinator: options.coordinator,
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
    terminate: (reason: "web-hidden" | "web-pagehide" = "web-hidden") =>
      terminalTrigger?.(reason),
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

describe("replacement coordination", () => {
  it.each([false, true])(
    "drains initial join and exact release before an account replacement (host=%s)",
    async (host) => {
      const coordinator = createLiveMediaSessionCoordinator();
      const first = setup({ host, coordinator });
      const join = deferred<typeof JOIN>();
      const release = deferred<{ success: true }>();
      first.api.live.join.mutate.mockReturnValueOnce(join.promise);
      const mutation = host
        ? first.api.live.end.mutate
        : first.api.live.leave.mutate;
      mutation.mockReturnValueOnce(release.promise);
      const starting = first.session.start();
      await Promise.resolve();
      const second = setup({ host, coordinator, currentUserId: 2 });
      const replacement = second.session.start();
      await Promise.resolve();
      expect(second.api.live.join.mutate).not.toHaveBeenCalled();
      join.resolve({ ...JOIN, generation: 12 });
      await vi.waitFor(() =>
        expect(mutation).toHaveBeenCalledWith({ streamId: 7, generation: 12 }),
      );
      expect(second.api.live.join.mutate).not.toHaveBeenCalled();
      release.resolve({ success: true });
      await starting;
      await replacement;
      expect(second.api.live.join.mutate).toHaveBeenCalledTimes(1);
      expect(first.readyCalls).toEqual([]);
      await second.session.stop();
    },
  );

  it("StrictMode host cleanup/replay preserves a live server stream", async () => {
    const coordinator = createLiveMediaSessionCoordinator();
    const first = setup({ host: true, coordinator });
    let ended = false;
    first.api.live.end.mutate.mockImplementation(async () => {
      ended = true;
      return { success: true };
    });
    await first.session.start();
    const stopping = first.session.stop();
    const second = setup({
      host: true,
      coordinator,
      api: first.api as unknown as LiveApi,
    });
    first.api.live.join.mutate.mockImplementation(async () => {
      if (ended) throw new Error("Stream is ended");
      return { ...JOIN, generation: 11 };
    });
    await second.session.start();
    await stopping;
    expect(ended).toBe(false);
    expect(first.api.live.end.mutate).not.toHaveBeenCalled();
    expect(second.readyCalls).toEqual([11]);
    await second.session.stop();
    expect(first.api.live.end.mutate).toHaveBeenCalledWith({
      streamId: 7,
      generation: 11,
    });
  });

  it.each([1, 3])(
    "releases inherited host ownership through %s never-started successors",
    async (count) => {
      const coordinator = createLiveMediaSessionCoordinator();
      const first = setup({ host: true, coordinator });
      await first.session.start();
      const stopping = first.session.stop();
      let last = first;
      for (let index = 0; index < count; index++)
        last = setup({
          host: true,
          coordinator,
          api: first.api as unknown as LiveApi,
        });
      await last.session.stop();
      await stopping;
      expect(first.api.live.join.mutate).toHaveBeenCalledTimes(1);
      expect(first.api.live.end.mutate).toHaveBeenCalledExactlyOnceWith({
        streamId: 7,
        generation: 10,
      });
    },
  );

  it("does not resurrect a host after a completed true unmount", async () => {
    const coordinator = createLiveMediaSessionCoordinator();
    const first = setup({ host: true, coordinator });
    let ended = false;
    first.api.live.end.mutate.mockImplementation(async () => {
      ended = true;
      return { success: true };
    });
    first.api.live.join.mutate.mockImplementation(async () => {
      if (ended) throw new Error("Stream is ended");
      return { ...JOIN };
    });
    await first.session.start();
    await first.session.stop();
    const second = setup({
      host: true,
      coordinator,
      api: first.api as unknown as LiveApi,
    });
    await second.session.start();
    expect(ended).toBe(true);
    expect(first.api.live.end.mutate).toHaveBeenCalledTimes(1);
    expect(second.readyCalls).toEqual([]);
    expect(second.errors).toHaveLength(1);
    expect(second.phases).toContain("error");
    await second.session.stop();
  });

  it("does not suppress release across unrelated components or accounts", async () => {
    const first = setup({ currentUserId: 1 });
    const second = setup({ currentUserId: 2 });
    await Promise.all([first.session.start(), second.session.start()]);
    await first.session.stop();
    expect(first.api.live.leave.mutate).toHaveBeenCalledWith({
      streamId: 7,
      generation: 10,
    });
    expect(second.api.live.leave.mutate).not.toHaveBeenCalled();
    await second.session.stop();
  });

  it("drains recovery and its late generation before an account replacement", async () => {
    vi.useFakeTimers();
    const coordinator = createLiveMediaSessionCoordinator();
    const first = setup({ coordinator });
    first.api.live.signals.query.mockResolvedValueOnce([offerSignal()]);
    await first.session.start();
    const join = deferred<typeof JOIN>();
    const release = deferred<{ success: true }>();
    first.api.live.join.mutate.mockReturnValueOnce(join.promise);
    first.connections[0].emitConnectionState("failed");
    await vi.advanceTimersByTimeAsync(0);
    expect(first.api.live.join.mutate).toHaveBeenCalledTimes(2);
    first.api.live.leave.mutate.mockReturnValueOnce(release.promise);
    const second = setup({ coordinator, currentUserId: 2 });
    const replacement = second.session.start();
    join.resolve({ ...JOIN, generation: 13 });
    await vi.advanceTimersByTimeAsync(0);
    expect(first.api.live.leave.mutate).toHaveBeenCalledWith({
      streamId: 7,
      generation: 13,
    });
    expect(second.api.live.join.mutate).not.toHaveBeenCalled();
    release.resolve({ success: true });
    await replacement;
    await second.session.stop();
  });

  it("waits for terminal release before starting a replacement", async () => {
    const coordinator = createLiveMediaSessionCoordinator();
    const first = setup({ coordinator });
    await first.session.start();
    const release = deferred<{ success: true }>();
    first.api.live.leave.mutate.mockReturnValueOnce(release.promise);
    first.terminate("web-pagehide");
    const second = setup({ coordinator });
    const starting = second.session.start();
    await Promise.resolve();
    expect(second.api.live.join.mutate).not.toHaveBeenCalled();
    release.resolve({ success: true });
    await starting;
    expect(first.api.live.leave.mutate).toHaveBeenCalledTimes(1);
    await second.session.stop();
  });

  it("drains through a never-started intermediate replacement", async () => {
    const coordinator = createLiveMediaSessionCoordinator();
    const first = setup({ coordinator });
    await first.session.start();
    const release = deferred<{ success: true }>();
    first.api.live.leave.mutate.mockReturnValueOnce(release.promise);
    const skipped = setup({ coordinator });
    const last = setup({ coordinator });
    const starting = last.session.start();
    await Promise.resolve();
    expect(last.api.live.join.mutate).not.toHaveBeenCalled();
    release.resolve({ success: true });
    await starting;
    expect(skipped.api.live.join.mutate).not.toHaveBeenCalled();
    expect(first.api.live.leave.mutate).toHaveBeenCalledTimes(1);
    await last.session.stop();
  });

  it("stopping before start never joins, including repeated start/stop", async () => {
    const ctx = setup();
    await ctx.session.stop();
    await ctx.session.start();
    await ctx.session.stop();
    expect(ctx.api.live.join.mutate).not.toHaveBeenCalled();
  });

  it.each([false, true])(
    "cancellation during relay application installs no transport work (terminal=%s)",
    async (terminal) => {
      vi.useFakeTimers();
      const ctx = setup({ host: true });
      const acquire = vi.spyOn(ctx.platform, "acquireLocalStream");
      let stopping: Promise<void> | undefined;
      ctx.platform.iceConfigurationFor = () => {
        // Stop synchronously before the await of applyRelayCredentials resumes.
        if (terminal) ctx.terminate();
        else stopping = ctx.session.stop();
        return { iceServers: [] };
      };
      await ctx.session.start();
      await stopping;
      expect(acquire).not.toHaveBeenCalled();
      expect(ctx.api.live.heartbeat.mutate).not.toHaveBeenCalled();
      expect(ctx.api.live.signals.query).not.toHaveBeenCalled();
      expect(vi.getTimerCount()).toBe(0);
      await ctx.session.stop();
    },
  );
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
    expect(ctx.errors).toContain("live-capture-paused");
    expect(ctx.api.live.end.mutate).not.toHaveBeenCalled();

    await ctx.session.stop();
    expect(ctx.hasTerminalTrigger()).toBe(false);
  });
});

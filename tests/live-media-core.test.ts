import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createLiveMediaCore,
  createLiveMediaState,
  type LiveCorePeer,
} from "../components/live-media-core";

type Peer = LiveCorePeer<{ id: number }> & { closed: boolean };

function makePeer(viewerGeneration: number | null = null): Peer {
  const peer: Peer = {
    closed: false,
    viewerGeneration,
    connection: {
      onicecandidate: () => {},
      ontrack: () => {},
      onconnectionstatechange: () => {},
      close: () => {
        peer.closed = true;
      },
      setConfiguration: vi.fn(),
    },
  };
  return peer;
}

function setup(options: { host?: boolean } = {}) {
  const s = createLiveMediaState<{ id: number }>();
  s.generation = 5;
  const events: string[] = [];
  const phases: string[] = [];
  const errors: string[] = [];
  const peersRef = { current: new Map<number, Peer>() };
  const api = {
    live: {
      relay: { query: vi.fn() },
      peerAuthority: { query: vi.fn() },
      leave: { mutate: vi.fn(async () => ({ success: true })) },
      end: { mutate: vi.fn(async () => ({ success: true })) },
    },
  };
  let iceCalls = 0;
  const core = createLiveMediaCore<Peer, { id: number }>({
    api: api as never,
    callbackRef: {
      current: {
        onMediaPhaseChange: (change) => phases.push(change.phase),
        onError: (message) => errors.push(message),
      },
    },
    host: options.host ?? false,
    iceConfigurationFor: () => ({ id: ++iceCalls }),
    peersRef,
    s,
    setStatus: (message) => events.push(`status:${message}`),
    streamId: 41,
  });
  const stopTransport = vi.fn();
  const sendHostOffer = vi.fn(async () => {});
  const hostPeer = vi.fn(async (_id: number, generation: number | null) =>
    makePeer(generation),
  );
  core.bindPlatform({ stopTransport, sendHostOffer, hostPeer });
  return {
    s,
    core,
    api,
    events,
    phases,
    errors,
    peersRef,
    stopTransport,
    sendHostOffer,
    hostPeer,
  };
}

afterEach(() => {
  vi.useRealTimers();
});

describe("live media core", () => {
  it("fails closed when the platform adapter was never bound", () => {
    const s = createLiveMediaState<unknown>();
    const core = createLiveMediaCore<Peer, unknown>({
      api: {} as never,
      callbackRef: { current: {} },
      host: false,
      iceConfigurationFor: () => ({}),
      peersRef: { current: new Map() },
      s,
      setStatus: () => {},
      streamId: 1,
    });
    expect(() => core.terminate({ message: "x" })).toThrow(/not bound/);
  });

  it("reports the media phase with the current generation and nothing once inactive", () => {
    const { core, s, phases } = setup();
    core.emitMediaPhase("admitted");
    s.active = false;
    core.emitMediaPhase("error", "late");
    expect(phases).toEqual(["admitted"]);
  });

  it("terminates once: stops transport, flags state, notifies the UI a single time", () => {
    const { core, s, stopTransport, errors, phases } = setup();
    core.terminate({ message: "Stream ended" });
    core.terminate({ message: "Again" });
    expect(s).toMatchObject({ terminal: true, active: false });
    expect(stopTransport).toHaveBeenCalledTimes(1);
    expect(errors).toEqual(["Stream ended"]);
    expect(phases).toEqual(["error"]);
  });

  it("releases a viewer lease after terminal access revocation", () => {
    const { core, api } = setup();

    core.terminate({ message: "Access revoked" });

    expect(api.live.leave.mutate).toHaveBeenCalledOnce();
    expect(api.live.leave.mutate).toHaveBeenCalledWith({
      streamId: 41,
      generation: 5,
    });
  });

  it("ends a host stream after terminal access revocation", () => {
    const { core, api } = setup({ host: true });

    core.terminate({ message: "Access revoked" });

    expect(api.live.end.mutate).toHaveBeenCalledOnce();
    expect(api.live.end.mutate).toHaveBeenCalledWith({
      streamId: 41,
      generation: 5,
    });
  });

  it("captures a generation request only while the session can issue one, and invalidates it on change", () => {
    const { core, s } = setup();
    const request = core.captureGenerationRequest();
    expect(request).toEqual({ generation: 5, operation: 0 });
    expect(core.generationRequestIsCurrent(request!)).toBe(true);

    s.generationOperation += 1;
    expect(core.generationRequestIsCurrent(request!)).toBe(false);

    s.viewerRestarting = true;
    expect(core.captureGenerationRequest()).toBeNull();
    s.viewerRestarting = false;
    s.viewerGenerationUnavailable = true;
    expect(core.captureGenerationRequest()).toBeNull();
    s.viewerGenerationUnavailable = false;
    s.generation = null;
    expect(core.captureGenerationRequest()).toBeNull();
    expect(() => core.requireGeneration()).toThrow(/not ready/);
  });

  it("closes every peer and detaches its handlers", () => {
    const { core, peersRef } = setup();
    const a = makePeer();
    const b = makePeer();
    peersRef.current.set(1, a);
    peersRef.current.set(2, b);
    core.stopAllPeers();
    expect(peersRef.current.size).toBe(0);
    expect(a.closed && b.closed).toBe(true);
    expect(a.connection.onicecandidate).toBeNull();
    expect(b.connection.ontrack).toBeNull();
  });

  it("applies relay credentials to every peer, bumps the version and schedules a refresh", async () => {
    vi.useFakeTimers();
    const { core, s, peersRef } = setup();
    const peer = makePeer();
    peersRef.current.set(1, peer);
    const relay = {
      iceServers: [],
      expiresAt: new Date(Date.now() + 600_000).toISOString(),
    };
    await core.applyRelayCredentials(relay as never, false);
    expect(s.relayVersion).toBe(1);
    expect(s.iceConfiguration).toEqual({ id: 1 });
    expect(peer.connection.setConfiguration).toHaveBeenCalledWith({ id: 1 });
    expect(s.relayRefreshTimer).toBeDefined();
    s.active = false;
    vi.clearAllTimers();
  });

  it("refreshes relay credentials once for concurrent callers", async () => {
    vi.useFakeTimers();
    const { core, s, api } = setup();
    s.relay = {
      iceServers: [],
      expiresAt: new Date(Date.now() + 600_000).toISOString(),
    } as never;
    api.live.relay.query.mockResolvedValue({
      ice: {
        iceServers: [],
        expiresAt: new Date(Date.now() + 900_000).toISOString(),
      },
    });
    await Promise.all([core.refreshRelay(true), core.refreshRelay(true)]);
    expect(api.live.relay.query).toHaveBeenCalledTimes(1);
    expect(api.live.relay.query).toHaveBeenCalledWith({
      streamId: 41,
      generation: 5,
    });
    expect(s.relayVersion).toBe(1);
    expect(s.relayRefreshPromise).toBeNull();
    s.active = false;
    vi.clearAllTimers();
  });

  it("discards a relay refresh that finished after the generation changed", async () => {
    vi.useFakeTimers();
    const { core, s, api } = setup();
    s.relay = { iceServers: [], expiresAt: new Date().toISOString() } as never;
    let resolve!: (value: unknown) => void;
    api.live.relay.query.mockReturnValue(
      new Promise((yes) => {
        resolve = yes;
      }),
    );
    const refreshing = core.refreshRelay(true);
    s.generationOperation += 1;
    resolve({ ice: { iceServers: [], expiresAt: new Date().toISOString() } });
    await refreshing;
    expect(s.relayVersion).toBe(0);
    vi.clearAllTimers();
  });

  it("evicts stale host peers, then offers to each newly authorised viewer", async () => {
    const { core, s, api, peersRef, sendHostOffer, hostPeer } = setup({
      host: true,
    });
    const stale = makePeer(1);
    peersRef.current.set(20, stale);
    api.live.peerAuthority.query.mockResolvedValue({
      viewers: [{ userId: 21, generation: 2 }],
    });
    await core.reconcileHostPeers();
    expect(stale.closed).toBe(true);
    expect(peersRef.current.has(20)).toBe(false);
    expect(hostPeer).toHaveBeenCalledWith(21, 2);
    expect(sendHostOffer).toHaveBeenCalledTimes(1);
    expect(s.authorizedHostViewers).toEqual([{ userId: 21, generation: 2 }]);
  });

  it("closes a viewer's peer if the offer fails, leaving retries to the next snapshot", async () => {
    const { core, api, peersRef, sendHostOffer } = setup({ host: true });
    api.live.peerAuthority.query.mockResolvedValue({
      viewers: [{ userId: 21, generation: 2 }],
    });
    sendHostOffer.mockRejectedValueOnce(new Error("viewer left"));
    await core.reconcileHostPeers();
    expect(peersRef.current.has(21)).toBe(false);
  });

  it("does nothing for viewers and ignores authority after deactivation", async () => {
    const viewer = setup();
    await viewer.core.reconcileHostPeers();
    expect(viewer.api.live.peerAuthority.query).not.toHaveBeenCalled();

    const host = setup({ host: true });
    host.api.live.peerAuthority.query.mockImplementation(async () => {
      host.s.active = false;
      return { viewers: [{ userId: 9, generation: 1 }] };
    });
    await host.core.reconcileHostPeers();
    expect(host.hostPeer).not.toHaveBeenCalled();
  });

  it("ends a hosted stream only once and swallows end errors", async () => {
    const { core, api } = setup({ host: true });
    api.live.end.mutate.mockRejectedValue(new Error("offline"));
    const first = core.endHostedStream(5);
    const second = core.endHostedStream(5);
    expect(second).toBe(first);
    await expect(first).resolves.toBeUndefined();
    expect(api.live.end.mutate).toHaveBeenCalledTimes(1);
    expect(api.live.end.mutate).toHaveBeenCalledWith({
      streamId: 41,
      generation: 5,
    });
  });
});

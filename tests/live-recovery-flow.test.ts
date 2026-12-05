import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  liveRelayNeedsRefresh,
  planLiveViewerRecovery,
  serializeLiveSessionDescription,
  withLiveOfferEpoch,
} from "../lib/live-ice";
import { shouldPreserveLiveParticipantReadiness } from "../lib/live-media-recovery";
import { terminateLiveTransportForError } from "../components/live-media-terminal";
import {
  createLiveMediaCore,
  createLiveMediaState,
} from "../components/live-media-core";
import { hostGenerationFromRestartSignal } from "../shared/live-generation-restart";

type Session = {
  generation: number;
  hostId: number;
  hostGeneration: number;
  signalCursor: number;
  ice: null;
};
type Signal = {
  id: number;
  fromId: number;
  toId: number;
  kind: string;
  fromGeneration: number;
  payload: string;
};
const replacement: Session = {
  generation: 8,
  hostId: 10,
  hostGeneration: 2,
  signalCursor: 100,
  ice: null,
};
const forbidden = { data: { code: "FORBIDDEN" } };

function deferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}
async function settle() {
  for (let i = 0; i < 16; i++) await Promise.resolve();
}

// Execute the real adapter closures, not a separately reimplemented recovery
// model. This deterministic host is synthetic: no React/native/network runtime.
function makeHarness(platform: "native" | "web", deferredRequests = false) {
  // The join/signal/recovery closures live in the shared session module now.
  // Both transports execute the same implementation, so the platform only picks
  // which adapter's wiring is exercised below.
  const source = readFileSync(
    new URL("../components/live-media-session.ts", import.meta.url),
    "utf8",
  );
  const ast = ts.createSourceFile(
    "live-media-session.ts",
    source,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TS,
  );
  const declarations = new Map<string, string>();
  let heartbeat = "";
  function visit(node: ts.Node) {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name))
      declarations.set(node.name.text, node.getText(ast));
    if (
      ts.isBinaryExpression(node) &&
      node.left.getText(ast) === "s.heartbeatTimer" &&
      ts.isCallExpression(node.right) &&
      node.right.expression.getText(ast) === "setInterval" &&
      ts.isArrowFunction(node.right.arguments[0])
    ) {
      heartbeat = node.right.arguments[0].getText(ast);
    }
    ts.forEachChild(node, visit);
  }
  visit(ast);
  const names = [
    "recoveryPromise",
    "restartViewer",
    "restartViewerRun",
    "poll",
    "signalIce",
    "handleSignal",
  ];
  for (const name of names)
    if (!declarations.has(name))
      throw new Error(`Missing actual closure: ${name}`);
  if (!heartbeat)
    throw new Error("Missing actual viewer heartbeat timer callback");
  const leaveGate = deferred<void>();
  const joinGate = deferred<Session>();
  const signalsGate = deferred<Signal[]>();
  const heartbeatGate = deferred<{ success: true }>();
  const relayGate = deferred<{ ice: null }>();
  const iceGate = deferred<{ success: true }>();
  const answerGate = deferred<{ type: "answer"; sdp: string }>();
  const events: string[] = [];
  const api = {
    live: {
      leave: {
        mutate: vi.fn(async ({ generation }: { generation: number }) => {
          events.push(`leave:${generation}`);
          if (generation === 7) await leaveGate.promise;
          return { success: true };
        }),
      },
      join: {
        mutate: vi.fn(() => {
          events.push("join");
          return joinGate.promise;
        }),
      },
      signals: {
        query: vi.fn(({ generation }: { generation: number }) => {
          events.push(`signals:${generation}`);
          return deferredRequests ? signalsGate.promise : Promise.resolve([]);
        }),
      },
      heartbeat: {
        mutate: vi.fn(({ generation }: { generation: number }) => {
          events.push(`heartbeat:${generation}`);
          return deferredRequests
            ? heartbeatGate.promise
            : Promise.resolve({ success: true });
        }),
      },
      relay: {
        query: vi.fn(({ generation }: { generation: number }) => {
          events.push(`relay:${generation}`);
          return relayGate.promise;
        }),
      },
      signal: {
        mutate: vi.fn((input: { kind: string; generation: number }) => {
          events.push(`${input.kind}:${input.generation}`);
          return input.kind === "ice"
            ? iceGate.promise
            : Promise.resolve({ success: true });
        }),
      },
    },
  };
  // The lifecycle functions (generation capture, relay refresh, terminal handling,
  // phase reporting) live in the shared core and run here for real; only the
  // adapter's own closures are lifted from the platform source.
  const s = createLiveMediaState<unknown>();
  Object.assign(s, {
    generation: 7,
    hostId: 10,
    hostGeneration: 2,
    cursor: 90,
    viewerMediaReady: true,
    relay: {
      iceServers: [],
      expiresAt: new Date(Date.now() + 300000).toISOString(),
    },
  });
  const peer = {
    pendingIce: [],
    remoteOfferEpoch: null,
    viewerGeneration: null,
    connection: {
      remoteDescription: null,
      localDescription: null,
      onicecandidate: null,
      ontrack: null,
      onconnectionstatechange: null,
      close: () => {},
      setConfiguration: () => {},
      setRemoteDescription: async () => {},
      createAnswer: () => answerGate.promise,
      setLocalDescription: async (value: unknown) => {
        peer.connection.localDescription = value as never;
      },
    },
  };
  const peersRef = { current: new Map<number, typeof peer>() };
  const core = createLiveMediaCore<typeof peer, unknown>({
    api: api as never,
    callbackRef: {
      current: {
        onMediaPhaseChange: (change) => events.push(`phase:${change.phase}`),
        onError: (message) => events.push(`terminal:${message}`),
      },
    },
    host: false,
    iceConfigurationFor: () => {
      events.push("applyRelay");
      return {};
    },
    peersRef,
    s,
    setStatus: (value) => events.push(`status:${value}`),
    streamId: 41,
  });
  core.bindPlatform({
    stopTransport: () => {},
    sendHostOffer: async () => {},
    hostPeer: async () => null,
  });
  const code = `(function() {
    const host = false, streamId = 41, ownedHostGeneration = null;
    const usesSfu = false;
    const MAX_VIEWER_REJOIN_ATTEMPTS = 2, VIEWER_REJOIN_BASE_DELAY_MS = 700;
    const remoteVideo = { srcObject: {} };
    const viewerPeer = (id) => { peersRef.current.set(id, peer); return peer; };
    const setStreamURL = () => {}, setStatus = (value) => events.push('status:' + value);
    const { applyRelayCredentials, captureGenerationRequest, closePeer, emitMediaPhase,
      generationRequestIsCurrent, reconcileHostPeers, refreshRelay, requireGeneration, terminate } = core;
    const report = (error) => { events.push('report'); core.report(error); };
    const addQueuedIce = async () => {};
    const receiveIce = async () => events.push('receiveIce');
    const parseDescriptionFields = (payload) => JSON.parse(payload);
    const platform = {
      showRemoteStream: () => {},
      toSessionDescription: (value) => Object.assign({}, value),
      toIceCandidate: (value) => value,
    };
    ${names.map((name) => `${name === "recoveryPromise" ? "let" : "const"} ${declarations.get(name)};`).join("\n")}
    const heartbeat = ${heartbeat};
    return { restartViewer, poll, heartbeat, refreshRelay, signalIce, handleSignal,
      cancel: () => { s.active = false; events.push('cancel'); },
      supersede: () => { s.generationOperation++; s.generation = 99; s.viewerRestarting = false; s.viewerGenerationUnavailable = false; },
      state: () => ({ active: s.active, terminal: s.terminal, viewerRestarting: s.viewerRestarting, viewerGenerationUnavailable: s.viewerGenerationUnavailable, generation: s.generation, cursor: s.cursor }) };
  })()`;
  const harness = vm.runInNewContext(
    ts.transpileModule(code, {
      compilerOptions: { target: ts.ScriptTarget.ES2022 },
    }).outputText,
    {
      api,
      events,
      answerGate,
      s,
      core,
      peer,
      peersRef,
      planLiveViewerRecovery,
      terminateLiveTransportForError,
      shouldPreserveLiveParticipantReadiness,
      liveRelayNeedsRefresh,
      serializeLiveSessionDescription,
      withLiveOfferEpoch,
      hostGenerationFromRestartSignal,
      setTimeout: (callback: () => void, delay: number) =>
        setTimeout(callback, delay),
      clearTimeout: (timer: ReturnType<typeof setTimeout>) =>
        clearTimeout(timer),
    },
  ) as {
    restartViewer: (
      hostId: number,
      hostGeneration: number | null,
    ) => Promise<void>;
    poll: () => Promise<void>;
    heartbeat: () => void;
    refreshRelay: (force?: boolean) => Promise<void>;
    signalIce: (hostId: number, candidate: object, epoch: number) => void;
    handleSignal: (signal: Signal) => Promise<void>;
    cancel: () => void;
    supersede: () => void;
    state: () => {
      active: boolean;
      terminal: boolean;
      viewerRestarting: boolean;
      viewerGenerationUnavailable: boolean;
      generation: number;
      cursor: number;
    };
  };
  return {
    harness,
    api,
    events,
    leaveGate,
    joinGate,
    signalsGate,
    heartbeatGate,
    relayGate,
    iceGate,
    answerGate,
  };
}

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
});

for (const platform of ["native", "web"] as const) {
  describe(`LIVE-03 ${platform} actual deferred adapter closures`, () => {
    it("suppresses poll, heartbeat, relay and ICE timer work throughout leave/rejoin", async () => {
      const h = makeHarness(platform);
      const recovery = h.harness.restartViewer(10, null);
      await h.harness.poll();
      h.harness.heartbeat();
      await h.harness.refreshRelay(true);
      h.harness.signalIce(10, { candidate: "synthetic-ice" }, 1);
      expect(h.api.live.join.mutate).not.toHaveBeenCalled();
      h.leaveGate.resolve();
      await settle();
      expect(h.api.live.join.mutate).toHaveBeenCalledTimes(1);
      await h.harness.poll();
      h.harness.heartbeat();
      await h.harness.refreshRelay(true);
      expect(h.api.live.signals.query).not.toHaveBeenCalled();
      expect(h.api.live.heartbeat.mutate).not.toHaveBeenCalled();
      expect(h.api.live.relay.query).not.toHaveBeenCalled();
      expect(h.api.live.signal.mutate).not.toHaveBeenCalled();
      h.joinGate.resolve(replacement);
      await recovery;
      await h.harness.poll();
      h.harness.heartbeat();
      await settle();
      expect(h.harness.state()).toMatchObject({
        active: true,
        generation: 8,
        viewerRestarting: false,
        cursor: 100,
      });
      expect(h.api.live.signals.query).toHaveBeenLastCalledWith({
        streamId: 41,
        generation: 8,
        afterId: 100,
      });
      expect(h.api.live.heartbeat.mutate).toHaveBeenLastCalledWith({
        streamId: 41,
        generation: 8,
      });
    });

    it.each(["before-adoption", "after-adoption"])(
      "ignores an in-flight poll denial %s without terminating legitimate recovery",
      async (timing) => {
        const h = makeHarness(platform, true);
        const poll = h.harness.poll();
        await settle();
        const recovery = h.harness.restartViewer(10, null);
        h.leaveGate.resolve();
        await settle();
        if (timing === "after-adoption") {
          h.joinGate.resolve(replacement);
          await recovery;
        }
        h.signalsGate.reject(forbidden);
        await poll;
        if (timing === "before-adoption") {
          h.joinGate.resolve(replacement);
          await recovery;
        }
        expect(h.harness.state()).toMatchObject({
          active: true,
          terminal: false,
          generation: 8,
        });
        expect(h.events).not.toContain("report");
        expect(
          h.api.live.leave.mutate.mock.calls.map(([input]) => input.generation),
        ).toEqual([7]);
      },
    );

    it("discards old poll results rather than applying signals or overwriting the replacement cursor", async () => {
      const h = makeHarness(platform, true);
      const poll = h.harness.poll();
      await settle();
      const recovery = h.harness.restartViewer(10, null);
      h.leaveGate.resolve();
      await settle();
      h.joinGate.resolve(replacement);
      await recovery;
      h.signalsGate.resolve([
        {
          id: 500,
          fromId: 10,
          toId: 20,
          kind: "ice",
          fromGeneration: 2,
          payload: "{}",
        },
      ]);
      await poll;
      expect(h.harness.state().cursor).toBe(100);
      expect(h.events).not.toContain("receiveIce");
      expect(h.harness.state().active).toBe(true);
    });

    it("fences in-flight heartbeat, relay and ICE errors after new generation adoption", async () => {
      const h = makeHarness(platform, true);
      h.harness.heartbeat();
      const relay = h.harness.refreshRelay(true);
      h.harness.signalIce(10, { candidate: "synthetic-ice" }, 1);
      const recovery = h.harness.restartViewer(10, null);
      h.leaveGate.resolve();
      await settle();
      h.joinGate.resolve(replacement);
      await recovery;
      h.heartbeatGate.reject(forbidden);
      h.relayGate.reject(forbidden);
      h.iceGate.reject(forbidden);
      await relay;
      await settle();
      expect(h.harness.state()).toMatchObject({ active: true, generation: 8 });
      expect(h.events).not.toContain("report");
    });

    it("discards a superseded relay success without applying old credentials", async () => {
      const h = makeHarness(platform, true);
      const relay = h.harness.refreshRelay(true);
      const recovery = h.harness.restartViewer(10, null);
      h.leaveGate.resolve();
      await settle();
      h.joinGate.resolve(replacement);
      await recovery;
      expect(h.events.filter((event) => event === "applyRelay")).toHaveLength(
        1,
      );
      h.relayGate.resolve({ ice: null });
      await relay;
      expect(h.events.filter((event) => event === "applyRelay")).toHaveLength(
        1,
      );
    });

    it.each(["unmount", "background"])(
      "releases the exact late joined generation after %s cancellation",
      async () => {
        const h = makeHarness(platform);
        const recovery = h.harness.restartViewer(10, null);
        h.leaveGate.resolve();
        await settle();
        h.harness.cancel();
        h.joinGate.resolve(replacement);
        await recovery;
        expect(h.harness.state()).toMatchObject({
          active: false,
          generation: 7,
        });
        expect(
          h.api.live.leave.mutate.mock.calls.map(([input]) => input.generation),
        ).toEqual([7, 8]);
        expect(h.events).not.toContain("phase:admitted");
      },
    );

    it("does not dispatch a replacement join after cancellation while leave is pending", async () => {
      const h = makeHarness(platform);
      const recovery = h.harness.restartViewer(10, null);
      h.harness.cancel();
      h.leaveGate.resolve();
      await recovery;
      expect(h.api.live.join.mutate).not.toHaveBeenCalled();
    });

    it("never releases the mutable replacement generation when a late join loses operation ownership", async () => {
      const h = makeHarness(platform);
      const recovery = h.harness.restartViewer(10, null);
      h.leaveGate.resolve();
      await settle();
      h.harness.supersede();
      h.joinGate.resolve(replacement);
      await recovery;
      expect(h.harness.state()).toMatchObject({ active: true, generation: 99 });
      expect(
        h.api.live.leave.mutate.mock.calls.map(([input]) => input.generation),
      ).toEqual([7, 8]);
    });

    it("does not create a retry timer from a cancelled join rejection", async () => {
      vi.useFakeTimers();
      const h = makeHarness(platform);
      const recovery = h.harness.restartViewer(10, null);
      h.leaveGate.resolve();
      await settle();
      h.harness.cancel();
      h.joinGate.reject(new Error("synthetic disconnect"));
      await recovery;
      expect(vi.getTimerCount()).toBe(0);
    });

    it("keeps timer requests suspended in the bounded retry gap after join fails", async () => {
      vi.useFakeTimers();
      const h = makeHarness(platform);
      const recovery = h.harness.restartViewer(10, null);
      h.leaveGate.resolve();
      await settle();
      h.joinGate.reject(new Error("synthetic disconnect"));
      await recovery;
      expect(h.harness.state()).toMatchObject({
        active: true,
        viewerRestarting: false,
        viewerGenerationUnavailable: true,
      });
      expect(vi.getTimerCount()).toBe(1);
      await h.harness.poll();
      h.harness.heartbeat();
      await h.harness.refreshRelay(true);
      expect(h.api.live.signals.query).not.toHaveBeenCalled();
      expect(h.api.live.heartbeat.mutate).not.toHaveBeenCalled();
      expect(h.api.live.relay.query).not.toHaveBeenCalled();
    });

    it("does not send a late answer using the new generation after recovery supersedes createAnswer", async () => {
      const h = makeHarness(platform);
      h.harness.refreshRelay = async () => {};
      // Settle the real refresh closure before createAnswer reaches its gate.
      h.relayGate.resolve({ ice: null });
      const signal = h.harness.handleSignal({
        id: 91,
        fromId: 10,
        toId: 20,
        kind: "offer",
        fromGeneration: 2,
        payload: JSON.stringify({
          type: "offer",
          sdp: "synthetic",
          liveOfferEpoch: 1,
        }),
      });
      await settle();
      const recovery = h.harness.restartViewer(10, null);
      h.leaveGate.resolve();
      await settle();
      h.joinGate.resolve(replacement);
      await recovery;
      h.answerGate.resolve({ type: "answer", sdp: "synthetic" });
      await signal;
      expect(h.api.live.signal.mutate).not.toHaveBeenCalled();
      expect(h.harness.state().generation).toBe(8);
    });

    it("still terminates on a current-generation authority denial; stale fencing is not an authorization bypass", async () => {
      const h = makeHarness(platform, true);
      const poll = h.harness.poll();
      await settle();
      h.signalsGate.reject(forbidden);
      await poll;
      expect(h.harness.state()).toMatchObject({
        active: false,
        terminal: true,
        generation: 7,
      });
      const heartbeat = makeHarness(platform, true);
      heartbeat.harness.heartbeat();
      heartbeat.heartbeatGate.reject(forbidden);
      await settle();
      expect(heartbeat.harness.state().terminal).toBe(true);
    });
  });
}

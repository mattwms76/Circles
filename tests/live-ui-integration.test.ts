import { describe, expect, it, vi } from "vitest";
import { createActorBoundLiveApi } from "../lib/live-actor-api";
import { assertLiveSfuAdmission } from "../lib/live-sfu-admission";
import { createLiveAudioSessionCoordinator } from "../lib/live-audio-session";
import type { LiveApi } from "../components/live-media-shared";
import { liveScheduledStartInput } from "../shared/live-scheduling";

const credentials = {
  url: "ws://127.0.0.1:7880",
  token: "synthetic",
  room: "circles-live-7-g2",
  identity: "circles-viewer-7-3-4",
  hostIdentity: "circles-host-7-1-2",
  expiresAt: "2030-01-01T00:00:00Z",
};
const expected = {
  streamId: 7,
  actorId: 3,
  generation: 4,
  hostId: 1,
  hostGeneration: 2,
  host: false,
};

describe("live client integration contracts (no provider or native proof)", () => {
  it("accepts exact generation identity and rejects old room, actor, role and generation", () => {
    expect(() => assertLiveSfuAdmission(credentials, expected)).not.toThrow();
    for (const patch of [
      { room: "circles-live-7-g1" },
      { identity: "circles-viewer-7-3-3" },
      { identity: "circles-viewer-7-9-4" },
      { identity: "circles-host-7-3-4" },
      { hostIdentity: "circles-host-7-1-1" },
      { identity: "circles-user-3" },
    ])
      expect(() =>
        assertLiveSfuAdmission({ ...credentials, ...patch }, expected),
      ).toThrow("admission");
  });
  it("rejects a host capability not matching its exact host identity", () => {
    expect(() =>
      assertLiveSfuAdmission(
        { ...credentials, identity: credentials.hostIdentity },
        { ...expected, actorId: 1, generation: 2, host: true },
      ),
    ).not.toThrow();
    expect(() =>
      assertLiveSfuAdmission(credentials, { ...expected, host: true }),
    ).toThrow();
  });
  it("preserves exact selected schedule identity and cannot start it in another audience", () => {
    const schedule = {
      id: 8,
      title: "Own plan",
      circleId: 9,
      startsAt: "2030-01-01T00:00:00Z",
    };
    expect(liveScheduledStartInput(schedule, { circleId: 9 })).toEqual({
      title: "Own plan",
      circleId: 9,
      scheduledStreamId: 8,
    });
    expect(() =>
      liveScheduledStartInput(schedule, { circleId: null }),
    ).toThrow();
  });
  it("injects actor affinity and suppresses late responses and cleanup after credential change", async () => {
    let admitted = true;
    let settle!: (value: unknown) => void;
    const join = vi.fn(
      () =>
        new Promise((resolve) => {
          settle = resolve;
        }),
    );
    const leave = vi.fn(async () => ({ success: true }));
    const api = createActorBoundLiveApi(
      {
        live: { join: { mutate: join }, leave: { mutate: leave } },
      } as unknown as LiveApi,
      { id: 3, credentialGeneration: 12 },
      (generation) => admitted && generation === 12,
    );
    const pending = api.live.join.mutate({ streamId: 7 });
    expect(join).toHaveBeenCalledWith({ streamId: 7, viewerScope: 3 });
    admitted = false;
    settle({ generation: 4 });
    await expect(pending).rejects.toThrow("credentials changed");
    await expect(
      api.live.leave.mutate({ streamId: 7, generation: 4 }),
    ).rejects.toThrow();
    expect(leave).not.toHaveBeenCalled();
  });
  it("denies guest transport without dispatching", async () => {
    const join = vi.fn();
    const api = createActorBoundLiveApi(
      { live: { join: { mutate: join } } } as unknown as LiveApi,
      { id: null, credentialGeneration: 1 },
      () => true,
    );
    await expect(api.live.join.mutate({ streamId: 7 })).rejects.toThrow();
    expect(join).not.toHaveBeenCalled();
  });
  it("old audio cleanup cannot stop a replacement lease and release is idempotent", async () => {
    const runtime = {
      startAudioSession: vi.fn(async () => {}),
      stopAudioSession: vi.fn(async () => {}),
    };
    const coordinator = createLiveAudioSessionCoordinator();
    const old = await coordinator.acquire(runtime);
    const next = await coordinator.acquire(runtime);
    await old();
    await old();
    expect(runtime.startAudioSession).toHaveBeenCalledTimes(1);
    expect(runtime.stopAudioSession).not.toHaveBeenCalled();
    await next();
    expect(runtime.stopAudioSession).toHaveBeenCalledTimes(1);
  });
  it("a late audio start still yields an owned cleanup lease and failed start can retry", async () => {
    let complete!: () => void;
    const runtime = {
      startAudioSession: vi.fn(
        () =>
          new Promise<void>((resolve) => {
            complete = resolve;
          }),
      ),
      stopAudioSession: vi.fn(async () => {}),
    };
    const coordinator = createLiveAudioSessionCoordinator();
    const pending = coordinator.acquire(runtime);
    await Promise.resolve();
    complete();
    const release = await pending;
    await release();
    expect(runtime.stopAudioSession).toHaveBeenCalledTimes(1);
    runtime.startAudioSession.mockRejectedValueOnce(new Error("synthetic"));
    await expect(coordinator.acquire(runtime)).rejects.toThrow("synthetic");
    runtime.startAudioSession.mockResolvedValueOnce();
    await (
      await coordinator.acquire(runtime)
    )();
    expect(runtime.stopAudioSession).toHaveBeenCalledTimes(2);
  });
});

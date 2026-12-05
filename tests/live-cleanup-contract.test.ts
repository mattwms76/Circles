import { describe, expect, it } from "vitest";
import {
  liveScheduleScopeInput,
  liveScheduledStartInput,
  LIVE_SCHEDULE_MIN_AHEAD_MS,
  LIVE_SCHEDULE_MAX_AHEAD_MS,
} from "../shared/live-scheduling";
import {
  liveProviderIdentity,
  parseLiveProviderIdentity,
} from "../shared/live-provider-identity";
import {
  liveKitRoomName,
  parseLiveKitRoomGeneration,
} from "../server/livekit-config";
import { liveMaintenanceJobs } from "../server/live-maintenance";
import {
  liveCleanupRetryDelay,
  drainLiveCleanup,
} from "../server/live-cleanup";
import { defaultMaintenanceJobs } from "../server/maintenance-scheduler";

/** Pure source contracts; no provider/native, database or authentication proof. */
describe("live cleanup and scheduling source contracts", () => {
  it("encodes immutable role/stream/user/generation and rejects non-canonical identities", () => {
    const participant = {
      streamId: 71,
      userId: 20,
      generation: 12,
      role: "viewer" as const,
    };
    expect(
      parseLiveProviderIdentity(liveProviderIdentity(participant)),
    ).toEqual(participant);
    expect(liveKitRoomName(71, 3)).toBe("circles-live-71-g3");
    expect(parseLiveKitRoomGeneration("circles-live-71-g3")).toBe(3);
    for (const identity of [
      "circles-user-20",
      "circles-viewer-71-20-0",
      "circles-viewer-071-20-1",
      "circles-host-71-20-01",
      "circles-viewer-71-20-2147483648",
    ])
      expect(parseLiveProviderIdentity(identity)).toBeNull();
  });
  it("keeps existing own schedule/create scope contracts and refuses scope changes", () => {
    const schedule = {
      id: 3,
      title: "A circle moment",
      startsAt: new Date().toISOString(),
      circleId: 9,
    };
    expect(liveScheduledStartInput(schedule, { circleId: 9 })).toEqual({
      title: schedule.title,
      circleId: 9,
      scheduledStreamId: schedule.id,
    });
    expect(() => liveScheduledStartInput(schedule, { circleId: null })).toThrow(
      "scope changed",
    );
    expect(() => liveScheduledStartInput(schedule, { circleId: 10 })).toThrow(
      "scope changed",
    );
    expect(liveScheduleScopeInput({ circleId: null })).toEqual({});
    expect(() => liveScheduleScopeInput({ circleId: 0 })).toThrow();
    expect(LIVE_SCHEDULE_MIN_AHEAD_MS).toBe(300_000);
    expect(LIVE_SCHEDULE_MAX_AHEAD_MS).toBe(2_592_000_000);
  });
  it("exports independent live workers without gating on storage deletion or replacing existing jobs", () => {
    const jobs = liveMaintenanceJobs();
    expect(jobs.map((job) => job.name)).toEqual([
      "liveExpiry",
      "liveReconciliation",
      "liveCleanup",
    ]);
    expect(
      jobs.every((job) => !job.requiresDeletion && job.intervalMs === 15_000),
    ).toBe(true);
    const registry = defaultMaintenanceJobs({});
    expect(registry.slice(0, 3).map((job) => job.name)).toEqual([
      "authLifecycle",
      "mediaDeletion",
      "uploadReclamation",
    ]);
    expect(registry.slice(-3).map((job) => job.name)).toEqual(
      jobs.map((job) => job.name),
    );
  });
  it("caps persistent retry and rejects malformed worker selectors before I/O", async () => {
    expect(liveCleanupRetryDelay(1)).toBe(5_000);
    expect(liveCleanupRetryDelay(2)).toBe(10_000);
    expect(liveCleanupRetryDelay(2_147_483_647)).toBe(3_600_000);
    await expect(
      drainLiveCleanup({} as never, { limit: Number.NaN }),
    ).rejects.toThrow("bound");
    await expect(
      drainLiveCleanup({} as never, { streamId: 0 }),
    ).rejects.toThrow("bound");
    await expect(
      drainLiveCleanup({} as never, { configuration: null }),
    ).resolves.toEqual({ confirmed: 0, retried: 0, unavailable: 1 });
  });
});

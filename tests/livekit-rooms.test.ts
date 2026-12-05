import { afterEach, describe, expect, it, vi } from "vitest";
import { loadLiveKitConfiguration } from "../server/livekit-config";
import { liveProviderIdentity } from "../shared/live-provider-identity";
import {
  closeLiveKitRoom,
  executeLiveKitCleanup,
  forgetLiveKitRoomReconciliation,
  isLiveKitParticipantConnected,
  LIVEKIT_RECONCILE_INTERVAL_MS,
  liveKitIdentitiesToRemove,
  reconcileLiveKitRoom,
  removeLiveKitParticipant,
  setLiveKitRoomServiceFactory,
  shouldReconcileLiveKitRoom,
  type LiveKitRoomService,
  type LiveKitRoomServiceFactory,
} from "../server/livekit-rooms";

const config = loadLiveKitConfiguration({
  LIVEKIT_URL: "ws://127.0.0.1:7880",
  LIVEKIT_API_KEY: "devkey",
  LIVEKIT_API_SECRET: "secret",
})!;
const target = {
  streamId: 12,
  userId: 2,
  generation: 5,
  role: "viewer" as const,
  hostGeneration: 3,
};
function participant(
  userId: number,
  generation: number,
  role: "host" | "viewer" = "viewer",
) {
  return {
    identity: liveProviderIdentity({ streamId: 12, userId, generation, role }),
    attributes: {
      "circles.generation": String(generation),
      "circles.role": role,
    },
  };
}
const notFound = () =>
  Object.assign(new Error("room not found"), {
    status: 404,
    code: "not_found",
  });
let previous: LiveKitRoomServiceFactory | null = null;
function useService(service: Partial<LiveKitRoomService>) {
  const fake = {
    deleteRoom: vi.fn(async () => undefined),
    getParticipant: vi.fn(async () => participant(2, 5)),
    listParticipants: vi.fn(async () => []),
    removeParticipant: vi.fn(async () => undefined),
    ...service,
  } as unknown as LiveKitRoomService & Record<string, ReturnType<typeof vi.fn>>;
  if (previous) setLiveKitRoomServiceFactory(previous);
  previous = setLiveKitRoomServiceFactory(() => fake);
  return fake;
}
afterEach(() => {
  if (previous) setLiveKitRoomServiceFactory(previous);
  previous = null;
  forgetLiveKitRoomReconciliation();
  vi.restoreAllMocks();
});

describe("LiveKit generation room authority", () => {
  const authority = {
    streamId: 12,
    hostId: 1,
    hostGeneration: 3,
    viewers: new Map([
      [2, 5],
      [4, 1],
    ]),
  };
  it("removes exact unknown, unauthorized, replaced, malformed and legacy identities", () => {
    expect(
      liveKitIdentitiesToRemove(
        [
          participant(1, 3, "host"),
          participant(1, 2, "host"),
          participant(2, 5),
          participant(2, 6),
          participant(4, 1),
          participant(9, 1),
          { identity: participant(2, 5).identity, attributes: {} },
          {
            identity: "circles-user-2",
            attributes: { "circles.generation": "5" },
          },
          { identity: "egress-recorder" },
        ],
        authority,
      ),
    ).toEqual([
      "circles-host-12-1-2",
      "circles-viewer-12-2-6",
      "circles-viewer-12-9-1",
      "circles-viewer-12-2-5",
      "circles-user-2",
      "egress-recorder",
    ]);
  });
  it("reconciles attempted targets through RoomService and tolerates failures", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const service = useService({
      listParticipants: vi.fn(async () => [
        participant(1, 3, "host"),
        participant(9, 1),
        participant(4, 2),
      ]) as never,
      removeParticipant: vi.fn(async (_room: string, id: string) => {
        if (id === "circles-viewer-12-4-2") throw new Error("boom");
      }) as never,
    });
    expect(await reconcileLiveKitRoom(config, 12, authority)).toEqual([
      "circles-viewer-12-9-1",
      "circles-viewer-12-4-2",
    ]);
    expect(service.listParticipants).toHaveBeenCalledWith("circles-live-12-g3");
    expect(service.removeParticipant).toHaveBeenCalledWith(
      "circles-live-12-g3",
      "circles-viewer-12-9-1",
    );
    useService({
      listParticipants: vi.fn(async () => {
        throw notFound();
      }) as never,
    });
    expect(await reconcileLiveKitRoom(config, 12, authority)).toEqual([]);
  });
  it("strict worker reports failure, wrappers never misclassify committed DB lifecycle, and logs omit secrets", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const failing = vi.fn(async () => {
      throw new Error(`unreachable ${config.apiSecret}`);
    });
    const service = useService({
      deleteRoom: failing as never,
      removeParticipant: failing as never,
    });
    await expect(
      executeLiveKitCleanup(config, {
        room: "circles-live-12-g3",
        identity: null,
      }),
    ).rejects.toThrow("unavailable");
    await expect(closeLiveKitRoom(config, 3)).resolves.toBeUndefined();
    await expect(
      removeLiveKitParticipant(config, target),
    ).resolves.toBeUndefined();
    expect(service.removeParticipant).toHaveBeenCalledWith(
      "circles-live-12-g3",
      "circles-viewer-12-2-5",
    );
    for (const call of warn.mock.calls)
      expect(call.join(" ")).not.toContain(config.apiSecret);
    useService({
      deleteRoom: vi.fn(async () => {
        throw notFound();
      }) as never,
    });
    await expect(
      executeLiveKitCleanup(config, {
        room: "circles-live-12-g3",
        identity: null,
      }),
    ).resolves.toBeUndefined();
  });
  it("checks exact session presence and treats provider outage as connected", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const service = useService({});
    expect(await isLiveKitParticipantConnected(config, target)).toBe(true);
    expect(service.getParticipant).toHaveBeenCalledWith(
      "circles-live-12-g3",
      "circles-viewer-12-2-5",
    );
    useService({
      getParticipant: vi.fn(async () => {
        throw notFound();
      }) as never,
    });
    expect(await isLiveKitParticipantConnected(config, target)).toBe(false);
    useService({
      getParticipant: vi.fn(async () => {
        throw new Error("timeout");
      }) as never,
    });
    expect(await isLiveKitParticipantConnected(config, target)).toBe(true);
  });
  it("throttles heartbeat reconciliation per room", () => {
    expect(shouldReconcileLiveKitRoom(1, 1000)).toBe(true);
    expect(shouldReconcileLiveKitRoom(1, 2000)).toBe(false);
    expect(shouldReconcileLiveKitRoom(2, 2000)).toBe(true);
    expect(
      shouldReconcileLiveKitRoom(1, 1000 + LIVEKIT_RECONCILE_INTERVAL_MS),
    ).toBe(true);
    forgetLiveKitRoomReconciliation(1);
    expect(
      shouldReconcileLiveKitRoom(1, 1001 + LIVEKIT_RECONCILE_INTERVAL_MS),
    ).toBe(true);
  });
});

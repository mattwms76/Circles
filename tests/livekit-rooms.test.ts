import { afterEach, describe, expect, it, vi } from "vitest";
import { loadLiveKitConfiguration } from "../server/livekit-config";
import {
  closeLiveKitRoom,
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

function participant(
  identity: string,
  generation?: number,
): { identity: string; attributes: Record<string, string> } {
  return {
    identity,
    attributes:
      generation === undefined
        ? {}
        : { "circles.generation": String(generation) },
  };
}

function notFound() {
  return Object.assign(new Error("room not found"), {
    status: 404,
    code: "not_found",
  });
}

let previous: LiveKitRoomServiceFactory | null = null;
function useService(service: Partial<LiveKitRoomService>) {
  const fake = {
    deleteRoom: vi.fn(async () => undefined),
    getParticipant: vi.fn(async () => participant("circles-user-1", 1)),
    listParticipants: vi.fn(async () => []),
    removeParticipant: vi.fn(async () => undefined),
    ...service,
  } as unknown as LiveKitRoomService & Record<string, ReturnType<typeof vi.fn>>;
  previous = setLiveKitRoomServiceFactory(() => fake);
  return fake;
}

afterEach(() => {
  if (previous) setLiveKitRoomServiceFactory(previous);
  previous = null;
  forgetLiveKitRoomReconciliation();
  vi.restoreAllMocks();
});

describe("LiveKit room authority", () => {
  const authority = {
    hostId: 1,
    hostGeneration: 3,
    viewers: new Map([
      [2, 5],
      [4, 1],
    ]),
  };

  it("keeps an active co-host and removes a replaced co-host session", () => {
    expect(
      liveKitIdentitiesToRemove(
        [
          participant("circles-user-1", 3),
          participant("circles-user-8", 4),
          participant("circles-user-8", 2),
        ],
        { ...authority, cohosts: new Map([[8, 4]]) },
      ),
    ).toEqual(["circles-user-8"]);
  });

  it("removes a co-host whose seat ended even when they remain an authorized viewer", () => {
    expect(
      liveKitIdentitiesToRemove(
        [
          {
            identity: "circles-user-8",
            attributes: {
              "circles.role": "cohost",
              "circles.generation": "5",
            },
          },
        ],
        {
          ...authority,
          viewers: new Map([[8, 5]]),
          cohosts: new Map(),
        },
      ),
    ).toEqual(["circles-user-8"]);
  });

  it("removes unknown, unauthorized and replaced identities only", () => {
    expect(
      liveKitIdentitiesToRemove(
        [
          participant("circles-user-1", 3), // current host
          participant("circles-user-1", 2), // replaced host tab
          participant("circles-user-2", 5), // current viewer
          participant("circles-user-2", 6), // newer join racing the snapshot
          participant("circles-user-4", 0), // replaced viewer
          participant("circles-user-9", 1), // left, blocked or removed
          participant("circles-user-2"), // no generation attribute
          participant("egress-recorder", 1), // identity Circles did not mint
        ],
        authority,
      ),
    ).toEqual([
      "circles-user-1",
      "circles-user-4",
      "circles-user-9",
      "circles-user-2",
      "egress-recorder",
    ]);
  });

  it("reconciles a room through RoomService and tolerates failures", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const service = useService({
      listParticipants: vi.fn(async () => [
        participant("circles-user-1", 3),
        participant("circles-user-9", 1),
        participant("circles-user-4", 0),
      ]) as never,
      removeParticipant: vi.fn(async (_room: string, identity: string) => {
        if (identity === "circles-user-4") throw new Error("boom");
      }) as never,
    });
    await expect(reconcileLiveKitRoom(config, 12, authority)).resolves.toEqual([
      "circles-user-9",
      "circles-user-4",
    ]);
    expect(service.listParticipants).toHaveBeenCalledWith("circles-live-12");
    expect(service.removeParticipant).toHaveBeenCalledWith(
      "circles-live-12",
      "circles-user-9",
    );

    useService({
      listParticipants: vi.fn(async () => {
        throw notFound();
      }) as never,
    });
    await expect(reconcileLiveKitRoom(config, 12, authority)).resolves.toEqual(
      [],
    );
  });

  it("never lets an SFU outage fail the database lifecycle", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const failing = vi.fn(async () => {
      throw new Error(`unreachable ${config.apiSecret}`);
    });
    const service = useService({
      deleteRoom: failing as never,
      removeParticipant: failing as never,
    });
    await expect(closeLiveKitRoom(config, 3)).resolves.toBeUndefined();
    await expect(
      removeLiveKitParticipant(config, 3, 2),
    ).resolves.toBeUndefined();
    expect(service.deleteRoom).toHaveBeenCalledWith("circles-live-3");
    expect(service.removeParticipant).toHaveBeenCalledWith(
      "circles-live-3",
      "circles-user-2",
    );
    for (const call of warn.mock.calls) {
      expect(call.join(" ")).not.toContain(config.apiSecret);
    }
  });

  it("reports presence, treating an unreachable SFU as still connected", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    useService({});
    await expect(isLiveKitParticipantConnected(config, 3, 1)).resolves.toBe(
      true,
    );
    useService({
      getParticipant: vi.fn(async () => {
        throw notFound();
      }) as never,
    });
    await expect(isLiveKitParticipantConnected(config, 3, 1)).resolves.toBe(
      false,
    );
    useService({
      getParticipant: vi.fn(async () => {
        throw new Error("timeout");
      }) as never,
    });
    await expect(isLiveKitParticipantConnected(config, 3, 1)).resolves.toBe(
      true,
    );
  });

  it("throttles heartbeat-driven reconciliation per room", () => {
    expect(shouldReconcileLiveKitRoom(1, 1_000)).toBe(true);
    expect(shouldReconcileLiveKitRoom(1, 2_000)).toBe(false);
    expect(shouldReconcileLiveKitRoom(2, 2_000)).toBe(true);
    expect(
      shouldReconcileLiveKitRoom(1, 1_000 + LIVEKIT_RECONCILE_INTERVAL_MS),
    ).toBe(true);
    forgetLiveKitRoomReconciliation(1);
    expect(
      shouldReconcileLiveKitRoom(1, 1_001 + LIVEKIT_RECONCILE_INTERVAL_MS),
    ).toBe(true);
  });
});

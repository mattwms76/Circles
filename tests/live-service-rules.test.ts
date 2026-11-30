import { describe, expect, it } from "vitest";
import type { Stream } from "../drizzle/live-schema";
import * as rules from "../server/live-service-rules";
import * as service from "../server/live-service";
import * as locks from "../server/live-service-locks";
import { HOST_LEASE_MS, VIEWER_LEASE_MS } from "../server/live-limits";

const now = 1_800_000_000_000;

describe("pure live service rules", () => {
  it("preserves every extracted runtime export at the service entry point", () => {
    for (const [name, rule] of Object.entries(rules)) {
      expect((service as Record<string, unknown>)[name], name).toBe(rule);
    }
  });

  it("expires leases at the exact boundary and rejects departed viewers", () => {
    expect(rules.hasActiveHostLease(new Date(now - HOST_LEASE_MS), now)).toBe(
      false,
    );
    expect(
      rules.hasActiveHostLease(new Date(now - HOST_LEASE_MS + 1), now),
    ).toBe(true);
    expect(rules.hasActiveHostLease(new Date(NaN), now)).toBe(false);
    expect(rules.hasActiveHostLease(null, now)).toBe(false);
    const viewer = {
      leftAt: null,
      lastSeenAt: new Date(now - VIEWER_LEASE_MS + 1),
    };
    expect(rules.hasActiveViewerLease(viewer, now)).toBe(true);
    expect(
      rules.hasActiveViewerLease({ ...viewer, leftAt: new Date(now) }, now),
    ).toBe(false);
    expect(
      rules.hasActiveViewerLease(
        { ...viewer, lastSeenAt: new Date(now - VIEWER_LEASE_MS) },
        now,
      ),
    ).toBe(false);
  });

  it("exposes readiness only for a valid ready timestamp and current live lease", () => {
    // These rules only inspect these three fields; no database fixture is needed.
    const stream = {
      status: "live",
      readyAt: new Date(now - 10),
      lastHeartbeatAt: new Date(now),
    } as Stream;
    expect(locks.liveAvailability(stream, now)).toEqual({
      liveReady: true,
      liveExpiresAt: new Date(now + HOST_LEASE_MS).toISOString(),
    });
    for (const changed of [
      { readyAt: null },
      { readyAt: new Date(NaN) },
      { status: "ended" as const },
      { lastHeartbeatAt: new Date(now - HOST_LEASE_MS) },
    ]) {
      expect(locks.liveAvailability({ ...stream, ...changed }, now)).toEqual({
        liveReady: false,
        liveExpiresAt: null,
      });
    }
  });
});

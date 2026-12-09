import { TRPCError } from "@trpc/server";
import { getTableName } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { circleInviteTokens } from "../drizzle/circle-invite-tokens-schema";
import { circles, memberships } from "../drizzle/schema";
import {
  redeemCircleInvite,
  resetCircleInviteSchemaProbe,
} from "../server/circle-invites";

const harness = vi.hoisted(() => ({
  useCount: 0,
  role: null as string | null,
  join: vi.fn(),
}));

vi.mock("../server/db", () => ({
  getDb: async () => harnessDb(),
}));

vi.mock("../server/social-circles-membership", () => ({
  joinCircle: (...args: unknown[]) => harness.join(...args),
}));

vi.mock("../server/age-space", () => ({
  assertCircleInViewerSpace: async () => {},
  assertContentInViewerSpace: async () => {},
  assertUserVisibleToViewer: async () => {},
  isTakenDown: () => false,
  notTakenDownSql: () => ({}),
  viewerCanSeeUserSql: () => ({}),
}));

function rowsFor(table: Parameters<typeof getTableName>[0]) {
  const name = getTableName(table);
  if (name === getTableName(circleInviteTokens)) {
    return [
      {
        id: 4,
        circleId: 9,
        code: "abcdefghijkl",
        maxUses: 1,
        useCount: harness.useCount,
        expiresAt: new Date(Date.now() + 60_000),
      },
    ];
  }
  if (name === getTableName(circles)) {
    return [{ id: 9, space: "adult" }];
  }
  if (name === getTableName(memberships)) {
    return harness.role ? [{ role: harness.role }] : [];
  }
  return [];
}

function query(rows: unknown[]) {
  const builder = {
    from() {
      return builder;
    },
    where() {
      return builder;
    },
    limit() {
      return builder;
    },
    for() {
      return Promise.resolve(rows);
    },
    then(resolve: (value: unknown) => void, reject?: (error: unknown) => void) {
      return Promise.resolve(rows).then(resolve, reject);
    },
  };
  return builder;
}

function harnessDb() {
  return {
    execute: async () => ({ rows: [{ ready: true }] }),
    select() {
      let table: Parameters<typeof getTableName>[0] = circleInviteTokens;
      const builder = query([]);
      const originalFrom = builder.from.bind(builder);
      builder.from = (next?: Parameters<typeof getTableName>[0]) => {
        if (next) table = next;
        originalFrom();
        return builder;
      };
      builder.limit = () => query(rowsFor(table));
      builder.for = () => Promise.resolve(rowsFor(table));
      return builder;
    },
    update() {
      return {
        set(values: { useCount: number | object }) {
          return {
            where: async () => {
              if (typeof values.useCount === "number") {
                harness.useCount = values.useCount;
              } else {
                harness.useCount = Math.max(0, harness.useCount - 1);
              }
            },
          };
        },
      };
    },
    transaction(run: (tx: unknown) => Promise<unknown>) {
      return run(this);
    },
  };
}

describe("circle invite redemption", () => {
  beforeEach(() => {
    harness.useCount = 0;
    harness.role = null;
    harness.join.mockReset();
    resetCircleInviteSchemaProbe();
  });

  it("does not spend a use when the person is already a member", async () => {
    harness.role = "member";
    await expect(redeemCircleInvite(7, "abcdefghijkl")).resolves.toEqual({
      circleId: 9,
      joined: true,
      pending: false,
    });
    expect(harness.useCount).toBe(0);
    expect(harness.join).not.toHaveBeenCalled();
  });

  it("reserves one use when the join succeeds", async () => {
    harness.join.mockResolvedValue({ role: "member" });
    await expect(redeemCircleInvite(7, "abcdefghijkl")).resolves.toEqual({
      circleId: 9,
      joined: true,
      pending: false,
    });
    expect(harness.useCount).toBe(1);
  });

  it("returns the reserved use when the join is rejected", async () => {
    harness.join.mockRejectedValue(
      new TRPCError({ code: "FORBIDDEN", message: "removed" }),
    );
    await expect(redeemCircleInvite(7, "abcdefghijkl")).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    expect(harness.useCount).toBe(0);
  });
});

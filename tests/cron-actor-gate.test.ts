import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import type { TrpcContext } from "../server/_core/context";
import { socialRouter } from "../server/social-router";

vi.mock("../server/db", () => ({
  getDb: async () => {
    throw new Error("db unavailable in this test");
  },
}));

const baseContext = {
  req: {} as TrpcContext["req"],
  res: {} as TrpcContext["res"],
};

const cronUser = {
  id: -1,
  openId: "cron_task_abc",
  name: "Scheduled Task",
  email: null,
  loginMethod: null,
  role: "user" as const,
  createdAt: new Date(),
  updatedAt: new Date(),
  operatorVerified: false,
  lastSignedIn: new Date(),
  taskUid: "task-1",
  isCron: true,
};

describe("cron sessions cannot act as users through tRPC", () => {
  it("a cron session is rejected as unauthenticated on a protected procedure", async () => {
    const ctx: TrpcContext = { user: cronUser, ...baseContext };
    await expect(
      socialRouter.createCaller(ctx).follow({ userId: 8 }),
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  });

  it("a real user session gets past the authentication gate", async () => {
    const ctx: TrpcContext = {
      user: {
        ...cronUser,
        id: 7,
        openId: "user-7",
        isCron: false,
        taskUid: undefined,
      },
      ...baseContext,
    };
    // The db is unavailable here, so the call fails, but not with the
    // authentication error: the gate let it through to the procedure body.
    await expect(
      socialRouter.createCaller(ctx).follow({ userId: 8 }),
    ).rejects.not.toMatchObject({ code: "UNAUTHORIZED" });
  });
});

describe("cron sessions cannot act as media viewers", () => {
  it("the media serve requester rejects cron actors before treating them as viewers", () => {
    const source = readFileSync(
      new URL("../server/_core/storageProxy.ts", import.meta.url),
      "utf8",
    );
    const start = source.indexOf("async function requester(");
    expect(start).toBeGreaterThan(-1);
    const body = source.slice(
      start,
      source.indexOf("}", source.indexOf("catch", start)),
    );
    // A cron session must resolve to "no viewer" rather than an authenticated id.
    expect(body).toMatch(/isCron/);
    expect(body).toMatch(/if \(actor\.isCron\) return null;/);
  });
});

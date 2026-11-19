import { describe, expect, it, vi } from "vitest";
import { TRPCError } from "@trpc/server";

import { createContext } from "../server/_core/context";
import { DatabaseUnavailableError } from "../server/db-errors";
import { AuthInfrastructureError } from "../server/_core/auth-errors";
import {
  protectedProcedure,
  publicProcedure,
  router,
} from "../server/_core/trpc";

const authenticateRequest = vi.hoisted(() => vi.fn());
vi.mock("../server/_core/sdk", () => ({ sdk: { authenticateRequest } }));

const testRouter = router({
  open: publicProcedure.query(() => "ok"),
  secret: protectedProcedure.query(() => "secret"),
  dbDown: publicProcedure.query(() => {
    throw new DatabaseUnavailableError("connection_failed");
  }),
});

const req = { headers: {} } as never;
const res = {} as never;

describe("authentication infrastructure failures fail closed", () => {
  it("treats an invalid session as signed out (401) but keeps public procedures usable", async () => {
    authenticateRequest.mockRejectedValueOnce(new Error("Invalid session"));
    const ctx = await createContext({ req, res } as never);
    expect(ctx.authUnavailable).toBe(false);
    const caller = testRouter.createCaller(ctx);
    await expect(caller.open()).resolves.toBe("ok");
    await expect(caller.secret()).rejects.toMatchObject({
      code: "UNAUTHORIZED",
    });
  });

  it.each([new AuthInfrastructureError(), new DatabaseUnavailableError()])(
    "answers 503, never 401 or anonymous, when sign-in cannot be checked (%s)",
    async (failure) => {
      authenticateRequest.mockRejectedValueOnce(failure);
      const ctx = await createContext({ req, res } as never);
      expect(ctx.user).toBeNull();
      expect(ctx.authUnavailable).toBe(true);
      await expect(testRouter.createCaller(ctx).secret()).rejects.toMatchObject(
        { code: "SERVICE_UNAVAILABLE" },
      );
    },
  );

  it("maps a typed database-unavailable error from any procedure to one 503", async () => {
    const caller = testRouter.createCaller({
      user: null,
      req,
      res,
    } as never);
    const error = await caller.dbDown().catch((e: unknown) => e);
    expect(error).toBeInstanceOf(TRPCError);
    expect(error).toMatchObject({ code: "SERVICE_UNAVAILABLE" });
  });
});

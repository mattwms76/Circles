import { TRPCError } from "@trpc/server";
import { describe, expect, it } from "vitest";

import { commentClientReplay, createComment } from "../server/social-comments";

describe("queued comment replay", () => {
  it("returns the original comment for the same text and conflicts when it changed", () => {
    expect(commentClientReplay(null, "hello")).toBe("create");
    expect(commentClientReplay("hello", "hello")).toBe("return");
    expect(commentClientReplay("hello", "hello again")).toBe("conflict");
  });

  it("rejects a client id before it asks the database", async () => {
    await expect(createComment(1, 1, "hello", "short")).rejects.toBeInstanceOf(
      TRPCError,
    );
    await expect(createComment(1, 1, "hello", "short")).rejects.toMatchObject({
      code: "BAD_REQUEST",
      message: "Invalid client comment ID",
    });
  });
});

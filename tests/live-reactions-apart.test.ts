import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { LIVE_HEART_TEXT } from "../shared/live-chat-limits";

describe("MSG-07 live reactions stay apart from chat rows", () => {
  it("keeps the heart marker distinct and filters it from the live chat list", () => {
    expect(LIVE_HEART_TEXT).toBe("❤");
    const liveScreen = readFileSync(
      path.join(process.cwd(), "app/live/[id].tsx"),
      "utf8",
    );
    expect(liveScreen).toContain("LIVE_HEART_TEXT");
    expect(liveScreen).toContain(
      ".filter((message) => message.text !== LIVE_HEART_TEXT)",
    );
    const handlers = readFileSync(
      path.join(process.cwd(), "server/live-handlers-chat.ts"),
      "utf8",
    );
    expect(handlers).toContain("ne(liveChat.text, LIVE_HEART_TEXT)");
    expect(handlers).toContain("eq(liveChat.text, LIVE_HEART_TEXT)");
  });
});

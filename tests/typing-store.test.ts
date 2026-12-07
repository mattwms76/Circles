import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  recordTyping,
  resetTypingForTests,
  subscribeTyping,
  typingCount,
} from "../lib/typing-store";

describe("typing store", () => {
  beforeEach(() => resetTypingForTests());

  it("counts people typing in a conversation until the hint expires", () => {
    recordTyping(1, 10, 6000);
    recordTyping(1, 11, 6000);
    recordTyping(2, 10, 6000);
    expect(typingCount(1, 1000)).toBe(2);
    expect(typingCount(2, 1000)).toBe(1);
    expect(typingCount(1, 7000)).toBe(0);
  });

  it("notifies subscribers and stops after unsubscribe", () => {
    const listener = vi.fn();
    const unsubscribe = subscribeTyping(listener);
    recordTyping(1, 10, 6000);
    unsubscribe();
    recordTyping(1, 11, 6000);
    expect(listener).toHaveBeenCalledTimes(1);
  });
});

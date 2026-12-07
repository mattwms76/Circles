import { describe, expect, it } from "vitest";

import {
  MESSAGE_REACTION_EMOJIS,
  MESSAGE_REPLY_EXCERPT_LENGTH,
  isMessageReactionEmoji,
} from "../shared/message-reactions";
import { replyExcerpt, summarizeReactions } from "../server/message-extras";
import { messageSeenByCount } from "../server/social-message-rules";

describe("message reactions", () => {
  it("only accepts the fixed emoji set", () => {
    for (const emoji of MESSAGE_REACTION_EMOJIS)
      expect(isMessageReactionEmoji(emoji)).toBe(true);
    expect(isMessageReactionEmoji("🔥")).toBe(false);
    expect(isMessageReactionEmoji("")).toBe(false);
    expect(isMessageReactionEmoji(null)).toBe(false);
  });

  it("groups reactions per message, marks the viewer's, and orders by count", () => {
    const summary = summarizeReactions(
      [
        { messageId: 1, userId: 10, emoji: "❤️" },
        { messageId: 1, userId: 11, emoji: "👍" },
        { messageId: 1, userId: 12, emoji: "👍" },
        { messageId: 2, userId: 11, emoji: "🙏" },
      ],
      11,
    );
    expect(summary.get(1)).toEqual([
      { emoji: "👍", count: 2, mine: true },
      { emoji: "❤️", count: 1, mine: false },
    ]);
    expect(summary.get(2)).toEqual([{ emoji: "🙏", count: 1, mine: true }]);
    expect(summary.has(3)).toBe(false);
  });
});

describe("reply excerpts", () => {
  it("flattens whitespace and truncates with an ellipsis", () => {
    expect(replyExcerpt("  hello\n\n  there  ")).toBe("hello there");
    const long = "a".repeat(MESSAGE_REPLY_EXCERPT_LENGTH + 20);
    const excerpt = replyExcerpt(long);
    expect(excerpt).toHaveLength(MESSAGE_REPLY_EXCERPT_LENGTH);
    expect(excerpt.endsWith("…")).toBe(true);
  });
});

describe("Seen by N", () => {
  const participants = [
    { userId: 1, lastReadMessageId: 99, approved: true },
    { userId: 2, lastReadMessageId: 10, approved: true },
    { userId: 3, lastReadMessageId: 5, approved: true },
    { userId: 4, lastReadMessageId: 50, approved: false },
  ];
  const base = {
    authorId: 1,
    viewerId: 1,
    kind: "circle" as const,
    messageId: 10,
    participants,
  };

  it("counts other approved members who read through the message", () => {
    expect(messageSeenByCount(base)).toBe(1);
    expect(messageSeenByCount({ ...base, messageId: 5 })).toBe(2);
    expect(messageSeenByCount({ ...base, messageId: 11 })).toBe(0);
  });

  it("is only shown to the author of a circle message", () => {
    expect(messageSeenByCount({ ...base, viewerId: 2 })).toBeUndefined();
    expect(messageSeenByCount({ ...base, kind: "direct" })).toBeUndefined();
  });
});

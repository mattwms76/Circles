/** The reactions a message can carry. A fixed set keeps the picker simple and the column small. */
export const MESSAGE_REACTION_EMOJIS = [
  "👍",
  "❤️",
  "😂",
  "😮",
  "😢",
  "🙏",
] as const;
export type MessageReactionEmoji = (typeof MESSAGE_REACTION_EMOJIS)[number];

export function isMessageReactionEmoji(
  value: unknown,
): value is MessageReactionEmoji {
  return (MESSAGE_REACTION_EMOJIS as readonly unknown[]).includes(value);
}

/** How much of the quoted message a reply preview carries. */
export const MESSAGE_REPLY_EXCERPT_LENGTH = 140;

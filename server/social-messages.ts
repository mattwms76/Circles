/**
 * Split from server/social-service.ts (13 Nov 2026 refactor).
 * social-service.ts remains the public entry point and re-exports this
 * module's public API; behaviour is unchanged.
 */
// Split on 2 Dec 2026: access (participants, locks, consent, conversation output), inbox (conversation lists, open direct or circle chat) and thread (messages, send, read, report targets, typing).
export * from "./social-messages-access";
export * from "./social-messages-inbox";
export * from "./social-messages-thread";
// Kept on this module's public surface: existing importers and tests use these names here.
export {
  advanceMessageReadWatermark,
  hasMessageContent,
  messageIsReadThroughWatermark,
  messageReadForViewer,
} from "./social-message-rules";

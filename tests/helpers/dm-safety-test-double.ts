/**
 * Permissive stand-in for server/dm-safety-service.ts for pre-existing fake-database DM tests,
 * whose fakes cannot answer the consent queries. Everyone has consent; block and request
 * procedures are inert. The real rules are covered in tests/phase1-dm-safety.test.ts.
 */
import { sql } from "drizzle-orm";

export const MESSAGE_REQUESTS_PER_DAY = 20;
export const MESSAGE_REQUEST_SENT_MESSAGE =
  "Message request sent. You can chat once they accept.";

export async function hasDirectMessageConsent(): Promise<boolean> {
  return true;
}
export async function isBlockedEitherWay(): Promise<boolean> {
  return false;
}
export async function recordMessageRequest(): Promise<void> {}
export async function blockUser(): Promise<{ blocked: true }> {
  return { blocked: true };
}
export async function unblockUser(): Promise<{ blocked: false }> {
  return { blocked: false };
}
export async function listBlockedUsers(): Promise<never[]> {
  return [];
}
export async function listIncomingMessageRequests(): Promise<never[]> {
  return [];
}
export async function respondToMessageRequest(): Promise<never> {
  throw new Error(
    "respondToMessageRequest is not available in this test double",
  );
}
export const MESSAGES_PER_MINUTE = 30;
export async function assertMessageRateLimit(): Promise<void> {}
export async function filterNotifiableRecipients(
  _db: unknown,
  _senderId: number,
  recipientIds: number[],
): Promise<number[]> {
  return recipientIds;
}
export async function muteUser(): Promise<{ muted: true }> {
  return { muted: true };
}
export async function unmuteUser(): Promise<{ muted: false }> {
  return { muted: false };
}
export async function listMutedUsers(): Promise<never[]> {
  return [];
}
export function notMutedByViewerSql() {
  return sql`true`;
}

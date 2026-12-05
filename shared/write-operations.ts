import type { Comment, Message, Post } from "./social";

/** ASCII operation identity; generated once cryptographically, never changed on ambiguous delivery. */
export const WRITE_OPERATION_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{15,95}$/;
export type WriteKind = "post" | "comment" | "message";
export type WriteReceipt = {
  kind: WriteKind;
  operationId: string;
  /** Absence is NOT proof a concurrent/ambiguous attempt failed. Retry the same ID and payload. */
  status: "absent" | "committed" | "removed";
  /** Current durable pointer only. Removed outcomes reveal no content or parent metadata. */
  entityId: number | null;
};
export type WriteResult<T> = {
  receipt: WriteReceipt;
  /** Optional enhancement: omitted if current content authority or projection is unavailable. */
  content?: T;
};
export type PostOperationInput = {
  text: string;
  media?: string;
  mediaType: "text" | "photo" | "video";
  circleId?: number;
  mediaPoster?: string;
  clientPublishId: string;
};
export type CommentOperationInput = {
  postId: number;
  text: string;
  clientCommentId: string;
};
export type MessageOperationInput = {
  conversationId: number;
  text: string;
  media?: string;
  clientMessageId: string;
};
export type ReconcileWriteInput =
  | ({ kind: "post" } & PostOperationInput)
  | ({ kind: "comment" } & CommentOperationInput)
  | ({ kind: "message" } & MessageOperationInput);
export type PostWriteResult = WriteResult<Post>;
export type CommentWriteResult = WriteResult<Comment>;
export type MessageWriteResult = WriteResult<Message>;

export const TYPING_TTL_MS = 6_000;
export const TYPING_THROTTLE_MS = 2_000;
export type TypingHint = {
  type: "typing";
  conversationId: number;
  userId: number;
  expiresAt: number;
};

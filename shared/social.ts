export type Profile = {
  id: number;
  name: string;
  handle: string;
  bio: string;
  avatar: string;
  cover?: string;
  followers: number;
  following: number;
  isFollowing?: boolean;
  /** Operator-approved public badge; never KYC, authentication or privilege. */
  operatorVerified?: boolean;
};
export type Circle = {
  id: number;
  name: string;
  description: string;
  category: string;
  image: string;
  color: string;
  memberCount: number;
  ownerId: number;
  privacy: "public" | "private";
  role?: "owner" | "moderator" | "member" | "pending" | null;
  joined?: boolean;
  /** Authorized source state; pause preserves reads but denies new activity. */
  paused?: boolean;
};
export type Post = {
  id: number;
  author: Profile;
  circleId: number | null;
  circleName: string | null;
  text: string;
  media: string | null;
  mediaType: "photo" | "video" | "text";
  /** Poster image for a video post; feeds show it and only load the video on play. */
  mediaPoster?: string;
  /** The author's description of the photo or video, read aloud by screen readers. */
  mediaAlt?: string;
  /**
   * Additional photos after `media` (multi-photo posts). Omitted when empty or when the
   * prepared migration is not applied yet.
   */
  mediaExtras?: string[];
  likes: number;
  comments: number;
  liked: boolean;
  saved: boolean;
  createdAt: string;
  /** The author changed the text after publishing. */
  edited?: boolean;
};
export type Comment = {
  id: number;
  author: Profile;
  text: string;
  createdAt: string;
  edited?: boolean;
};
export type Conversation = {
  id: number;
  name: string;
  avatar: string;
  kind: "direct" | "circle";
  circleId: number | null;
  /** The other person in a direct conversation, so the screen can offer block, mute and report. */
  otherUserId?: number | null;
  lastMessage: string;
  updatedAt: string;
  unread: number;
  /** The viewer muted push notifications for this conversation. */
  muted?: boolean;
};
export type Message = {
  id: number;
  conversationId: number;
  author: Profile;
  text: string;
  media: string | null;
  createdAt: string;
  read: boolean;
  /** Circle chats: how many other members have read your message. Only on your own messages. */
  seenBy?: number;
  /** The earlier message this one answers, when it quotes one that is still visible. */
  replyTo?: MessageReplyPreview;
  /** Emoji reactions, one per person. Omitted when there are none. */
  reactions?: MessageReactionSummary[];
};
export type MessageReplyPreview = {
  id: number;
  authorName: string;
  /** A short excerpt; empty for a photo or video with no text. */
  text: string;
  hasMedia: boolean;
};
export type MessageReactionSummary = {
  emoji: string;
  count: number;
  /** The viewer used this reaction. */
  mine: boolean;
};
export type Member = {
  user: Profile;
  role: "owner" | "moderator" | "member" | "pending";
};
export type LiveStream = {
  id: number;
  host: Profile;
  title: string;
  circleId: number | null;
  thumbnail: string;
  viewers: number;
  status: "live" | "ended";
  createdAt: string;
  /** Optional while older cached/API DTOs are still in circulation. */
  liveReady?: boolean;
  /** ISO expiry of the current ready host lease, or null when not live-ready. */
  liveExpiresAt?: string | null;
};

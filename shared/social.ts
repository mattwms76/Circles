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
};
export type ReactionKind = "like" | "love" | "celebrate" | "support";
export type ReactionCounts = Record<ReactionKind, number>;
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
  likes: number;
  comments: number;
  liked: boolean;
  /** Optional only for legacy hydrated DTOs; current server projections always supply both. */
  reactionKind?: ReactionKind | null;
  reactionCounts?: ReactionCounts;
  saved: boolean;
  createdAt: string;
};
export type Comment = {
  id: number;
  author: Profile;
  text: string;
  createdAt: string;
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
};
export type Message = {
  id: number;
  conversationId: number;
  author: Profile;
  text: string;
  media: string | null;
  createdAt: string;
  read: boolean;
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

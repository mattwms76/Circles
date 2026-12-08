/**
 * Display labels for values that double as stored data or state, such as circle
 * categories ("Outdoors" is saved on the circle) and tab identifiers. The value
 * itself never changes; only what the member sees is translated. Unknown values
 * (for example a category created before this list) display unchanged.
 */
import { en } from "./catalog/en";
import { t, type PlainMessageKey } from "./index";
import type { CircleCategory } from "../../shared/circle-categories";

const CIRCLE_CATEGORY_KEYS: Record<"All" | CircleCategory, PlainMessageKey> = {
  All: "categories.all",
  Lifestyle: "categories.lifestyle",
  Outdoors: "categories.outdoors",
  Design: "categories.design",
  Photography: "categories.photography",
  Fitness: "categories.fitness",
  Music: "categories.music",
  Food: "categories.food",
  Travel: "categories.travel",
  Books: "categories.books",
  Gaming: "categories.gaming",
  Technology: "categories.technology",
  Art: "categories.art",
};

export function circleCategoryLabel(category: string): string {
  const key = Object.prototype.hasOwnProperty.call(
    CIRCLE_CATEGORY_KEYS,
    category,
  )
    ? CIRCLE_CATEGORY_KEYS[category as keyof typeof CIRCLE_CATEGORY_KEYS]
    : undefined;
  return key ? t(key) : category;
}

const TAB_KEYS: Record<string, PlainMessageKey> = {
  "For you": "tabs.forYou",
  People: "tabs.people",
  Circles: "tabs.circles",
  Posts: "tabs.posts",
  Live: "tabs.live",
  All: "tabs.all",
  Direct: "tabs.direct",
  Home: "tabs.home",
  Feed: "tabs.feed",
  Members: "tabs.members",
  Events: "tabs.events",
  About: "tabs.about",
  Manage: "tabs.manage",
  Moments: "tabs.moments",
  Saved: "tabs.saved",
};

/** Visible label for a tab or filter whose state value is its English name. */
export function tabLabel(tab: string): string {
  const key = Object.prototype.hasOwnProperty.call(TAB_KEYS, tab)
    ? TAB_KEYS[tab]
    : undefined;
  return key ? t(key) : tab;
}

const LIVE_STATUS_KEYS: Record<string, PlainMessageKey> = {
  "Preparing camera…": "liveStatus.preparingCamera",
  "Joining live stream…": "liveStatus.joiningLiveStream",
  "Waiting for host video…": "liveStatus.waitingForHostVideo",
  "Rejoining live stream…": "liveStatus.rejoiningLiveStream",
  "Reconnecting live video…": "liveStatus.reconnectingLiveVideo",
  "Connecting live video…": "liveStatus.connectingLiveVideo",
  "Live video was disconnected while the app was not active. Rejoin live video to continue.":
    "liveStatus.disconnectedWhileInactive",
};

/** Visible text for a live media status value; other (already localized) text passes through. */
export function liveStatusLabel(status: string): string {
  const key = Object.prototype.hasOwnProperty.call(LIVE_STATUS_KEYS, status)
    ? LIVE_STATUS_KEYS[status]
    : undefined;
  return key ? t(key) : status;
}

let knownMessageKeys: Map<string, PlainMessageKey> | null = null;

/**
 * Localizes fixed English client copy that travels as an Error message (see the
 * safeErrors namespace). Unknown text, including already-translated copy and
 * server text, is returned unchanged.
 */
export function localizeKnownMessage(message: string): string {
  if (!knownMessageKeys) {
    knownMessageKeys = new Map(
      Object.entries(en.safeErrors).map(([name, english]) => [
        english,
        `safeErrors.${name}` as PlainMessageKey,
      ]),
    );
  }
  const key = knownMessageKeys.get(message);
  return key ? t(key) : message;
}

/** Visible word for a circle's stored privacy value. */
export function privacyLabel(privacy: string): string {
  if (privacy === "public") return t("circle.privacyPublic");
  if (privacy === "private") return t("circle.privacyPrivate");
  return privacy;
}

/** Visible word for a member's stored role. */
export function roleLabel(role: string): string {
  if (role === "owner") return t("circle.roleOwner");
  if (role === "moderator") return t("circle.roleModerator");
  if (role === "member") return t("circle.roleMember");
  return role;
}

const REPORT_REASON_KEYS: Record<string, PlainMessageKey> = {
  "Harassment or bullying": "safety.reasonHarassment",
  "Sexual or inappropriate content": "safety.reasonSexual",
  "Child safety concern": "safety.reasonChildSafety",
  "Hate or violence": "safety.reasonHateViolence",
  "Spam or scam": "safety.reasonSpam",
  "Something else": "safety.reasonOther",
};

/** Visible label for a report reason; the English value is what the server stores. */
export function reportReasonLabel(reason: string): string {
  const key = Object.prototype.hasOwnProperty.call(REPORT_REASON_KEYS, reason)
    ? REPORT_REASON_KEYS[reason]
    : undefined;
  return key ? t(key) : reason;
}

/**
 * The server fills an empty conversation preview with English placeholders. Show those in the
 * member's language; any real message text is returned unchanged.
 */
export function conversationPreviewLabel(preview: string): string {
  if (preview === "No messages yet") return t("chat.noMessagesYet");
  if (preview === "Attachment") return t("chat.attachmentPreview");
  return preview;
}

/** The server's placeholder name for a direct conversation whose other person is unavailable. */
export function conversationNameLabel(name: string): string {
  return name === "Direct message" ? t("chat.directMessageName") : name;
}

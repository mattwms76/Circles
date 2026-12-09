/** Specific, translated explanations for the stable reasons in `shared/error-reasons.ts`. */
export const errorReasons = {
  bannedFromCircle:
    "You were removed from this circle, so you can’t join it again unless a moderator lifts the ban.",
  ownerCannotLeave:
    "The owner can’t leave. Hand the circle to someone else in Manage first.",
  needsModerator:
    "This circle needs another moderator in your age space before you can leave or post.",
  mutedByHost: "The host or a co-host has muted you in this stream.",
  rateLimited: "You’re going a little fast. Wait a moment and try again.",
  messageRequestLimit:
    "You’ve sent a lot of message requests today. Try again tomorrow.",
  dateOfBirthRequired: "Confirm your date of birth to continue.",
  unsupportedMedia:
    "Choose a JPEG, PNG, WebP photo or MP4 video. Other formats aren’t supported yet.",
  mediaTooLarge: "That file is too large. Choose one under 20 MB.",
  postUnderReview: "This is being reviewed, so it can’t be edited right now.",
} as const;

/**
 * Public entry point for the social service.
 *
 * Implementation lives in the domain modules (social-core, social-profiles,
 * social-circles, social-feed, social-posts, social-comments,
 * social-messages); this barrel preserves the historical import surface so
 * existing callers and tests are unaffected. Split 13 Nov 2026.
 */
export {
  SOCIAL_MEDIA_FRAME_OVERHEAD,
  encryptSocialMedia,
  decryptSocialMedia,
  isApprovedCircleRole,
  canModerateCircle,
  canViewPendingMembers,
  canSetCircleRole,
  canRemoveCircleMember,
  canReadCircleContent,
  getCircleContentAccessForProtectedRead,
  SOCIAL_LEGACY_LIST_MAX_LIMIT,
  mapBoundedDateIdPage,
  escapeSearchLikePattern,
} from "./social-core";
export {
  getDisplayProfile,
  getDisplayProfileWithDb,
  getProfile,
  findProfile,
  listProfilesPage,
  updateProfile,
  toggleFollow,
} from "./social-profiles";
export {
  normalizeCircleHomeTextInput,
  normalizeCircleHomePinInput,
  listCircles,
  getCircle,
  listCirclesPage,
  getCircleHome,
  updateCircleHome,
  getCirclePrompt,
  setCirclePrompt,
  setCirclePinnedPost,
  isCircleCoverImageMime,
  assertCircleCoverImageOwnership,
  createCircle,
  updateCircle,
  transferCircleOwnership,
  deleteCircle,
  joinCircle,
  setCircleMembership,
  leaveCircle,
  listMembersPage,
  setMemberRole,
  removeMember,
  unbanCircleMember,
  approveMember,
  declineJoinRequest,
  listCircleBansPage,
} from "./social-circles";
export {
  escapePostSearchLikePattern,
  collectEligibleFeedPostIds,
  collectEligibleFeedPage,
  collectAuthorizedFeedPage,
  feedPage,
} from "./social-feed";
export type { FeedScanCursor } from "./social-feed";
export {
  postPublicationPayloadHash,
  getPostPublicationStatus,
  getActivityPostTarget,
  getModerationPostTarget,
  claimMediaOwnership,
  discardUnusedUpload,
  recordUpload,
  createPost,
  toggleLike,
  toggleSave,
  recordPostShare,
  deletePost,
  deleteCirclePostForModeration,
  reportPost,
} from "./social-posts";
export {
  listComments,
  listCommentsPage,
  createComment,
} from "./social-comments";
export {
  listConversations,
  listConversationsPage,
  openDirect,
  openCircleChat,
  advanceMessageReadWatermark,
  messageIsReadThroughWatermark,
  messageReadForViewer,
  hasMessageContent,
  listMessages,
  sendMessage,
  broadcastTyping,
  markConversationRead,
  reportableTargetSubject,
} from "./social-messages";

export {
  createCircleInvite,
  previewCircleInvite,
  acceptCircleInvite,
  revokeCircleInvite,
  listCircleInvitesPage,
} from "./social-circle-invites";

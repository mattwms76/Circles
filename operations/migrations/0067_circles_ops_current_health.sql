-- PREPARED ONLY. 0067: exact current operational daily-health successor.
-- Immediate predecessor: actual 3 Dec 2026 capture retained in Git 6416148, not a guessed installer.
-- Generated offline by scripts/build-current-daily-health.mjs; apply only with explicit owner approval.
-- 0022 is NOT replayed over the installed surrogate receipt key: that incompatible candidate remains refused.
-- The exact predecessor's receipt gate retains the original business UNIQUE and admitted surrogate PK.
-- No role/grant/policy/history/schedule/receipt-row DDL or DML is performed.
BEGIN;
SET LOCAL lock_timeout = '2s';
SET LOCAL statement_timeout = '15s';
SET LOCAL search_path = pg_catalog;
SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('circles_ops.current-daily-health.0067', 0));
DO $current_health$
DECLARE
  v_oid oid := pg_catalog.to_regprocedure('circles_ops.run_daily_migration_health()');
  v_before record;
  v_after record;
  v_definition text;
  v_body text;
  -- v_expected_tables
  v_old_0 constant text := $anchor$  v_expected_tables pg_catalog.name[] := ARRAY[
    'users'::pg_catalog.name,
    'profiles'::pg_catalog.name,
    'circles'::pg_catalog.name,
    'memberships'::pg_catalog.name,
    'posts'::pg_catalog.name,
    'reactions'::pg_catalog.name,
    'bookmarks'::pg_catalog.name,
    'comments'::pg_catalog.name,
    'conversations'::pg_catalog.name,
    'conversationParticipants'::pg_catalog.name,
    'messages'::pg_catalog.name,
    'follows'::pg_catalog.name,
    'reports'::pg_catalog.name,
    'socialUploads'::pg_catalog.name,
    'socialSeedMarkers'::pg_catalog.name,
    '_dataMigrations'::pg_catalog.name,
    'applicationSessions'::pg_catalog.name,
    'streams'::pg_catalog.name,
    'activeHostLeases'::pg_catalog.name,
    'liveViewers'::pg_catalog.name,
    'liveSignals'::pg_catalog.name,
    'liveChat'::pg_catalog.name,
    'activityItems'::pg_catalog.name,
    'activityPreferences'::pg_catalog.name,
    'activityCirclePreferences'::pg_catalog.name,
    'moderationCases'::pg_catalog.name,
    'moderationActions'::pg_catalog.name
  ];$anchor$;
  v_new_0 constant text := $anchor$  v_expected_tables pg_catalog.name[] := ARRAY['_dataMigrations'::text::pg_catalog.name, 'accountSuspensions'::text::pg_catalog.name, 'activeHostLeases'::text::pg_catalog.name, 'activityCirclePreferences'::text::pg_catalog.name, 'activityItems'::text::pg_catalog.name, 'activityPreferences'::text::pg_catalog.name, 'applicationSessions'::text::pg_catalog.name, 'bookmarks'::text::pg_catalog.name, 'circleBans'::text::pg_catalog.name, 'circleInviteAcceptances'::text::pg_catalog.name, 'circleInvites'::text::pg_catalog.name, 'circleMemberAudit'::text::pg_catalog.name, 'circles'::text::pg_catalog.name, 'comments'::text::pg_catalog.name, 'contentTakedowns'::text::pg_catalog.name, 'conversationParticipants'::text::pg_catalog.name, 'conversations'::text::pg_catalog.name, 'devicePushTokens'::text::pg_catalog.name, 'directMessageRequests'::text::pg_catalog.name, 'follows'::text::pg_catalog.name, 'liveChat'::text::pg_catalog.name, 'liveCleanupJobs'::text::pg_catalog.name, 'liveSignals'::text::pg_catalog.name, 'liveViewerMutes'::text::pg_catalog.name, 'liveViewers'::text::pg_catalog.name, 'mediaDeletionJobs'::text::pg_catalog.name, 'memberships'::text::pg_catalog.name, 'messages'::text::pg_catalog.name, 'moderationActions'::text::pg_catalog.name, 'moderationAppeals'::text::pg_catalog.name, 'moderationCases'::text::pg_catalog.name, 'postShares'::text::pg_catalog.name, 'postVideoPosters'::text::pg_catalog.name, 'posts'::text::pg_catalog.name, 'profiles'::text::pg_catalog.name, 'rateLimitBuckets'::text::pg_catalog.name, 'reactions'::text::pg_catalog.name, 'reports'::text::pg_catalog.name, 'safetyAdminActions'::text::pg_catalog.name, 'safetyReportAttempts'::text::pg_catalog.name, 'safetyReports'::text::pg_catalog.name, 'scheduledStreams'::text::pg_catalog.name, 'socialSeedMarkers'::text::pg_catalog.name, 'socialUploads'::text::pg_catalog.name, 'streams'::text::pg_catalog.name, 'teenGraduationChoices'::text::pg_catalog.name, 'teenGraduationReminders'::text::pg_catalog.name, 'userAgeRecords'::text::pg_catalog.name, 'userBlockCutoffs'::text::pg_catalog.name, 'userBlocks'::text::pg_catalog.name, 'userMutes'::text::pg_catalog.name, 'users'::text::pg_catalog.name];$anchor$;
  -- v_identity_tables
  v_old_1 constant text := $anchor$  v_identity_tables pg_catalog.name[] := ARRAY[
    'users'::pg_catalog.name,
    'profiles'::pg_catalog.name,
    'circles'::pg_catalog.name,
    'memberships'::pg_catalog.name,
    'posts'::pg_catalog.name,
    'reactions'::pg_catalog.name,
    'bookmarks'::pg_catalog.name,
    'comments'::pg_catalog.name,
    'conversations'::pg_catalog.name,
    'conversationParticipants'::pg_catalog.name,
    'messages'::pg_catalog.name,
    'follows'::pg_catalog.name,
    'reports'::pg_catalog.name,
    'socialUploads'::pg_catalog.name,
    'streams'::pg_catalog.name,
    'liveSignals'::pg_catalog.name,
    'liveChat'::pg_catalog.name,
    'activityItems'::pg_catalog.name,
    'moderationCases'::pg_catalog.name,
    'moderationActions'::pg_catalog.name
  ];$anchor$;
  v_new_1 constant text := $anchor$  v_identity_tables pg_catalog.name[] := ARRAY['activityItems'::text::pg_catalog.name, 'bookmarks'::text::pg_catalog.name, 'circleBans'::text::pg_catalog.name, 'circleInvites'::text::pg_catalog.name, 'circleMemberAudit'::text::pg_catalog.name, 'circles'::text::pg_catalog.name, 'comments'::text::pg_catalog.name, 'contentTakedowns'::text::pg_catalog.name, 'conversationParticipants'::text::pg_catalog.name, 'conversations'::text::pg_catalog.name, 'devicePushTokens'::text::pg_catalog.name, 'directMessageRequests'::text::pg_catalog.name, 'follows'::text::pg_catalog.name, 'liveChat'::text::pg_catalog.name, 'liveCleanupJobs'::text::pg_catalog.name, 'liveSignals'::text::pg_catalog.name, 'liveViewerMutes'::text::pg_catalog.name, 'mediaDeletionJobs'::text::pg_catalog.name, 'memberships'::text::pg_catalog.name, 'messages'::text::pg_catalog.name, 'moderationActions'::text::pg_catalog.name, 'moderationAppeals'::text::pg_catalog.name, 'moderationCases'::text::pg_catalog.name, 'postShares'::text::pg_catalog.name, 'posts'::text::pg_catalog.name, 'profiles'::text::pg_catalog.name, 'reactions'::text::pg_catalog.name, 'reports'::text::pg_catalog.name, 'safetyAdminActions'::text::pg_catalog.name, 'safetyReportAttempts'::text::pg_catalog.name, 'safetyReports'::text::pg_catalog.name, 'scheduledStreams'::text::pg_catalog.name, 'socialUploads'::text::pg_catalog.name, 'streams'::text::pg_catalog.name, 'teenGraduationChoices'::text::pg_catalog.name, 'userBlocks'::text::pg_catalog.name, 'userMutes'::text::pg_catalog.name, 'users'::text::pg_catalog.name];$anchor$;
  -- current_ordered_shape
  v_old_2 constant text := $anchor$  WITH expected_shape(table_name, expected_columns) AS (
    VALUES
      ('users'::pg_catalog.name, ARRAY['id'::pg_catalog.name, 'openId'::pg_catalog.name, 'name'::pg_catalog.name, 'email'::pg_catalog.name, 'loginMethod'::pg_catalog.name, 'role'::pg_catalog.name, 'createdAt'::pg_catalog.name, 'updatedAt'::pg_catalog.name, 'lastSignedIn'::pg_catalog.name]),
      ('profiles'::pg_catalog.name, ARRAY['id'::pg_catalog.name, 'userId'::pg_catalog.name, 'name'::pg_catalog.name, 'handle'::pg_catalog.name, 'bio'::pg_catalog.name, 'avatar'::pg_catalog.name, 'cover'::pg_catalog.name, 'createdAt'::pg_catalog.name, 'updatedAt'::pg_catalog.name, 'interests'::pg_catalog.name, 'onboardingStep'::pg_catalog.name, 'onboardingCompletedAt'::pg_catalog.name]),
      ('circles'::pg_catalog.name, ARRAY['id'::pg_catalog.name, 'ownerId'::pg_catalog.name, 'name'::pg_catalog.name, 'description'::pg_catalog.name, 'category'::pg_catalog.name, 'privacy'::pg_catalog.name, 'image'::pg_catalog.name, 'color'::pg_catalog.name, 'createdAt'::pg_catalog.name, 'updatedAt'::pg_catalog.name, 'welcomeMessage'::pg_catalog.name, 'rules'::pg_catalog.name, 'pinnedPostId'::pg_catalog.name]),
      ('memberships'::pg_catalog.name, ARRAY['id'::pg_catalog.name, 'circleId'::pg_catalog.name, 'userId'::pg_catalog.name, 'role'::pg_catalog.name, 'createdAt'::pg_catalog.name, 'updatedAt'::pg_catalog.name]),
      ('posts'::pg_catalog.name, ARRAY['id'::pg_catalog.name, 'authorId'::pg_catalog.name, 'circleId'::pg_catalog.name, 'text'::pg_catalog.name, 'media'::pg_catalog.name, 'mediaType'::pg_catalog.name, 'createdAt'::pg_catalog.name, 'updatedAt'::pg_catalog.name]),
      ('reactions'::pg_catalog.name, ARRAY['id'::pg_catalog.name, 'postId'::pg_catalog.name, 'userId'::pg_catalog.name, 'type'::pg_catalog.name, 'createdAt'::pg_catalog.name]),
      ('bookmarks'::pg_catalog.name, ARRAY['id'::pg_catalog.name, 'postId'::pg_catalog.name, 'userId'::pg_catalog.name, 'createdAt'::pg_catalog.name]),
      ('comments'::pg_catalog.name, ARRAY['id'::pg_catalog.name, 'postId'::pg_catalog.name, 'authorId'::pg_catalog.name, 'text'::pg_catalog.name, 'createdAt'::pg_catalog.name, 'updatedAt'::pg_catalog.name]),
      ('conversations'::pg_catalog.name, ARRAY['id'::pg_catalog.name, 'kind'::pg_catalog.name, 'directKey'::pg_catalog.name, 'circleId'::pg_catalog.name, 'createdAt'::pg_catalog.name, 'updatedAt'::pg_catalog.name, 'inboxCreatedXid'::pg_catalog.name]),
      ('conversationParticipants'::pg_catalog.name, ARRAY['id'::pg_catalog.name, 'conversationId'::pg_catalog.name, 'userId'::pg_catalog.name, 'lastReadMessageId'::pg_catalog.name, 'lastReadAt'::pg_catalog.name, 'createdAt'::pg_catalog.name, 'updatedAt'::pg_catalog.name]),
      ('messages'::pg_catalog.name, ARRAY['id'::pg_catalog.name, 'conversationId'::pg_catalog.name, 'authorId'::pg_catalog.name, 'text'::pg_catalog.name, 'media'::pg_catalog.name, 'createdAt'::pg_catalog.name, 'clientMessageId'::pg_catalog.name, 'inboxCreatedXid'::pg_catalog.name]),
      ('follows'::pg_catalog.name, ARRAY['id'::pg_catalog.name, 'followerId'::pg_catalog.name, 'followingId'::pg_catalog.name, 'createdAt'::pg_catalog.name]),
      ('reports'::pg_catalog.name, ARRAY['id'::pg_catalog.name, 'postId'::pg_catalog.name, 'reporterId'::pg_catalog.name, 'reason'::pg_catalog.name, 'createdAt'::pg_catalog.name, 'updatedAt'::pg_catalog.name]),
      ('socialUploads'::pg_catalog.name, ARRAY['id'::pg_catalog.name, 'userId'::pg_catalog.name, 'storageKey'::pg_catalog.name, 'url'::pg_catalog.name, 'mimeType'::pg_catalog.name, 'bytes'::pg_catalog.name, 'createdAt'::pg_catalog.name, 'claimedAt'::pg_catalog.name]),
      ('socialSeedMarkers'::pg_catalog.name, ARRAY['key'::pg_catalog.name, 'completedAt'::pg_catalog.name]),
      ('_dataMigrations'::pg_catalog.name, ARRAY['key'::pg_catalog.name, 'sourceTree'::pg_catalog.name, 'completedAt'::pg_catalog.name, 'summary'::pg_catalog.name]),
      ('applicationSessions'::pg_catalog.name, ARRAY['sessionFingerprint'::pg_catalog.name, 'userOpenId'::pg_catalog.name, 'appId'::pg_catalog.name, 'expiresAt'::pg_catalog.name, 'revokedAt'::pg_catalog.name, 'createdAt'::pg_catalog.name]),
      ('streams'::pg_catalog.name, ARRAY['id'::pg_catalog.name, 'hostId'::pg_catalog.name, 'title'::pg_catalog.name, 'circleId'::pg_catalog.name, 'thumbnail'::pg_catalog.name, 'status'::pg_catalog.name, 'readyAt'::pg_catalog.name, 'lastHeartbeatAt'::pg_catalog.name, 'hostGeneration'::pg_catalog.name, 'createdAt'::pg_catalog.name, 'endedAt'::pg_catalog.name]),
      ('activeHostLeases'::pg_catalog.name, ARRAY['hostId'::pg_catalog.name, 'streamId'::pg_catalog.name, 'lastHeartbeatAt'::pg_catalog.name]),
      ('liveViewers'::pg_catalog.name, ARRAY['streamId'::pg_catalog.name, 'userId'::pg_catalog.name, 'joinedAt'::pg_catalog.name, 'lastSeenAt'::pg_catalog.name, 'generation'::pg_catalog.name, 'leftAt'::pg_catalog.name]),
      ('liveSignals'::pg_catalog.name, ARRAY['id'::pg_catalog.name, 'streamId'::pg_catalog.name, 'fromId'::pg_catalog.name, 'toId'::pg_catalog.name, 'kind'::pg_catalog.name, 'fromGeneration'::pg_catalog.name, 'toGeneration'::pg_catalog.name, 'payload'::pg_catalog.name, 'createdAt'::pg_catalog.name]),
      ('liveChat'::pg_catalog.name, ARRAY['id'::pg_catalog.name, 'streamId'::pg_catalog.name, 'userId'::pg_catalog.name, 'userName'::pg_catalog.name, 'avatar'::pg_catalog.name, 'text'::pg_catalog.name, 'createdAt'::pg_catalog.name]),
      ('activityItems'::pg_catalog.name, ARRAY['id'::pg_catalog.name, 'recipientId'::pg_catalog.name, 'actorId'::pg_catalog.name, 'kind'::pg_catalog.name, 'sourceId'::pg_catalog.name, 'circleId'::pg_catalog.name, 'postId'::pg_catalog.name, 'createdAt'::pg_catalog.name, 'readAt'::pg_catalog.name]),
      ('activityPreferences'::pg_catalog.name, ARRAY['recipientId'::pg_catalog.name, 'commentsEnabled'::pg_catalog.name, 'membershipApprovalsEnabled'::pg_catalog.name, 'updatedAt'::pg_catalog.name]),
      ('activityCirclePreferences'::pg_catalog.name, ARRAY['recipientId'::pg_catalog.name, 'circleId'::pg_catalog.name, 'muted'::pg_catalog.name, 'updatedAt'::pg_catalog.name]),
      ('moderationCases'::pg_catalog.name, ARRAY['id'::pg_catalog.name, 'circleId'::pg_catalog.name, 'postId'::pg_catalog.name, 'sourcePostId'::pg_catalog.name, 'subjectUserId'::pg_catalog.name, 'status'::pg_catalog.name, 'reportCount'::pg_catalog.name, 'reasons'::pg_catalog.name, 'createdAt'::pg_catalog.name, 'lastReportedAt'::pg_catalog.name, 'resolvedAt'::pg_catalog.name] ),
      ('moderationActions'::pg_catalog.name, ARRAY['id'::pg_catalog.name, 'caseId'::pg_catalog.name, 'reviewerId'::pg_catalog.name, 'decision'::pg_catalog.name, 'note'::pg_catalog.name, 'createdAt'::pg_catalog.name] )
$anchor$;
  v_new_2 constant text := $anchor$  WITH expected_shape(table_name, expected_columns) AS (
    VALUES
      ('_dataMigrations'::text::pg_catalog.name, ARRAY['key'::text::pg_catalog.name, 'sourceTree'::text::pg_catalog.name, 'completedAt'::text::pg_catalog.name, 'summary'::text::pg_catalog.name]),
      ('accountSuspensions'::text::pg_catalog.name, ARRAY['userId'::text::pg_catalog.name, 'reason'::text::pg_catalog.name, 'suspendedBy'::text::pg_catalog.name, 'createdAt'::text::pg_catalog.name]),
      ('activeHostLeases'::text::pg_catalog.name, ARRAY['hostId'::text::pg_catalog.name, 'streamId'::text::pg_catalog.name, 'lastHeartbeatAt'::text::pg_catalog.name]),
      ('activityCirclePreferences'::text::pg_catalog.name, ARRAY['recipientId'::text::pg_catalog.name, 'circleId'::text::pg_catalog.name, 'muted'::text::pg_catalog.name, 'updatedAt'::text::pg_catalog.name]),
      ('activityItems'::text::pg_catalog.name, ARRAY['id'::text::pg_catalog.name, 'recipientId'::text::pg_catalog.name, 'actorId'::text::pg_catalog.name, 'kind'::text::pg_catalog.name, 'sourceId'::text::pg_catalog.name, 'circleId'::text::pg_catalog.name, 'postId'::text::pg_catalog.name, 'createdAt'::text::pg_catalog.name, 'readAt'::text::pg_catalog.name]),
      ('activityPreferences'::text::pg_catalog.name, ARRAY['recipientId'::text::pg_catalog.name, 'commentsEnabled'::text::pg_catalog.name, 'membershipApprovalsEnabled'::text::pg_catalog.name, 'updatedAt'::text::pg_catalog.name]),
      ('applicationSessions'::text::pg_catalog.name, ARRAY['sessionFingerprint'::text::pg_catalog.name, 'userOpenId'::text::pg_catalog.name, 'appId'::text::pg_catalog.name, 'expiresAt'::text::pg_catalog.name, 'revokedAt'::text::pg_catalog.name, 'createdAt'::text::pg_catalog.name, 'authOrder'::text::pg_catalog.name]),
      ('bookmarks'::text::pg_catalog.name, ARRAY['id'::text::pg_catalog.name, 'postId'::text::pg_catalog.name, 'userId'::text::pg_catalog.name, 'createdAt'::text::pg_catalog.name]),
      ('circleBans'::text::pg_catalog.name, ARRAY['id'::text::pg_catalog.name, 'circleId'::text::pg_catalog.name, 'userId'::text::pg_catalog.name, 'bannedBy'::text::pg_catalog.name, 'createdAt'::text::pg_catalog.name]),
      ('circleInviteAcceptances'::text::pg_catalog.name, ARRAY['inviteId'::text::pg_catalog.name, 'userId'::text::pg_catalog.name, 'membershipId'::text::pg_catalog.name, 'acceptedAt'::text::pg_catalog.name]),
      ('circleInvites'::text::pg_catalog.name, ARRAY['id'::text::pg_catalog.name, 'circleId'::text::pg_catalog.name, 'createdBy'::text::pg_catalog.name, 'tokenHash'::text::pg_catalog.name, 'createdAt'::text::pg_catalog.name, 'expiresAt'::text::pg_catalog.name, 'maxUses'::text::pg_catalog.name, 'uses'::text::pg_catalog.name, 'revokedAt'::text::pg_catalog.name]),
      ('circleMemberAudit'::text::pg_catalog.name, ARRAY['id'::text::pg_catalog.name, 'circleId'::text::pg_catalog.name, 'actorId'::text::pg_catalog.name, 'subjectId'::text::pg_catalog.name, 'action'::text::pg_catalog.name, 'detail'::text::pg_catalog.name, 'createdAt'::text::pg_catalog.name]),
      ('circles'::text::pg_catalog.name, ARRAY['id'::text::pg_catalog.name, 'ownerId'::text::pg_catalog.name, 'name'::text::pg_catalog.name, 'description'::text::pg_catalog.name, 'category'::text::pg_catalog.name, 'privacy'::text::pg_catalog.name, 'image'::text::pg_catalog.name, 'color'::text::pg_catalog.name, 'createdAt'::text::pg_catalog.name, 'updatedAt'::text::pg_catalog.name, 'welcomeMessage'::text::pg_catalog.name, 'rules'::text::pg_catalog.name, 'pinnedPostId'::text::pg_catalog.name, 'space'::text::pg_catalog.name]),
      ('comments'::text::pg_catalog.name, ARRAY['id'::text::pg_catalog.name, 'postId'::text::pg_catalog.name, 'authorId'::text::pg_catalog.name, 'text'::text::pg_catalog.name, 'createdAt'::text::pg_catalog.name, 'updatedAt'::text::pg_catalog.name]),
      ('contentTakedowns'::text::pg_catalog.name, ARRAY['id'::text::pg_catalog.name, 'targetType'::text::pg_catalog.name, 'targetId'::text::pg_catalog.name, 'reason'::text::pg_catalog.name, 'takenDownBy'::text::pg_catalog.name, 'createdAt'::text::pg_catalog.name, 'source'::text::pg_catalog.name, 'purgeAfter'::text::pg_catalog.name, 'purgedAt'::text::pg_catalog.name]),
      ('conversationParticipants'::text::pg_catalog.name, ARRAY['id'::text::pg_catalog.name, 'conversationId'::text::pg_catalog.name, 'userId'::text::pg_catalog.name, 'lastReadMessageId'::text::pg_catalog.name, 'lastReadAt'::text::pg_catalog.name, 'createdAt'::text::pg_catalog.name, 'updatedAt'::text::pg_catalog.name]),
      ('conversations'::text::pg_catalog.name, ARRAY['id'::text::pg_catalog.name, 'kind'::text::pg_catalog.name, 'directKey'::text::pg_catalog.name, 'circleId'::text::pg_catalog.name, 'createdAt'::text::pg_catalog.name, 'updatedAt'::text::pg_catalog.name, 'inboxCreatedXid'::text::pg_catalog.name]),
      ('devicePushTokens'::text::pg_catalog.name, ARRAY['id'::text::pg_catalog.name, 'userId'::text::pg_catalog.name, 'expoPushToken'::text::pg_catalog.name, 'platform'::text::pg_catalog.name, 'createdAt'::text::pg_catalog.name, 'updatedAt'::text::pg_catalog.name, 'installationSecretHash'::text::pg_catalog.name, 'pushEnabled'::text::pg_catalog.name, 'locale'::text::pg_catalog.name]),
      ('directMessageRequests'::text::pg_catalog.name, ARRAY['id'::text::pg_catalog.name, 'senderId'::text::pg_catalog.name, 'recipientId'::text::pg_catalog.name, 'status'::text::pg_catalog.name, 'createdAt'::text::pg_catalog.name, 'respondedAt'::text::pg_catalog.name]),
      ('follows'::text::pg_catalog.name, ARRAY['id'::text::pg_catalog.name, 'followerId'::text::pg_catalog.name, 'followingId'::text::pg_catalog.name, 'createdAt'::text::pg_catalog.name]),
      ('liveChat'::text::pg_catalog.name, ARRAY['id'::text::pg_catalog.name, 'streamId'::text::pg_catalog.name, 'userId'::text::pg_catalog.name, 'userName'::text::pg_catalog.name, 'avatar'::text::pg_catalog.name, 'text'::text::pg_catalog.name, 'createdAt'::text::pg_catalog.name]),
      ('liveCleanupJobs'::text::pg_catalog.name, ARRAY['id'::text::pg_catalog.name, 'targetKey'::text::pg_catalog.name, 'streamId'::text::pg_catalog.name, 'room'::text::pg_catalog.name, 'identity'::text::pg_catalog.name, 'state'::text::pg_catalog.name, 'attempts'::text::pg_catalog.name, 'nextAttemptAt'::text::pg_catalog.name, 'leaseUntil'::text::pg_catalog.name, 'claimToken'::text::pg_catalog.name, 'errorCategory'::text::pg_catalog.name, 'createdAt'::text::pg_catalog.name, 'completedAt'::text::pg_catalog.name]),
      ('liveSignals'::text::pg_catalog.name, ARRAY['id'::text::pg_catalog.name, 'streamId'::text::pg_catalog.name, 'fromId'::text::pg_catalog.name, 'toId'::text::pg_catalog.name, 'kind'::text::pg_catalog.name, 'fromGeneration'::text::pg_catalog.name, 'toGeneration'::text::pg_catalog.name, 'payload'::text::pg_catalog.name, 'createdAt'::text::pg_catalog.name]),
      ('liveViewerMutes'::text::pg_catalog.name, ARRAY['id'::text::pg_catalog.name, 'streamId'::text::pg_catalog.name, 'userId'::text::pg_catalog.name, 'mutedBy'::text::pg_catalog.name, 'createdAt'::text::pg_catalog.name]),
      ('liveViewers'::text::pg_catalog.name, ARRAY['streamId'::text::pg_catalog.name, 'userId'::text::pg_catalog.name, 'joinedAt'::text::pg_catalog.name, 'lastSeenAt'::text::pg_catalog.name, 'generation'::text::pg_catalog.name, 'leftAt'::text::pg_catalog.name]),
      ('mediaDeletionJobs'::text::pg_catalog.name, ARRAY['id'::text::pg_catalog.name, 'storageKey'::text::pg_catalog.name, 'reason'::text::pg_catalog.name, 'status'::text::pg_catalog.name, 'attempts'::text::pg_catalog.name, 'nextAttemptAt'::text::pg_catalog.name, 'createdAt'::text::pg_catalog.name, 'confirmedAt'::text::pg_catalog.name]),
      ('memberships'::text::pg_catalog.name, ARRAY['id'::text::pg_catalog.name, 'circleId'::text::pg_catalog.name, 'userId'::text::pg_catalog.name, 'role'::text::pg_catalog.name, 'createdAt'::text::pg_catalog.name, 'updatedAt'::text::pg_catalog.name]),
      ('messages'::text::pg_catalog.name, ARRAY['id'::text::pg_catalog.name, 'conversationId'::text::pg_catalog.name, 'authorId'::text::pg_catalog.name, 'text'::text::pg_catalog.name, 'media'::text::pg_catalog.name, 'createdAt'::text::pg_catalog.name, 'clientMessageId'::text::pg_catalog.name, 'inboxCreatedXid'::text::pg_catalog.name]),
      ('moderationActions'::text::pg_catalog.name, ARRAY['id'::text::pg_catalog.name, 'caseId'::text::pg_catalog.name, 'reviewerId'::text::pg_catalog.name, 'decision'::text::pg_catalog.name, 'note'::text::pg_catalog.name, 'createdAt'::text::pg_catalog.name]),
      ('moderationAppeals'::text::pg_catalog.name, ARRAY['id'::text::pg_catalog.name, 'caseId'::text::pg_catalog.name, 'authorId'::text::pg_catalog.name, 'reason'::text::pg_catalog.name, 'status'::text::pg_catalog.name, 'createdAt'::text::pg_catalog.name, 'decidedById'::text::pg_catalog.name, 'decidedAt'::text::pg_catalog.name, 'decisionNote'::text::pg_catalog.name]),
      ('moderationCases'::text::pg_catalog.name, ARRAY['id'::text::pg_catalog.name, 'circleId'::text::pg_catalog.name, 'postId'::text::pg_catalog.name, 'sourcePostId'::text::pg_catalog.name, 'subjectUserId'::text::pg_catalog.name, 'status'::text::pg_catalog.name, 'reportCount'::text::pg_catalog.name, 'reasons'::text::pg_catalog.name, 'createdAt'::text::pg_catalog.name, 'lastReportedAt'::text::pg_catalog.name, 'resolvedAt'::text::pg_catalog.name]),
      ('posts'::text::pg_catalog.name, ARRAY['id'::text::pg_catalog.name, 'authorId'::text::pg_catalog.name, 'circleId'::text::pg_catalog.name, 'text'::text::pg_catalog.name, 'media'::text::pg_catalog.name, 'mediaType'::text::pg_catalog.name, 'createdAt'::text::pg_catalog.name, 'updatedAt'::text::pg_catalog.name, 'space'::text::pg_catalog.name]),
      ('postShares'::text::pg_catalog.name, ARRAY['id'::text::pg_catalog.name, 'postId'::text::pg_catalog.name, 'userId'::text::pg_catalog.name, 'createdAt'::text::pg_catalog.name]),
      ('postVideoPosters'::text::pg_catalog.name, ARRAY['postId'::text::pg_catalog.name, 'poster'::text::pg_catalog.name, 'createdAt'::text::pg_catalog.name]),
      ('profiles'::text::pg_catalog.name, ARRAY['id'::text::pg_catalog.name, 'userId'::text::pg_catalog.name, 'name'::text::pg_catalog.name, 'handle'::text::pg_catalog.name, 'bio'::text::pg_catalog.name, 'avatar'::text::pg_catalog.name, 'cover'::text::pg_catalog.name, 'createdAt'::text::pg_catalog.name, 'updatedAt'::text::pg_catalog.name, 'interests'::text::pg_catalog.name, 'onboardingStep'::text::pg_catalog.name, 'onboardingCompletedAt'::text::pg_catalog.name]),
      ('rateLimitBuckets'::text::pg_catalog.name, ARRAY['bucketKey'::text::pg_catalog.name, 'windowStartedAt'::text::pg_catalog.name, 'attempts'::text::pg_catalog.name]),
      ('reactions'::text::pg_catalog.name, ARRAY['id'::text::pg_catalog.name, 'postId'::text::pg_catalog.name, 'userId'::text::pg_catalog.name, 'type'::text::pg_catalog.name, 'createdAt'::text::pg_catalog.name]),
      ('reports'::text::pg_catalog.name, ARRAY['id'::text::pg_catalog.name, 'postId'::text::pg_catalog.name, 'reporterId'::text::pg_catalog.name, 'reason'::text::pg_catalog.name, 'createdAt'::text::pg_catalog.name, 'updatedAt'::text::pg_catalog.name]),
      ('safetyAdminActions'::text::pg_catalog.name, ARRAY['id'::text::pg_catalog.name, 'adminId'::text::pg_catalog.name, 'action'::text::pg_catalog.name, 'targetType'::text::pg_catalog.name, 'targetId'::text::pg_catalog.name, 'reportId'::text::pg_catalog.name, 'note'::text::pg_catalog.name, 'createdAt'::text::pg_catalog.name]),
      ('safetyReportAttempts'::text::pg_catalog.name, ARRAY['id'::text::pg_catalog.name, 'reporterId'::text::pg_catalog.name, 'targetType'::text::pg_catalog.name, 'targetId'::text::pg_catalog.name, 'createdAt'::text::pg_catalog.name]),
      ('safetyReports'::text::pg_catalog.name, ARRAY['id'::text::pg_catalog.name, 'reporterId'::text::pg_catalog.name, 'targetType'::text::pg_catalog.name, 'targetId'::text::pg_catalog.name, 'subjectUserId'::text::pg_catalog.name, 'reason'::text::pg_catalog.name, 'status'::text::pg_catalog.name, 'createdAt'::text::pg_catalog.name, 'updatedAt'::text::pg_catalog.name, 'reviewedBy'::text::pg_catalog.name, 'reviewedAt'::text::pg_catalog.name, 'resolutionNote'::text::pg_catalog.name]),
      ('scheduledStreams'::text::pg_catalog.name, ARRAY['id'::text::pg_catalog.name, 'hostId'::text::pg_catalog.name, 'circleId'::text::pg_catalog.name, 'title'::text::pg_catalog.name, 'startsAt'::text::pg_catalog.name, 'reminderSentAt'::text::pg_catalog.name, 'startedStreamId'::text::pg_catalog.name, 'cancelledAt'::text::pg_catalog.name, 'createdAt'::text::pg_catalog.name]),
      ('socialSeedMarkers'::text::pg_catalog.name, ARRAY['key'::text::pg_catalog.name, 'completedAt'::text::pg_catalog.name]),
      ('socialUploads'::text::pg_catalog.name, ARRAY['id'::text::pg_catalog.name, 'userId'::text::pg_catalog.name, 'storageKey'::text::pg_catalog.name, 'url'::text::pg_catalog.name, 'mimeType'::text::pg_catalog.name, 'bytes'::text::pg_catalog.name, 'createdAt'::text::pg_catalog.name, 'claimedAt'::text::pg_catalog.name, 'space'::text::pg_catalog.name]),
      ('streams'::text::pg_catalog.name, ARRAY['id'::text::pg_catalog.name, 'hostId'::text::pg_catalog.name, 'title'::text::pg_catalog.name, 'circleId'::text::pg_catalog.name, 'thumbnail'::text::pg_catalog.name, 'status'::text::pg_catalog.name, 'readyAt'::text::pg_catalog.name, 'lastHeartbeatAt'::text::pg_catalog.name, 'hostGeneration'::text::pg_catalog.name, 'createdAt'::text::pg_catalog.name, 'endedAt'::text::pg_catalog.name, 'cleanupQueuedAt'::text::pg_catalog.name]),
      ('teenGraduationChoices'::text::pg_catalog.name, ARRAY['id'::text::pg_catalog.name, 'userId'::text::pg_catalog.name, 'circleId'::text::pg_catalog.name, 'choice'::text::pg_catalog.name, 'decidedAt'::text::pg_catalog.name, 'movedCircleId'::text::pg_catalog.name, 'movedAt'::text::pg_catalog.name]),
      ('teenGraduationReminders'::text::pg_catalog.name, ARRAY['userId'::text::pg_catalog.name, 'sentAt'::text::pg_catalog.name]),
      ('userAgeRecords'::text::pg_catalog.name, ARRAY['userId'::text::pg_catalog.name, 'dateOfBirth'::text::pg_catalog.name, 'status'::text::pg_catalog.name, 'verificationMethod'::text::pg_catalog.name, 'verificationStatus'::text::pg_catalog.name, 'declaredAt'::text::pg_catalog.name, 'emailHash'::text::pg_catalog.name]),
      ('userBlockCutoffs'::text::pg_catalog.name, ARRAY['blockerId'::text::pg_catalog.name, 'blockedId'::text::pg_catalog.name, 'blockedAt'::text::pg_catalog.name]),
      ('userBlocks'::text::pg_catalog.name, ARRAY['id'::text::pg_catalog.name, 'blockerId'::text::pg_catalog.name, 'blockedId'::text::pg_catalog.name, 'createdAt'::text::pg_catalog.name]),
      ('userMutes'::text::pg_catalog.name, ARRAY['id'::text::pg_catalog.name, 'muterId'::text::pg_catalog.name, 'mutedId'::text::pg_catalog.name, 'createdAt'::text::pg_catalog.name]),
      ('users'::text::pg_catalog.name, ARRAY['id'::text::pg_catalog.name, 'openId'::text::pg_catalog.name, 'name'::text::pg_catalog.name, 'email'::text::pg_catalog.name, 'loginMethod'::text::pg_catalog.name, 'role'::text::pg_catalog.name, 'createdAt'::text::pg_catalog.name, 'updatedAt'::text::pg_catalog.name, 'lastSignedIn'::text::pg_catalog.name])
$anchor$;
  -- exact_runtime_dml
  v_old_3 constant text := $anchor$  WITH app_relations AS (
    SELECT relation_catalog.oid, relation_catalog.relname, relation_catalog.relacl
    FROM pg_catalog.pg_class AS relation_catalog
    WHERE relation_catalog.relnamespace = v_app_namespace_oid
      AND relation_catalog.relkind IN ('r'::pg_catalog."char", 'p'::pg_catalog."char")
      AND relation_catalog.relname = ANY (v_expected_tables)
  ), api_roles AS (
    SELECT role_catalog.oid
    FROM pg_catalog.pg_roles AS role_catalog
    WHERE role_catalog.rolname = ANY (v_api_roles)
  )
  SELECT
    v_runtime_role_oid IS NOT NULL
    AND (SELECT pg_catalog.count(*) FROM app_relations) = pg_catalog.cardinality(v_expected_tables)
    AND (SELECT pg_catalog.count(*) FROM api_roles) = pg_catalog.cardinality(v_api_roles)
    AND NOT EXISTS (
      SELECT 1
      FROM app_relations
      CROSS JOIN api_roles
      WHERE pg_catalog.has_table_privilege(api_roles.oid, app_relations.oid, 'SELECT'::pg_catalog.text)
         OR pg_catalog.has_table_privilege(api_roles.oid, app_relations.oid, 'INSERT'::pg_catalog.text)
         OR pg_catalog.has_table_privilege(api_roles.oid, app_relations.oid, 'UPDATE'::pg_catalog.text)
         OR pg_catalog.has_table_privilege(api_roles.oid, app_relations.oid, 'DELETE'::pg_catalog.text)
         OR pg_catalog.has_table_privilege(api_roles.oid, app_relations.oid, 'TRUNCATE'::pg_catalog.text)
         OR pg_catalog.has_table_privilege(api_roles.oid, app_relations.oid, 'REFERENCES'::pg_catalog.text)
         OR pg_catalog.has_table_privilege(api_roles.oid, app_relations.oid, 'TRIGGER'::pg_catalog.text)
    )
    AND NOT EXISTS (
      SELECT 1
      FROM app_relations
      CROSS JOIN LATERAL pg_catalog.aclexplode(app_relations.relacl) AS acl_entry
      WHERE acl_entry.grantee = 0
    )
    AND NOT EXISTS (
      SELECT 1
      FROM app_relations
      WHERE app_relations.relname = ANY (v_runtime_dml_tables)
        AND (
          NOT pg_catalog.has_table_privilege(v_runtime_role_oid, app_relations.oid, 'SELECT'::pg_catalog.text)
          OR NOT pg_catalog.has_table_privilege(v_runtime_role_oid, app_relations.oid, 'INSERT'::pg_catalog.text)
          OR NOT pg_catalog.has_table_privilege(v_runtime_role_oid, app_relations.oid, 'UPDATE'::pg_catalog.text)
          OR NOT pg_catalog.has_table_privilege(v_runtime_role_oid, app_relations.oid, 'DELETE'::pg_catalog.text)
          OR pg_catalog.has_table_privilege(v_runtime_role_oid, app_relations.oid, 'TRUNCATE'::pg_catalog.text)
          OR pg_catalog.has_table_privilege(v_runtime_role_oid, app_relations.oid, 'REFERENCES'::pg_catalog.text)
          OR pg_catalog.has_table_privilege(v_runtime_role_oid, app_relations.oid, 'TRIGGER'::pg_catalog.text)
        )
    )
    AND EXISTS (
      SELECT 1
      FROM app_relations
      WHERE app_relations.relname = '_dataMigrations'::pg_catalog.name
        AND pg_catalog.has_table_privilege(v_runtime_role_oid, app_relations.oid, 'SELECT'::pg_catalog.text)
        AND NOT pg_catalog.has_table_privilege(v_runtime_role_oid, app_relations.oid, 'INSERT'::pg_catalog.text)
        AND NOT pg_catalog.has_table_privilege(v_runtime_role_oid, app_relations.oid, 'UPDATE'::pg_catalog.text)
        AND NOT pg_catalog.has_table_privilege(v_runtime_role_oid, app_relations.oid, 'DELETE'::pg_catalog.text)
        AND NOT pg_catalog.has_table_privilege(v_runtime_role_oid, app_relations.oid, 'TRUNCATE'::pg_catalog.text)
        AND NOT pg_catalog.has_table_privilege(v_runtime_role_oid, app_relations.oid, 'REFERENCES'::pg_catalog.text)
        AND NOT pg_catalog.has_table_privilege(v_runtime_role_oid, app_relations.oid, 'TRIGGER'::pg_catalog.text)
    )
    AND EXISTS (
      SELECT 1 FROM app_relations
      WHERE app_relations.relname = 'moderationActions'::pg_catalog.name
        AND pg_catalog.has_table_privilege(v_runtime_role_oid, app_relations.oid, 'SELECT'::pg_catalog.text)
        AND pg_catalog.has_table_privilege(v_runtime_role_oid, app_relations.oid, 'INSERT'::pg_catalog.text)
        AND NOT pg_catalog.has_table_privilege(v_runtime_role_oid, app_relations.oid, 'UPDATE'::pg_catalog.text)
        AND NOT pg_catalog.has_table_privilege(v_runtime_role_oid, app_relations.oid, 'DELETE'::pg_catalog.text)
        AND NOT pg_catalog.has_table_privilege(v_runtime_role_oid, app_relations.oid, 'TRUNCATE'::pg_catalog.text)
        AND NOT pg_catalog.has_table_privilege(v_runtime_role_oid, app_relations.oid, 'REFERENCES'::pg_catalog.text)
        AND NOT pg_catalog.has_table_privilege(v_runtime_role_oid, app_relations.oid, 'TRIGGER'::pg_catalog.text)
    )
    INTO v_table_privileges_ok;

$anchor$;
  v_new_3 constant text := $anchor$  WITH app_relations AS (
    SELECT relation_catalog.oid, relation_catalog.relname, relation_catalog.relacl
    FROM pg_catalog.pg_class AS relation_catalog
    WHERE relation_catalog.relnamespace = v_app_namespace_oid
      AND relation_catalog.relkind IN ('r'::pg_catalog."char", 'p'::pg_catalog."char")
      AND relation_catalog.relname = ANY (v_expected_tables)
  ), api_roles AS (
    SELECT role_catalog.oid
    FROM pg_catalog.pg_roles AS role_catalog
    WHERE role_catalog.rolname = ANY (v_api_roles)
  )
  SELECT
    v_runtime_role_oid IS NOT NULL
    AND (SELECT pg_catalog.count(*) FROM app_relations) = pg_catalog.cardinality(v_expected_tables)
    AND (SELECT pg_catalog.count(*) FROM api_roles) = pg_catalog.cardinality(v_api_roles)
    AND NOT EXISTS (
      SELECT 1
      FROM app_relations
      CROSS JOIN api_roles
      WHERE pg_catalog.has_table_privilege(api_roles.oid, app_relations.oid, 'SELECT'::pg_catalog.text)
         OR pg_catalog.has_table_privilege(api_roles.oid, app_relations.oid, 'INSERT'::pg_catalog.text)
         OR pg_catalog.has_table_privilege(api_roles.oid, app_relations.oid, 'UPDATE'::pg_catalog.text)
         OR pg_catalog.has_table_privilege(api_roles.oid, app_relations.oid, 'DELETE'::pg_catalog.text)
         OR pg_catalog.has_table_privilege(api_roles.oid, app_relations.oid, 'TRUNCATE'::pg_catalog.text)
         OR pg_catalog.has_table_privilege(api_roles.oid, app_relations.oid, 'REFERENCES'::pg_catalog.text)
         OR pg_catalog.has_table_privilege(api_roles.oid, app_relations.oid, 'TRIGGER'::pg_catalog.text)
    )
    AND NOT EXISTS (
      SELECT 1
      FROM app_relations
      CROSS JOIN LATERAL pg_catalog.aclexplode(app_relations.relacl) AS acl_entry
      WHERE acl_entry.grantee = 0
    )
    AND NOT EXISTS (
      WITH expected_dml(table_name, privileges) AS (VALUES
        ('_dataMigrations'::text, ARRAY['SELECT'::text]),
        ('accountSuspensions'::text, ARRAY['SELECT'::text, 'INSERT'::text, 'DELETE'::text]),
        ('activeHostLeases'::text, ARRAY['SELECT'::text, 'INSERT'::text, 'UPDATE'::text, 'DELETE'::text]),
        ('activityCirclePreferences'::text, ARRAY['SELECT'::text, 'INSERT'::text, 'UPDATE'::text, 'DELETE'::text]),
        ('activityItems'::text, ARRAY['SELECT'::text, 'INSERT'::text, 'UPDATE'::text, 'DELETE'::text]),
        ('activityPreferences'::text, ARRAY['SELECT'::text, 'INSERT'::text, 'UPDATE'::text, 'DELETE'::text]),
        ('applicationSessions'::text, ARRAY['SELECT'::text, 'INSERT'::text, 'UPDATE'::text, 'DELETE'::text]),
        ('bookmarks'::text, ARRAY['SELECT'::text, 'INSERT'::text, 'UPDATE'::text, 'DELETE'::text]),
        ('circleBans'::text, ARRAY['SELECT'::text, 'INSERT'::text, 'UPDATE'::text, 'DELETE'::text]),
        ('circleInviteAcceptances'::text, ARRAY['SELECT'::text, 'INSERT'::text]),
        ('circleInvites'::text, ARRAY['SELECT'::text, 'INSERT'::text]),
        ('circleMemberAudit'::text, ARRAY['SELECT'::text, 'INSERT'::text]),
        ('circles'::text, ARRAY['SELECT'::text, 'INSERT'::text, 'UPDATE'::text, 'DELETE'::text]),
        ('comments'::text, ARRAY['SELECT'::text, 'INSERT'::text, 'UPDATE'::text, 'DELETE'::text]),
        ('contentTakedowns'::text, ARRAY['SELECT'::text, 'INSERT'::text, 'UPDATE'::text, 'DELETE'::text]),
        ('conversationParticipants'::text, ARRAY['SELECT'::text, 'INSERT'::text, 'UPDATE'::text, 'DELETE'::text]),
        ('conversations'::text, ARRAY['SELECT'::text, 'INSERT'::text, 'UPDATE'::text, 'DELETE'::text]),
        ('devicePushTokens'::text, ARRAY['SELECT'::text, 'INSERT'::text, 'UPDATE'::text, 'DELETE'::text]),
        ('directMessageRequests'::text, ARRAY['SELECT'::text, 'INSERT'::text, 'UPDATE'::text, 'DELETE'::text]),
        ('follows'::text, ARRAY['SELECT'::text, 'INSERT'::text, 'UPDATE'::text, 'DELETE'::text]),
        ('liveChat'::text, ARRAY['SELECT'::text, 'INSERT'::text, 'UPDATE'::text, 'DELETE'::text]),
        ('liveCleanupJobs'::text, ARRAY['SELECT'::text, 'INSERT'::text, 'DELETE'::text]),
        ('liveSignals'::text, ARRAY['SELECT'::text, 'INSERT'::text, 'UPDATE'::text, 'DELETE'::text]),
        ('liveViewerMutes'::text, ARRAY['SELECT'::text, 'INSERT'::text, 'UPDATE'::text, 'DELETE'::text]),
        ('liveViewers'::text, ARRAY['SELECT'::text, 'INSERT'::text, 'UPDATE'::text, 'DELETE'::text]),
        ('mediaDeletionJobs'::text, ARRAY['SELECT'::text, 'INSERT'::text, 'UPDATE'::text, 'DELETE'::text]),
        ('memberships'::text, ARRAY['SELECT'::text, 'INSERT'::text, 'UPDATE'::text, 'DELETE'::text]),
        ('messages'::text, ARRAY['SELECT'::text, 'INSERT'::text, 'UPDATE'::text, 'DELETE'::text]),
        ('moderationActions'::text, ARRAY['SELECT'::text, 'INSERT'::text]),
        ('moderationAppeals'::text, ARRAY['SELECT'::text, 'INSERT'::text, 'UPDATE'::text, 'DELETE'::text]),
        ('moderationCases'::text, ARRAY['SELECT'::text, 'INSERT'::text, 'UPDATE'::text, 'DELETE'::text]),
        ('posts'::text, ARRAY['SELECT'::text, 'INSERT'::text, 'UPDATE'::text, 'DELETE'::text]),
        ('postShares'::text, ARRAY['SELECT'::text, 'INSERT'::text, 'DELETE'::text]),
        ('postVideoPosters'::text, ARRAY['SELECT'::text, 'INSERT'::text, 'UPDATE'::text, 'DELETE'::text]),
        ('profiles'::text, ARRAY['SELECT'::text, 'INSERT'::text, 'UPDATE'::text, 'DELETE'::text]),
        ('rateLimitBuckets'::text, ARRAY['SELECT'::text, 'INSERT'::text, 'UPDATE'::text, 'DELETE'::text]),
        ('reactions'::text, ARRAY['SELECT'::text, 'INSERT'::text, 'UPDATE'::text, 'DELETE'::text]),
        ('reports'::text, ARRAY['SELECT'::text, 'INSERT'::text, 'UPDATE'::text, 'DELETE'::text]),
        ('safetyAdminActions'::text, ARRAY['SELECT'::text, 'INSERT'::text]),
        ('safetyReportAttempts'::text, ARRAY['SELECT'::text, 'INSERT'::text]),
        ('safetyReports'::text, ARRAY['SELECT'::text, 'INSERT'::text, 'UPDATE'::text]),
        ('scheduledStreams'::text, ARRAY['SELECT'::text, 'INSERT'::text, 'UPDATE'::text, 'DELETE'::text]),
        ('socialSeedMarkers'::text, ARRAY['SELECT'::text, 'INSERT'::text, 'UPDATE'::text, 'DELETE'::text]),
        ('socialUploads'::text, ARRAY['SELECT'::text, 'INSERT'::text, 'UPDATE'::text, 'DELETE'::text]),
        ('streams'::text, ARRAY['SELECT'::text, 'INSERT'::text, 'UPDATE'::text, 'DELETE'::text]),
        ('teenGraduationChoices'::text, ARRAY['SELECT'::text, 'INSERT'::text, 'UPDATE'::text, 'DELETE'::text]),
        ('teenGraduationReminders'::text, ARRAY['SELECT'::text, 'INSERT'::text, 'UPDATE'::text, 'DELETE'::text]),
        ('userAgeRecords'::text, ARRAY['SELECT'::text, 'INSERT'::text]),
        ('userBlockCutoffs'::text, ARRAY['SELECT'::text, 'INSERT'::text, 'UPDATE'::text, 'DELETE'::text]),
        ('userBlocks'::text, ARRAY['SELECT'::text, 'INSERT'::text, 'UPDATE'::text, 'DELETE'::text]),
        ('userMutes'::text, ARRAY['SELECT'::text, 'INSERT'::text, 'UPDATE'::text, 'DELETE'::text]),
        ('users'::text, ARRAY['SELECT'::text, 'INSERT'::text, 'UPDATE'::text, 'DELETE'::text])
      )
      SELECT 1 FROM app_relations r
      LEFT JOIN expected_dml e ON e.table_name = r.relname
      CROSS JOIN (VALUES ('SELECT'), ('INSERT'), ('UPDATE'), ('DELETE'), ('TRUNCATE'), ('REFERENCES'), ('TRIGGER')) p(privilege)
      WHERE e.table_name IS NULL
         OR pg_catalog.has_table_privilege(v_runtime_role_oid, r.oid, p.privilege) IS DISTINCT FROM (p.privilege = ANY(e.privileges))
    )
    INTO v_table_privileges_ok;

$anchor$;
  -- exact_current_policy_catalog
  v_old_4 constant text := $anchor$  -- DB-14 reconciles the stale one-policy-per-table rule with the reviewed complete
  -- circles_app policy contract. The static values below are derived from
  -- scripts/circles-database-security-contract.mjs POLICY_CONTRACT_VARIANTS and
  -- checked against the 2026-10-27 captured 96-row current catalog. The only
  -- accepted sets are the complete current pre-DB-09 set (96 rows) and the
  -- complete post-DB-09 twelve-group consolidation set (86 app-policy rows).
  -- This is an exact catalog comparison, not a permissive policy-count threshold.
  WITH expected_policies(
    policy_state, table_name, policy_name, expected_roles, expected_command,
    expected_permissive, expected_qualification, expected_with_check
  ) AS (
    VALUES
      ('current_pre_db09'::pg_catalog.text, '_dataMigrations'::pg_catalog.name, 'circles_app_deny_anon_authenticated'::pg_catalog.name, ARRAY['anon'::pg_catalog.name, 'authenticated'::pg_catalog.name]::pg_catalog.name[], '*'::pg_catalog."char", false, 'false'::pg_catalog.text, 'false'::pg_catalog.text),
      ('current_pre_db09'::pg_catalog.text, '_dataMigrations'::pg_catalog.name, 'runtime_data_migrations_read_policy'::pg_catalog.name, ARRAY['circles_app_runtime'::pg_catalog.name]::pg_catalog.name[], 'r'::pg_catalog."char", true, 'true'::pg_catalog.text, NULL::pg_catalog.text),
      ('current_pre_db09'::pg_catalog.text, 'activeHostLeases'::pg_catalog.name, 'circles_admin_native_exec_activehostleases'::pg_catalog.name, ARRAY['circles_admin_native_executor'::pg_catalog.name]::pg_catalog.name[], '*'::pg_catalog."char", true, 'true'::pg_catalog.text, 'true'::pg_catalog.text),
      ('current_pre_db09'::pg_catalog.text, 'activeHostLeases'::pg_catalog.name, 'circles_admin_parity_read_activehostleases'::pg_catalog.name, ARRAY['circles_admin_runtime'::pg_catalog.name]::pg_catalog.name[], 'r'::pg_catalog."char", true, 'true'::pg_catalog.text, NULL::pg_catalog.text),
      ('current_pre_db09'::pg_catalog.text, 'activeHostLeases'::pg_catalog.name, 'circles_app_deny_anon_authenticated'::pg_catalog.name, ARRAY['anon'::pg_catalog.name, 'authenticated'::pg_catalog.name]::pg_catalog.name[], '*'::pg_catalog."char", false, 'false'::pg_catalog.text, 'false'::pg_catalog.text),
      ('current_pre_db09'::pg_catalog.text, 'activeHostLeases'::pg_catalog.name, 'runtime_active_host_leases_policy'::pg_catalog.name, ARRAY['circles_app_runtime'::pg_catalog.name]::pg_catalog.name[], '*'::pg_catalog."char", true, 'true'::pg_catalog.text, 'true'::pg_catalog.text),
      ('current_pre_db09'::pg_catalog.text, 'activityCirclePreferences'::pg_catalog.name, 'circles_admin_native_exec_activitycirclepreferences'::pg_catalog.name, ARRAY['circles_admin_native_executor'::pg_catalog.name]::pg_catalog.name[], '*'::pg_catalog."char", true, 'true'::pg_catalog.text, 'true'::pg_catalog.text),
      ('current_pre_db09'::pg_catalog.text, 'activityCirclePreferences'::pg_catalog.name, 'circles_app_deny_anon_authenticated'::pg_catalog.name, ARRAY['anon'::pg_catalog.name, 'authenticated'::pg_catalog.name]::pg_catalog.name[], '*'::pg_catalog."char", false, 'false'::pg_catalog.text, 'false'::pg_catalog.text),
      ('current_pre_db09'::pg_catalog.text, 'activityCirclePreferences'::pg_catalog.name, 'runtime_activity_circle_preferences_policy'::pg_catalog.name, ARRAY['circles_app_runtime'::pg_catalog.name]::pg_catalog.name[], '*'::pg_catalog."char", true, 'true'::pg_catalog.text, 'true'::pg_catalog.text),
      ('current_pre_db09'::pg_catalog.text, 'activityItems'::pg_catalog.name, 'circles_admin_native_exec_activityitems'::pg_catalog.name, ARRAY['circles_admin_native_executor'::pg_catalog.name]::pg_catalog.name[], '*'::pg_catalog."char", true, 'true'::pg_catalog.text, 'true'::pg_catalog.text),
      ('current_pre_db09'::pg_catalog.text, 'activityItems'::pg_catalog.name, 'circles_admin_parity_read_activityitems'::pg_catalog.name, ARRAY['circles_admin_runtime'::pg_catalog.name]::pg_catalog.name[], 'r'::pg_catalog."char", true, 'true'::pg_catalog.text, NULL::pg_catalog.text),
      ('current_pre_db09'::pg_catalog.text, 'activityItems'::pg_catalog.name, 'circles_app_deny_anon_authenticated'::pg_catalog.name, ARRAY['anon'::pg_catalog.name, 'authenticated'::pg_catalog.name]::pg_catalog.name[], '*'::pg_catalog."char", false, 'false'::pg_catalog.text, 'false'::pg_catalog.text),
      ('current_pre_db09'::pg_catalog.text, 'activityItems'::pg_catalog.name, 'runtime_activity_items_policy'::pg_catalog.name, ARRAY['circles_app_runtime'::pg_catalog.name]::pg_catalog.name[], '*'::pg_catalog."char", true, 'true'::pg_catalog.text, 'true'::pg_catalog.text),
      ('current_pre_db09'::pg_catalog.text, 'activityPreferences'::pg_catalog.name, 'circles_admin_native_exec_activitypreferences'::pg_catalog.name, ARRAY['circles_admin_native_executor'::pg_catalog.name]::pg_catalog.name[], '*'::pg_catalog."char", true, 'true'::pg_catalog.text, 'true'::pg_catalog.text),
      ('current_pre_db09'::pg_catalog.text, 'activityPreferences'::pg_catalog.name, 'circles_app_deny_anon_authenticated'::pg_catalog.name, ARRAY['anon'::pg_catalog.name, 'authenticated'::pg_catalog.name]::pg_catalog.name[], '*'::pg_catalog."char", false, 'false'::pg_catalog.text, 'false'::pg_catalog.text),
      ('current_pre_db09'::pg_catalog.text, 'activityPreferences'::pg_catalog.name, 'runtime_activity_preferences_policy'::pg_catalog.name, ARRAY['circles_app_runtime'::pg_catalog.name]::pg_catalog.name[], '*'::pg_catalog."char", true, 'true'::pg_catalog.text, 'true'::pg_catalog.text),
      ('current_pre_db09'::pg_catalog.text, 'applicationSessions'::pg_catalog.name, 'circles_app_deny_anon_authenticated'::pg_catalog.name, ARRAY['anon'::pg_catalog.name, 'authenticated'::pg_catalog.name]::pg_catalog.name[], '*'::pg_catalog."char", false, 'false'::pg_catalog.text, 'false'::pg_catalog.text),
      ('current_pre_db09'::pg_catalog.text, 'applicationSessions'::pg_catalog.name, 'runtime_application_sessions_policy'::pg_catalog.name, ARRAY['circles_app_runtime'::pg_catalog.name]::pg_catalog.name[], '*'::pg_catalog."char", true, 'true'::pg_catalog.text, 'true'::pg_catalog.text),
      ('current_pre_db09'::pg_catalog.text, 'bookmarks'::pg_catalog.name, 'circles_admin_parity_read_bookmarks'::pg_catalog.name, ARRAY['circles_admin_runtime'::pg_catalog.name]::pg_catalog.name[], 'r'::pg_catalog."char", true, 'true'::pg_catalog.text, NULL::pg_catalog.text),
      ('current_pre_db09'::pg_catalog.text, 'bookmarks'::pg_catalog.name, 'circles_app_deny_anon_authenticated'::pg_catalog.name, ARRAY['anon'::pg_catalog.name, 'authenticated'::pg_catalog.name]::pg_catalog.name[], '*'::pg_catalog."char", false, 'false'::pg_catalog.text, 'false'::pg_catalog.text),
      ('current_pre_db09'::pg_catalog.text, 'bookmarks'::pg_catalog.name, 'runtime_bookmarks_policy'::pg_catalog.name, ARRAY['circles_app_runtime'::pg_catalog.name]::pg_catalog.name[], '*'::pg_catalog."char", true, 'true'::pg_catalog.text, 'true'::pg_catalog.text),
      ('current_pre_db09'::pg_catalog.text, 'circles'::pg_catalog.name, 'circles_admin_native_exec_circles'::pg_catalog.name, ARRAY['circles_admin_native_executor'::pg_catalog.name]::pg_catalog.name[], '*'::pg_catalog."char", true, 'true'::pg_catalog.text, 'true'::pg_catalog.text),
      ('current_pre_db09'::pg_catalog.text, 'circles'::pg_catalog.name, 'circles_admin_parity_read_circles'::pg_catalog.name, ARRAY['circles_admin_runtime'::pg_catalog.name]::pg_catalog.name[], 'r'::pg_catalog."char", true, 'true'::pg_catalog.text, NULL::pg_catalog.text),
      ('current_pre_db09'::pg_catalog.text, 'circles'::pg_catalog.name, 'circles_admin_read_circles'::pg_catalog.name, ARRAY['circles_admin_runtime'::pg_catalog.name]::pg_catalog.name[], 'r'::pg_catalog."char", true, 'true'::pg_catalog.text, NULL::pg_catalog.text),
      ('current_pre_db09'::pg_catalog.text, 'circles'::pg_catalog.name, 'circles_app_deny_anon_authenticated'::pg_catalog.name, ARRAY['anon'::pg_catalog.name, 'authenticated'::pg_catalog.name]::pg_catalog.name[], '*'::pg_catalog."char", false, 'false'::pg_catalog.text, 'false'::pg_catalog.text),
      ('current_pre_db09'::pg_catalog.text, 'circles'::pg_catalog.name, 'runtime_circles_policy'::pg_catalog.name, ARRAY['circles_app_runtime'::pg_catalog.name]::pg_catalog.name[], '*'::pg_catalog."char", true, 'true'::pg_catalog.text, 'true'::pg_catalog.text),
      ('current_pre_db09'::pg_catalog.text, 'comments'::pg_catalog.name, 'circles_admin_parity_read_comments'::pg_catalog.name, ARRAY['circles_admin_runtime'::pg_catalog.name]::pg_catalog.name[], 'r'::pg_catalog."char", true, 'true'::pg_catalog.text, NULL::pg_catalog.text),
      ('current_pre_db09'::pg_catalog.text, 'comments'::pg_catalog.name, 'circles_admin_read_comments'::pg_catalog.name, ARRAY['circles_admin_runtime'::pg_catalog.name]::pg_catalog.name[], 'r'::pg_catalog."char", true, 'true'::pg_catalog.text, NULL::pg_catalog.text),
      ('current_pre_db09'::pg_catalog.text, 'comments'::pg_catalog.name, 'circles_app_deny_anon_authenticated'::pg_catalog.name, ARRAY['anon'::pg_catalog.name, 'authenticated'::pg_catalog.name]::pg_catalog.name[], '*'::pg_catalog."char", false, 'false'::pg_catalog.text, 'false'::pg_catalog.text),
      ('current_pre_db09'::pg_catalog.text, 'comments'::pg_catalog.name, 'runtime_comments_policy'::pg_catalog.name, ARRAY['circles_app_runtime'::pg_catalog.name]::pg_catalog.name[], '*'::pg_catalog."char", true, 'true'::pg_catalog.text, 'true'::pg_catalog.text),
      ('current_pre_db09'::pg_catalog.text, 'conversationParticipants'::pg_catalog.name, 'circles_app_deny_anon_authenticated'::pg_catalog.name, ARRAY['anon'::pg_catalog.name, 'authenticated'::pg_catalog.name]::pg_catalog.name[], '*'::pg_catalog."char", false, 'false'::pg_catalog.text, 'false'::pg_catalog.text),
      ('current_pre_db09'::pg_catalog.text, 'conversationParticipants'::pg_catalog.name, 'runtime_conversation_participants_policy'::pg_catalog.name, ARRAY['circles_app_runtime'::pg_catalog.name]::pg_catalog.name[], '*'::pg_catalog."char", true, 'true'::pg_catalog.text, 'true'::pg_catalog.text),
      ('current_pre_db09'::pg_catalog.text, 'conversations'::pg_catalog.name, 'circles_app_deny_anon_authenticated'::pg_catalog.name, ARRAY['anon'::pg_catalog.name, 'authenticated'::pg_catalog.name]::pg_catalog.name[], '*'::pg_catalog."char", false, 'false'::pg_catalog.text, 'false'::pg_catalog.text),
      ('current_pre_db09'::pg_catalog.text, 'conversations'::pg_catalog.name, 'runtime_conversations_policy'::pg_catalog.name, ARRAY['circles_app_runtime'::pg_catalog.name]::pg_catalog.name[], '*'::pg_catalog."char", true, 'true'::pg_catalog.text, 'true'::pg_catalog.text),
      ('current_pre_db09'::pg_catalog.text, 'follows'::pg_catalog.name, 'circles_admin_parity_read_follows'::pg_catalog.name, ARRAY['circles_admin_runtime'::pg_catalog.name]::pg_catalog.name[], 'r'::pg_catalog."char", true, 'true'::pg_catalog.text, NULL::pg_catalog.text),
      ('current_pre_db09'::pg_catalog.text, 'follows'::pg_catalog.name, 'circles_app_deny_anon_authenticated'::pg_catalog.name, ARRAY['anon'::pg_catalog.name, 'authenticated'::pg_catalog.name]::pg_catalog.name[], '*'::pg_catalog."char", false, 'false'::pg_catalog.text, 'false'::pg_catalog.text),
      ('current_pre_db09'::pg_catalog.text, 'follows'::pg_catalog.name, 'runtime_follows_policy'::pg_catalog.name, ARRAY['circles_app_runtime'::pg_catalog.name]::pg_catalog.name[], '*'::pg_catalog."char", true, 'true'::pg_catalog.text, 'true'::pg_catalog.text),
      ('current_pre_db09'::pg_catalog.text, 'liveChat'::pg_catalog.name, 'circles_admin_parity_read_livechat'::pg_catalog.name, ARRAY['circles_admin_runtime'::pg_catalog.name]::pg_catalog.name[], 'r'::pg_catalog."char", true, 'true'::pg_catalog.text, NULL::pg_catalog.text),
      ('current_pre_db09'::pg_catalog.text, 'liveChat'::pg_catalog.name, 'circles_app_deny_anon_authenticated'::pg_catalog.name, ARRAY['anon'::pg_catalog.name, 'authenticated'::pg_catalog.name]::pg_catalog.name[], '*'::pg_catalog."char", false, 'false'::pg_catalog.text, 'false'::pg_catalog.text),
      ('current_pre_db09'::pg_catalog.text, 'liveChat'::pg_catalog.name, 'runtime_live_chat_policy'::pg_catalog.name, ARRAY['circles_app_runtime'::pg_catalog.name]::pg_catalog.name[], '*'::pg_catalog."char", true, 'true'::pg_catalog.text, 'true'::pg_catalog.text),
      ('current_pre_db09'::pg_catalog.text, 'liveSignals'::pg_catalog.name, 'circles_admin_native_exec_livesignals'::pg_catalog.name, ARRAY['circles_admin_native_executor'::pg_catalog.name]::pg_catalog.name[], '*'::pg_catalog."char", true, 'true'::pg_catalog.text, 'true'::pg_catalog.text),
      ('current_pre_db09'::pg_catalog.text, 'liveSignals'::pg_catalog.name, 'circles_app_deny_anon_authenticated'::pg_catalog.name, ARRAY['anon'::pg_catalog.name, 'authenticated'::pg_catalog.name]::pg_catalog.name[], '*'::pg_catalog."char", false, 'false'::pg_catalog.text, 'false'::pg_catalog.text),
      ('current_pre_db09'::pg_catalog.text, 'liveSignals'::pg_catalog.name, 'runtime_live_signals_policy'::pg_catalog.name, ARRAY['circles_app_runtime'::pg_catalog.name]::pg_catalog.name[], '*'::pg_catalog."char", true, 'true'::pg_catalog.text, 'true'::pg_catalog.text),
      ('current_pre_db09'::pg_catalog.text, 'liveViewers'::pg_catalog.name, 'circles_admin_parity_read_liveviewers'::pg_catalog.name, ARRAY['circles_admin_runtime'::pg_catalog.name]::pg_catalog.name[], 'r'::pg_catalog."char", true, 'true'::pg_catalog.text, NULL::pg_catalog.text),
      ('current_pre_db09'::pg_catalog.text, 'liveViewers'::pg_catalog.name, 'circles_admin_read_liveviewers'::pg_catalog.name, ARRAY['circles_admin_runtime'::pg_catalog.name]::pg_catalog.name[], 'r'::pg_catalog."char", true, 'true'::pg_catalog.text, NULL::pg_catalog.text),
      ('current_pre_db09'::pg_catalog.text, 'liveViewers'::pg_catalog.name, 'circles_app_deny_anon_authenticated'::pg_catalog.name, ARRAY['anon'::pg_catalog.name, 'authenticated'::pg_catalog.name]::pg_catalog.name[], '*'::pg_catalog."char", false, 'false'::pg_catalog.text, 'false'::pg_catalog.text),
      ('current_pre_db09'::pg_catalog.text, 'liveViewers'::pg_catalog.name, 'runtime_live_viewers_policy'::pg_catalog.name, ARRAY['circles_app_runtime'::pg_catalog.name]::pg_catalog.name[], '*'::pg_catalog."char", true, 'true'::pg_catalog.text, 'true'::pg_catalog.text),
      ('current_pre_db09'::pg_catalog.text, 'memberships'::pg_catalog.name, 'circles_admin_native_exec_memberships'::pg_catalog.name, ARRAY['circles_admin_native_executor'::pg_catalog.name]::pg_catalog.name[], '*'::pg_catalog."char", true, 'true'::pg_catalog.text, 'true'::pg_catalog.text),
      ('current_pre_db09'::pg_catalog.text, 'memberships'::pg_catalog.name, 'circles_admin_parity_read_memberships'::pg_catalog.name, ARRAY['circles_admin_runtime'::pg_catalog.name]::pg_catalog.name[], 'r'::pg_catalog."char", true, 'true'::pg_catalog.text, NULL::pg_catalog.text),
      ('current_pre_db09'::pg_catalog.text, 'memberships'::pg_catalog.name, 'circles_admin_read_memberships'::pg_catalog.name, ARRAY['circles_admin_runtime'::pg_catalog.name]::pg_catalog.name[], 'r'::pg_catalog."char", true, 'true'::pg_catalog.text, NULL::pg_catalog.text),
      ('current_pre_db09'::pg_catalog.text, 'memberships'::pg_catalog.name, 'circles_app_deny_anon_authenticated'::pg_catalog.name, ARRAY['anon'::pg_catalog.name, 'authenticated'::pg_catalog.name]::pg_catalog.name[], '*'::pg_catalog."char", false, 'false'::pg_catalog.text, 'false'::pg_catalog.text),
      ('current_pre_db09'::pg_catalog.text, 'memberships'::pg_catalog.name, 'runtime_memberships_policy'::pg_catalog.name, ARRAY['circles_app_runtime'::pg_catalog.name]::pg_catalog.name[], '*'::pg_catalog."char", true, 'true'::pg_catalog.text, 'true'::pg_catalog.text),
      ('current_pre_db09'::pg_catalog.text, 'messages'::pg_catalog.name, 'circles_app_deny_anon_authenticated'::pg_catalog.name, ARRAY['anon'::pg_catalog.name, 'authenticated'::pg_catalog.name]::pg_catalog.name[], '*'::pg_catalog."char", false, 'false'::pg_catalog.text, 'false'::pg_catalog.text),
      ('current_pre_db09'::pg_catalog.text, 'messages'::pg_catalog.name, 'runtime_messages_policy'::pg_catalog.name, ARRAY['circles_app_runtime'::pg_catalog.name]::pg_catalog.name[], '*'::pg_catalog."char", true, 'true'::pg_catalog.text, 'true'::pg_catalog.text),
      ('current_pre_db09'::pg_catalog.text, 'moderationActions'::pg_catalog.name, 'circles_admin_native_exec_moderationactions'::pg_catalog.name, ARRAY['circles_admin_native_executor'::pg_catalog.name]::pg_catalog.name[], '*'::pg_catalog."char", true, 'true'::pg_catalog.text, 'true'::pg_catalog.text),
      ('current_pre_db09'::pg_catalog.text, 'moderationActions'::pg_catalog.name, 'circles_admin_parity_read_moderationactions'::pg_catalog.name, ARRAY['circles_admin_runtime'::pg_catalog.name]::pg_catalog.name[], 'r'::pg_catalog."char", true, 'true'::pg_catalog.text, NULL::pg_catalog.text),
      ('current_pre_db09'::pg_catalog.text, 'moderationActions'::pg_catalog.name, 'circles_app_deny_anon_authenticated'::pg_catalog.name, ARRAY['anon'::pg_catalog.name, 'authenticated'::pg_catalog.name]::pg_catalog.name[], '*'::pg_catalog."char", false, 'false'::pg_catalog.text, 'false'::pg_catalog.text),
      ('current_pre_db09'::pg_catalog.text, 'moderationActions'::pg_catalog.name, 'runtime_moderation_actions_policy'::pg_catalog.name, ARRAY['circles_app_runtime'::pg_catalog.name]::pg_catalog.name[], '*'::pg_catalog."char", true, 'true'::pg_catalog.text, 'true'::pg_catalog.text),
      ('current_pre_db09'::pg_catalog.text, 'moderationCases'::pg_catalog.name, 'circles_admin_native_exec_moderationcases'::pg_catalog.name, ARRAY['circles_admin_native_executor'::pg_catalog.name]::pg_catalog.name[], '*'::pg_catalog."char", true, 'true'::pg_catalog.text, 'true'::pg_catalog.text),
      ('current_pre_db09'::pg_catalog.text, 'moderationCases'::pg_catalog.name, 'circles_admin_parity_read_moderationcases'::pg_catalog.name, ARRAY['circles_admin_runtime'::pg_catalog.name]::pg_catalog.name[], 'r'::pg_catalog."char", true, 'true'::pg_catalog.text, NULL::pg_catalog.text),
      ('current_pre_db09'::pg_catalog.text, 'moderationCases'::pg_catalog.name, 'circles_app_deny_anon_authenticated'::pg_catalog.name, ARRAY['anon'::pg_catalog.name, 'authenticated'::pg_catalog.name]::pg_catalog.name[], '*'::pg_catalog."char", false, 'false'::pg_catalog.text, 'false'::pg_catalog.text),
      ('current_pre_db09'::pg_catalog.text, 'moderationCases'::pg_catalog.name, 'runtime_moderation_cases_policy'::pg_catalog.name, ARRAY['circles_app_runtime'::pg_catalog.name]::pg_catalog.name[], '*'::pg_catalog."char", true, 'true'::pg_catalog.text, 'true'::pg_catalog.text),
      ('current_pre_db09'::pg_catalog.text, 'posts'::pg_catalog.name, 'circles_admin_native_exec_posts'::pg_catalog.name, ARRAY['circles_admin_native_executor'::pg_catalog.name]::pg_catalog.name[], '*'::pg_catalog."char", true, 'true'::pg_catalog.text, 'true'::pg_catalog.text),
      ('current_pre_db09'::pg_catalog.text, 'posts'::pg_catalog.name, 'circles_admin_parity_read_posts'::pg_catalog.name, ARRAY['circles_admin_runtime'::pg_catalog.name]::pg_catalog.name[], 'r'::pg_catalog."char", true, 'true'::pg_catalog.text, NULL::pg_catalog.text),
      ('current_pre_db09'::pg_catalog.text, 'posts'::pg_catalog.name, 'circles_admin_read_posts'::pg_catalog.name, ARRAY['circles_admin_runtime'::pg_catalog.name]::pg_catalog.name[], 'r'::pg_catalog."char", true, 'true'::pg_catalog.text, NULL::pg_catalog.text),
      ('current_pre_db09'::pg_catalog.text, 'posts'::pg_catalog.name, 'circles_app_deny_anon_authenticated'::pg_catalog.name, ARRAY['anon'::pg_catalog.name, 'authenticated'::pg_catalog.name]::pg_catalog.name[], '*'::pg_catalog."char", false, 'false'::pg_catalog.text, 'false'::pg_catalog.text),
      ('current_pre_db09'::pg_catalog.text, 'posts'::pg_catalog.name, 'runtime_posts_policy'::pg_catalog.name, ARRAY['circles_app_runtime'::pg_catalog.name]::pg_catalog.name[], '*'::pg_catalog."char", true, 'true'::pg_catalog.text, 'true'::pg_catalog.text),
      ('current_pre_db09'::pg_catalog.text, 'profiles'::pg_catalog.name, 'circles_admin_native_exec_profiles'::pg_catalog.name, ARRAY['circles_admin_native_executor'::pg_catalog.name]::pg_catalog.name[], '*'::pg_catalog."char", true, 'true'::pg_catalog.text, 'true'::pg_catalog.text),
      ('current_pre_db09'::pg_catalog.text, 'profiles'::pg_catalog.name, 'circles_admin_parity_read_profiles'::pg_catalog.name, ARRAY['circles_admin_runtime'::pg_catalog.name]::pg_catalog.name[], 'r'::pg_catalog."char", true, 'true'::pg_catalog.text, NULL::pg_catalog.text),
      ('current_pre_db09'::pg_catalog.text, 'profiles'::pg_catalog.name, 'circles_admin_read_profiles'::pg_catalog.name, ARRAY['circles_admin_runtime'::pg_catalog.name]::pg_catalog.name[], 'r'::pg_catalog."char", true, 'true'::pg_catalog.text, NULL::pg_catalog.text),
      ('current_pre_db09'::pg_catalog.text, 'profiles'::pg_catalog.name, 'circles_app_deny_anon_authenticated'::pg_catalog.name, ARRAY['anon'::pg_catalog.name, 'authenticated'::pg_catalog.name]::pg_catalog.name[], '*'::pg_catalog."char", false, 'false'::pg_catalog.text, 'false'::pg_catalog.text),
      ('current_pre_db09'::pg_catalog.text, 'profiles'::pg_catalog.name, 'runtime_profiles_policy'::pg_catalog.name, ARRAY['circles_app_runtime'::pg_catalog.name]::pg_catalog.name[], '*'::pg_catalog."char", true, 'true'::pg_catalog.text, 'true'::pg_catalog.text),
      ('current_pre_db09'::pg_catalog.text, 'reactions'::pg_catalog.name, 'circles_admin_parity_read_reactions'::pg_catalog.name, ARRAY['circles_admin_runtime'::pg_catalog.name]::pg_catalog.name[], 'r'::pg_catalog."char", true, 'true'::pg_catalog.text, NULL::pg_catalog.text),
      ('current_pre_db09'::pg_catalog.text, 'reactions'::pg_catalog.name, 'circles_admin_read_reactions'::pg_catalog.name, ARRAY['circles_admin_runtime'::pg_catalog.name]::pg_catalog.name[], 'r'::pg_catalog."char", true, 'true'::pg_catalog.text, NULL::pg_catalog.text),
      ('current_pre_db09'::pg_catalog.text, 'reactions'::pg_catalog.name, 'circles_app_deny_anon_authenticated'::pg_catalog.name, ARRAY['anon'::pg_catalog.name, 'authenticated'::pg_catalog.name]::pg_catalog.name[], '*'::pg_catalog."char", false, 'false'::pg_catalog.text, 'false'::pg_catalog.text),
      ('current_pre_db09'::pg_catalog.text, 'reactions'::pg_catalog.name, 'runtime_reactions_policy'::pg_catalog.name, ARRAY['circles_app_runtime'::pg_catalog.name]::pg_catalog.name[], '*'::pg_catalog."char", true, 'true'::pg_catalog.text, 'true'::pg_catalog.text),
      ('current_pre_db09'::pg_catalog.text, 'reports'::pg_catalog.name, 'circles_admin_parity_read_reports'::pg_catalog.name, ARRAY['circles_admin_runtime'::pg_catalog.name]::pg_catalog.name[], 'r'::pg_catalog."char", true, 'true'::pg_catalog.text, NULL::pg_catalog.text),
      ('current_pre_db09'::pg_catalog.text, 'reports'::pg_catalog.name, 'circles_admin_read_reports'::pg_catalog.name, ARRAY['circles_admin_runtime'::pg_catalog.name]::pg_catalog.name[], 'r'::pg_catalog."char", true, 'true'::pg_catalog.text, NULL::pg_catalog.text),
      ('current_pre_db09'::pg_catalog.text, 'reports'::pg_catalog.name, 'circles_app_deny_anon_authenticated'::pg_catalog.name, ARRAY['anon'::pg_catalog.name, 'authenticated'::pg_catalog.name]::pg_catalog.name[], '*'::pg_catalog."char", false, 'false'::pg_catalog.text, 'false'::pg_catalog.text),
      ('current_pre_db09'::pg_catalog.text, 'reports'::pg_catalog.name, 'runtime_reports_policy'::pg_catalog.name, ARRAY['circles_app_runtime'::pg_catalog.name]::pg_catalog.name[], '*'::pg_catalog."char", true, 'true'::pg_catalog.text, 'true'::pg_catalog.text),
      ('current_pre_db09'::pg_catalog.text, 'socialSeedMarkers'::pg_catalog.name, 'circles_app_deny_anon_authenticated'::pg_catalog.name, ARRAY['anon'::pg_catalog.name, 'authenticated'::pg_catalog.name]::pg_catalog.name[], '*'::pg_catalog."char", false, 'false'::pg_catalog.text, 'false'::pg_catalog.text),
      ('current_pre_db09'::pg_catalog.text, 'socialSeedMarkers'::pg_catalog.name, 'runtime_social_seed_markers_policy'::pg_catalog.name, ARRAY['circles_app_runtime'::pg_catalog.name]::pg_catalog.name[], '*'::pg_catalog."char", true, 'true'::pg_catalog.text, 'true'::pg_catalog.text),
      ('current_pre_db09'::pg_catalog.text, 'socialUploads'::pg_catalog.name, 'circles_admin_parity_read_socialuploads'::pg_catalog.name, ARRAY['circles_admin_runtime'::pg_catalog.name]::pg_catalog.name[], 'r'::pg_catalog."char", true, 'true'::pg_catalog.text, NULL::pg_catalog.text),
      ('current_pre_db09'::pg_catalog.text, 'socialUploads'::pg_catalog.name, 'circles_app_deny_anon_authenticated'::pg_catalog.name, ARRAY['anon'::pg_catalog.name, 'authenticated'::pg_catalog.name]::pg_catalog.name[], '*'::pg_catalog."char", false, 'false'::pg_catalog.text, 'false'::pg_catalog.text),
      ('current_pre_db09'::pg_catalog.text, 'socialUploads'::pg_catalog.name, 'runtime_social_uploads_policy'::pg_catalog.name, ARRAY['circles_app_runtime'::pg_catalog.name]::pg_catalog.name[], '*'::pg_catalog."char", true, 'true'::pg_catalog.text, 'true'::pg_catalog.text),
      ('current_pre_db09'::pg_catalog.text, 'streams'::pg_catalog.name, 'circles_admin_native_exec_streams'::pg_catalog.name, ARRAY['circles_admin_native_executor'::pg_catalog.name]::pg_catalog.name[], '*'::pg_catalog."char", true, 'true'::pg_catalog.text, 'true'::pg_catalog.text),
      ('current_pre_db09'::pg_catalog.text, 'streams'::pg_catalog.name, 'circles_admin_parity_read_streams'::pg_catalog.name, ARRAY['circles_admin_runtime'::pg_catalog.name]::pg_catalog.name[], 'r'::pg_catalog."char", true, 'true'::pg_catalog.text, NULL::pg_catalog.text),
      ('current_pre_db09'::pg_catalog.text, 'streams'::pg_catalog.name, 'circles_admin_read_streams'::pg_catalog.name, ARRAY['circles_admin_runtime'::pg_catalog.name]::pg_catalog.name[], 'r'::pg_catalog."char", true, 'true'::pg_catalog.text, NULL::pg_catalog.text),
      ('current_pre_db09'::pg_catalog.text, 'streams'::pg_catalog.name, 'circles_app_deny_anon_authenticated'::pg_catalog.name, ARRAY['anon'::pg_catalog.name, 'authenticated'::pg_catalog.name]::pg_catalog.name[], '*'::pg_catalog."char", false, 'false'::pg_catalog.text, 'false'::pg_catalog.text),
      ('current_pre_db09'::pg_catalog.text, 'streams'::pg_catalog.name, 'runtime_streams_policy'::pg_catalog.name, ARRAY['circles_app_runtime'::pg_catalog.name]::pg_catalog.name[], '*'::pg_catalog."char", true, 'true'::pg_catalog.text, 'true'::pg_catalog.text),
      ('current_pre_db09'::pg_catalog.text, 'users'::pg_catalog.name, 'circles_admin_native_exec_users'::pg_catalog.name, ARRAY['circles_admin_native_executor'::pg_catalog.name]::pg_catalog.name[], '*'::pg_catalog."char", true, 'true'::pg_catalog.text, 'true'::pg_catalog.text),
      ('current_pre_db09'::pg_catalog.text, 'users'::pg_catalog.name, 'circles_admin_native_users_lock_only'::pg_catalog.name, ARRAY['circles_admin_native_executor'::pg_catalog.name]::pg_catalog.name[], 'w'::pg_catalog."char", false, 'true'::pg_catalog.text, 'false'::pg_catalog.text),
      ('current_pre_db09'::pg_catalog.text, 'users'::pg_catalog.name, 'circles_admin_parity_read_users'::pg_catalog.name, ARRAY['circles_admin_runtime'::pg_catalog.name]::pg_catalog.name[], 'r'::pg_catalog."char", true, 'true'::pg_catalog.text, NULL::pg_catalog.text),
      ('current_pre_db09'::pg_catalog.text, 'users'::pg_catalog.name, 'circles_admin_read_users'::pg_catalog.name, ARRAY['circles_admin_runtime'::pg_catalog.name]::pg_catalog.name[], 'r'::pg_catalog."char", true, 'true'::pg_catalog.text, NULL::pg_catalog.text),
      ('current_pre_db09'::pg_catalog.text, 'users'::pg_catalog.name, 'circles_app_deny_anon_authenticated'::pg_catalog.name, ARRAY['anon'::pg_catalog.name, 'authenticated'::pg_catalog.name]::pg_catalog.name[], '*'::pg_catalog."char", false, 'false'::pg_catalog.text, 'false'::pg_catalog.text),
      ('current_pre_db09'::pg_catalog.text, 'users'::pg_catalog.name, 'runtime_users_policy'::pg_catalog.name, ARRAY['circles_app_runtime'::pg_catalog.name]::pg_catalog.name[], '*'::pg_catalog."char", true, 'true'::pg_catalog.text, 'true'::pg_catalog.text),
      ('post_db09_12_group_consolidation'::pg_catalog.text, '_dataMigrations'::pg_catalog.name, 'circles_app_deny_anon_authenticated'::pg_catalog.name, ARRAY['anon'::pg_catalog.name, 'authenticated'::pg_catalog.name]::pg_catalog.name[], '*'::pg_catalog."char", false, 'false'::pg_catalog.text, 'false'::pg_catalog.text),
      ('post_db09_12_group_consolidation'::pg_catalog.text, '_dataMigrations'::pg_catalog.name, 'runtime_data_migrations_read_policy'::pg_catalog.name, ARRAY['circles_app_runtime'::pg_catalog.name]::pg_catalog.name[], 'r'::pg_catalog."char", true, 'true'::pg_catalog.text, NULL::pg_catalog.text),
      ('post_db09_12_group_consolidation'::pg_catalog.text, 'activeHostLeases'::pg_catalog.name, 'circles_admin_native_exec_activehostleases'::pg_catalog.name, ARRAY['circles_admin_native_executor'::pg_catalog.name]::pg_catalog.name[], '*'::pg_catalog."char", true, 'true'::pg_catalog.text, 'true'::pg_catalog.text),
      ('post_db09_12_group_consolidation'::pg_catalog.text, 'activeHostLeases'::pg_catalog.name, 'circles_admin_parity_read_activehostleases'::pg_catalog.name, ARRAY['circles_admin_runtime'::pg_catalog.name]::pg_catalog.name[], 'r'::pg_catalog."char", true, 'true'::pg_catalog.text, NULL::pg_catalog.text),
      ('post_db09_12_group_consolidation'::pg_catalog.text, 'activeHostLeases'::pg_catalog.name, 'circles_app_deny_anon_authenticated'::pg_catalog.name, ARRAY['anon'::pg_catalog.name, 'authenticated'::pg_catalog.name]::pg_catalog.name[], '*'::pg_catalog."char", false, 'false'::pg_catalog.text, 'false'::pg_catalog.text),
      ('post_db09_12_group_consolidation'::pg_catalog.text, 'activeHostLeases'::pg_catalog.name, 'runtime_active_host_leases_policy'::pg_catalog.name, ARRAY['circles_app_runtime'::pg_catalog.name]::pg_catalog.name[], '*'::pg_catalog."char", true, 'true'::pg_catalog.text, 'true'::pg_catalog.text),
      ('post_db09_12_group_consolidation'::pg_catalog.text, 'activityCirclePreferences'::pg_catalog.name, 'circles_admin_native_exec_activitycirclepreferences'::pg_catalog.name, ARRAY['circles_admin_native_executor'::pg_catalog.name]::pg_catalog.name[], '*'::pg_catalog."char", true, 'true'::pg_catalog.text, 'true'::pg_catalog.text),
      ('post_db09_12_group_consolidation'::pg_catalog.text, 'activityCirclePreferences'::pg_catalog.name, 'circles_app_deny_anon_authenticated'::pg_catalog.name, ARRAY['anon'::pg_catalog.name, 'authenticated'::pg_catalog.name]::pg_catalog.name[], '*'::pg_catalog."char", false, 'false'::pg_catalog.text, 'false'::pg_catalog.text),
      ('post_db09_12_group_consolidation'::pg_catalog.text, 'activityCirclePreferences'::pg_catalog.name, 'runtime_activity_circle_preferences_policy'::pg_catalog.name, ARRAY['circles_app_runtime'::pg_catalog.name]::pg_catalog.name[], '*'::pg_catalog."char", true, 'true'::pg_catalog.text, 'true'::pg_catalog.text),
      ('post_db09_12_group_consolidation'::pg_catalog.text, 'activityItems'::pg_catalog.name, 'circles_admin_native_exec_activityitems'::pg_catalog.name, ARRAY['circles_admin_native_executor'::pg_catalog.name]::pg_catalog.name[], '*'::pg_catalog."char", true, 'true'::pg_catalog.text, 'true'::pg_catalog.text),
      ('post_db09_12_group_consolidation'::pg_catalog.text, 'activityItems'::pg_catalog.name, 'circles_admin_parity_read_activityitems'::pg_catalog.name, ARRAY['circles_admin_runtime'::pg_catalog.name]::pg_catalog.name[], 'r'::pg_catalog."char", true, 'true'::pg_catalog.text, NULL::pg_catalog.text),
      ('post_db09_12_group_consolidation'::pg_catalog.text, 'activityItems'::pg_catalog.name, 'circles_app_deny_anon_authenticated'::pg_catalog.name, ARRAY['anon'::pg_catalog.name, 'authenticated'::pg_catalog.name]::pg_catalog.name[], '*'::pg_catalog."char", false, 'false'::pg_catalog.text, 'false'::pg_catalog.text),
      ('post_db09_12_group_consolidation'::pg_catalog.text, 'activityItems'::pg_catalog.name, 'runtime_activity_items_policy'::pg_catalog.name, ARRAY['circles_app_runtime'::pg_catalog.name]::pg_catalog.name[], '*'::pg_catalog."char", true, 'true'::pg_catalog.text, 'true'::pg_catalog.text),
      ('post_db09_12_group_consolidation'::pg_catalog.text, 'activityPreferences'::pg_catalog.name, 'circles_admin_native_exec_activitypreferences'::pg_catalog.name, ARRAY['circles_admin_native_executor'::pg_catalog.name]::pg_catalog.name[], '*'::pg_catalog."char", true, 'true'::pg_catalog.text, 'true'::pg_catalog.text),
      ('post_db09_12_group_consolidation'::pg_catalog.text, 'activityPreferences'::pg_catalog.name, 'circles_app_deny_anon_authenticated'::pg_catalog.name, ARRAY['anon'::pg_catalog.name, 'authenticated'::pg_catalog.name]::pg_catalog.name[], '*'::pg_catalog."char", false, 'false'::pg_catalog.text, 'false'::pg_catalog.text),
      ('post_db09_12_group_consolidation'::pg_catalog.text, 'activityPreferences'::pg_catalog.name, 'runtime_activity_preferences_policy'::pg_catalog.name, ARRAY['circles_app_runtime'::pg_catalog.name]::pg_catalog.name[], '*'::pg_catalog."char", true, 'true'::pg_catalog.text, 'true'::pg_catalog.text),
      ('post_db09_12_group_consolidation'::pg_catalog.text, 'applicationSessions'::pg_catalog.name, 'circles_app_deny_anon_authenticated'::pg_catalog.name, ARRAY['anon'::pg_catalog.name, 'authenticated'::pg_catalog.name]::pg_catalog.name[], '*'::pg_catalog."char", false, 'false'::pg_catalog.text, 'false'::pg_catalog.text),
      ('post_db09_12_group_consolidation'::pg_catalog.text, 'applicationSessions'::pg_catalog.name, 'runtime_application_sessions_policy'::pg_catalog.name, ARRAY['circles_app_runtime'::pg_catalog.name]::pg_catalog.name[], '*'::pg_catalog."char", true, 'true'::pg_catalog.text, 'true'::pg_catalog.text),
      ('post_db09_12_group_consolidation'::pg_catalog.text, 'bookmarks'::pg_catalog.name, 'circles_admin_parity_read_bookmarks'::pg_catalog.name, ARRAY['circles_admin_runtime'::pg_catalog.name]::pg_catalog.name[], 'r'::pg_catalog."char", true, 'true'::pg_catalog.text, NULL::pg_catalog.text),
      ('post_db09_12_group_consolidation'::pg_catalog.text, 'bookmarks'::pg_catalog.name, 'circles_app_deny_anon_authenticated'::pg_catalog.name, ARRAY['anon'::pg_catalog.name, 'authenticated'::pg_catalog.name]::pg_catalog.name[], '*'::pg_catalog."char", false, 'false'::pg_catalog.text, 'false'::pg_catalog.text),
      ('post_db09_12_group_consolidation'::pg_catalog.text, 'bookmarks'::pg_catalog.name, 'runtime_bookmarks_policy'::pg_catalog.name, ARRAY['circles_app_runtime'::pg_catalog.name]::pg_catalog.name[], '*'::pg_catalog."char", true, 'true'::pg_catalog.text, 'true'::pg_catalog.text),
      ('post_db09_12_group_consolidation'::pg_catalog.text, 'circles'::pg_catalog.name, 'circles_admin_native_exec_circles'::pg_catalog.name, ARRAY['circles_admin_native_executor'::pg_catalog.name]::pg_catalog.name[], '*'::pg_catalog."char", true, 'true'::pg_catalog.text, 'true'::pg_catalog.text),
      ('post_db09_12_group_consolidation'::pg_catalog.text, 'circles'::pg_catalog.name, 'circles_admin_read_circles'::pg_catalog.name, ARRAY['circles_admin_runtime'::pg_catalog.name]::pg_catalog.name[], 'r'::pg_catalog."char", true, 'true'::pg_catalog.text, NULL::pg_catalog.text),
      ('post_db09_12_group_consolidation'::pg_catalog.text, 'circles'::pg_catalog.name, 'circles_app_deny_anon_authenticated'::pg_catalog.name, ARRAY['anon'::pg_catalog.name, 'authenticated'::pg_catalog.name]::pg_catalog.name[], '*'::pg_catalog."char", false, 'false'::pg_catalog.text, 'false'::pg_catalog.text),
      ('post_db09_12_group_consolidation'::pg_catalog.text, 'circles'::pg_catalog.name, 'runtime_circles_policy'::pg_catalog.name, ARRAY['circles_app_runtime'::pg_catalog.name]::pg_catalog.name[], '*'::pg_catalog."char", true, 'true'::pg_catalog.text, 'true'::pg_catalog.text),
      ('post_db09_12_group_consolidation'::pg_catalog.text, 'comments'::pg_catalog.name, 'circles_admin_read_comments'::pg_catalog.name, ARRAY['circles_admin_runtime'::pg_catalog.name]::pg_catalog.name[], 'r'::pg_catalog."char", true, 'true'::pg_catalog.text, NULL::pg_catalog.text),
      ('post_db09_12_group_consolidation'::pg_catalog.text, 'comments'::pg_catalog.name, 'circles_app_deny_anon_authenticated'::pg_catalog.name, ARRAY['anon'::pg_catalog.name, 'authenticated'::pg_catalog.name]::pg_catalog.name[], '*'::pg_catalog."char", false, 'false'::pg_catalog.text, 'false'::pg_catalog.text),
      ('post_db09_12_group_consolidation'::pg_catalog.text, 'comments'::pg_catalog.name, 'runtime_comments_policy'::pg_catalog.name, ARRAY['circles_app_runtime'::pg_catalog.name]::pg_catalog.name[], '*'::pg_catalog."char", true, 'true'::pg_catalog.text, 'true'::pg_catalog.text),
      ('post_db09_12_group_consolidation'::pg_catalog.text, 'conversationParticipants'::pg_catalog.name, 'circles_app_deny_anon_authenticated'::pg_catalog.name, ARRAY['anon'::pg_catalog.name, 'authenticated'::pg_catalog.name]::pg_catalog.name[], '*'::pg_catalog."char", false, 'false'::pg_catalog.text, 'false'::pg_catalog.text),
      ('post_db09_12_group_consolidation'::pg_catalog.text, 'conversationParticipants'::pg_catalog.name, 'runtime_conversation_participants_policy'::pg_catalog.name, ARRAY['circles_app_runtime'::pg_catalog.name]::pg_catalog.name[], '*'::pg_catalog."char", true, 'true'::pg_catalog.text, 'true'::pg_catalog.text),
      ('post_db09_12_group_consolidation'::pg_catalog.text, 'conversations'::pg_catalog.name, 'circles_app_deny_anon_authenticated'::pg_catalog.name, ARRAY['anon'::pg_catalog.name, 'authenticated'::pg_catalog.name]::pg_catalog.name[], '*'::pg_catalog."char", false, 'false'::pg_catalog.text, 'false'::pg_catalog.text),
      ('post_db09_12_group_consolidation'::pg_catalog.text, 'conversations'::pg_catalog.name, 'runtime_conversations_policy'::pg_catalog.name, ARRAY['circles_app_runtime'::pg_catalog.name]::pg_catalog.name[], '*'::pg_catalog."char", true, 'true'::pg_catalog.text, 'true'::pg_catalog.text),
      ('post_db09_12_group_consolidation'::pg_catalog.text, 'follows'::pg_catalog.name, 'circles_admin_parity_read_follows'::pg_catalog.name, ARRAY['circles_admin_runtime'::pg_catalog.name]::pg_catalog.name[], 'r'::pg_catalog."char", true, 'true'::pg_catalog.text, NULL::pg_catalog.text),
      ('post_db09_12_group_consolidation'::pg_catalog.text, 'follows'::pg_catalog.name, 'circles_app_deny_anon_authenticated'::pg_catalog.name, ARRAY['anon'::pg_catalog.name, 'authenticated'::pg_catalog.name]::pg_catalog.name[], '*'::pg_catalog."char", false, 'false'::pg_catalog.text, 'false'::pg_catalog.text),
      ('post_db09_12_group_consolidation'::pg_catalog.text, 'follows'::pg_catalog.name, 'runtime_follows_policy'::pg_catalog.name, ARRAY['circles_app_runtime'::pg_catalog.name]::pg_catalog.name[], '*'::pg_catalog."char", true, 'true'::pg_catalog.text, 'true'::pg_catalog.text),
      ('post_db09_12_group_consolidation'::pg_catalog.text, 'liveChat'::pg_catalog.name, 'circles_admin_parity_read_livechat'::pg_catalog.name, ARRAY['circles_admin_runtime'::pg_catalog.name]::pg_catalog.name[], 'r'::pg_catalog."char", true, 'true'::pg_catalog.text, NULL::pg_catalog.text),
      ('post_db09_12_group_consolidation'::pg_catalog.text, 'liveChat'::pg_catalog.name, 'circles_app_deny_anon_authenticated'::pg_catalog.name, ARRAY['anon'::pg_catalog.name, 'authenticated'::pg_catalog.name]::pg_catalog.name[], '*'::pg_catalog."char", false, 'false'::pg_catalog.text, 'false'::pg_catalog.text),
      ('post_db09_12_group_consolidation'::pg_catalog.text, 'liveChat'::pg_catalog.name, 'runtime_live_chat_policy'::pg_catalog.name, ARRAY['circles_app_runtime'::pg_catalog.name]::pg_catalog.name[], '*'::pg_catalog."char", true, 'true'::pg_catalog.text, 'true'::pg_catalog.text),
      ('post_db09_12_group_consolidation'::pg_catalog.text, 'liveSignals'::pg_catalog.name, 'circles_admin_native_exec_livesignals'::pg_catalog.name, ARRAY['circles_admin_native_executor'::pg_catalog.name]::pg_catalog.name[], '*'::pg_catalog."char", true, 'true'::pg_catalog.text, 'true'::pg_catalog.text),
      ('post_db09_12_group_consolidation'::pg_catalog.text, 'liveSignals'::pg_catalog.name, 'circles_app_deny_anon_authenticated'::pg_catalog.name, ARRAY['anon'::pg_catalog.name, 'authenticated'::pg_catalog.name]::pg_catalog.name[], '*'::pg_catalog."char", false, 'false'::pg_catalog.text, 'false'::pg_catalog.text),
      ('post_db09_12_group_consolidation'::pg_catalog.text, 'liveSignals'::pg_catalog.name, 'runtime_live_signals_policy'::pg_catalog.name, ARRAY['circles_app_runtime'::pg_catalog.name]::pg_catalog.name[], '*'::pg_catalog."char", true, 'true'::pg_catalog.text, 'true'::pg_catalog.text),
      ('post_db09_12_group_consolidation'::pg_catalog.text, 'liveViewers'::pg_catalog.name, 'circles_admin_read_liveviewers'::pg_catalog.name, ARRAY['circles_admin_runtime'::pg_catalog.name]::pg_catalog.name[], 'r'::pg_catalog."char", true, 'true'::pg_catalog.text, NULL::pg_catalog.text),
      ('post_db09_12_group_consolidation'::pg_catalog.text, 'liveViewers'::pg_catalog.name, 'circles_app_deny_anon_authenticated'::pg_catalog.name, ARRAY['anon'::pg_catalog.name, 'authenticated'::pg_catalog.name]::pg_catalog.name[], '*'::pg_catalog."char", false, 'false'::pg_catalog.text, 'false'::pg_catalog.text),
      ('post_db09_12_group_consolidation'::pg_catalog.text, 'liveViewers'::pg_catalog.name, 'runtime_live_viewers_policy'::pg_catalog.name, ARRAY['circles_app_runtime'::pg_catalog.name]::pg_catalog.name[], '*'::pg_catalog."char", true, 'true'::pg_catalog.text, 'true'::pg_catalog.text),
      ('post_db09_12_group_consolidation'::pg_catalog.text, 'memberships'::pg_catalog.name, 'circles_admin_native_exec_memberships'::pg_catalog.name, ARRAY['circles_admin_native_executor'::pg_catalog.name]::pg_catalog.name[], '*'::pg_catalog."char", true, 'true'::pg_catalog.text, 'true'::pg_catalog.text),
      ('post_db09_12_group_consolidation'::pg_catalog.text, 'memberships'::pg_catalog.name, 'circles_admin_read_memberships'::pg_catalog.name, ARRAY['circles_admin_runtime'::pg_catalog.name]::pg_catalog.name[], 'r'::pg_catalog."char", true, 'true'::pg_catalog.text, NULL::pg_catalog.text),
      ('post_db09_12_group_consolidation'::pg_catalog.text, 'memberships'::pg_catalog.name, 'circles_app_deny_anon_authenticated'::pg_catalog.name, ARRAY['anon'::pg_catalog.name, 'authenticated'::pg_catalog.name]::pg_catalog.name[], '*'::pg_catalog."char", false, 'false'::pg_catalog.text, 'false'::pg_catalog.text),
      ('post_db09_12_group_consolidation'::pg_catalog.text, 'memberships'::pg_catalog.name, 'runtime_memberships_policy'::pg_catalog.name, ARRAY['circles_app_runtime'::pg_catalog.name]::pg_catalog.name[], '*'::pg_catalog."char", true, 'true'::pg_catalog.text, 'true'::pg_catalog.text),
      ('post_db09_12_group_consolidation'::pg_catalog.text, 'messages'::pg_catalog.name, 'circles_app_deny_anon_authenticated'::pg_catalog.name, ARRAY['anon'::pg_catalog.name, 'authenticated'::pg_catalog.name]::pg_catalog.name[], '*'::pg_catalog."char", false, 'false'::pg_catalog.text, 'false'::pg_catalog.text),
      ('post_db09_12_group_consolidation'::pg_catalog.text, 'messages'::pg_catalog.name, 'runtime_messages_policy'::pg_catalog.name, ARRAY['circles_app_runtime'::pg_catalog.name]::pg_catalog.name[], '*'::pg_catalog."char", true, 'true'::pg_catalog.text, 'true'::pg_catalog.text),
      ('post_db09_12_group_consolidation'::pg_catalog.text, 'moderationActions'::pg_catalog.name, 'circles_admin_native_exec_moderationactions'::pg_catalog.name, ARRAY['circles_admin_native_executor'::pg_catalog.name]::pg_catalog.name[], '*'::pg_catalog."char", true, 'true'::pg_catalog.text, 'true'::pg_catalog.text),
      ('post_db09_12_group_consolidation'::pg_catalog.text, 'moderationActions'::pg_catalog.name, 'circles_admin_parity_read_moderationactions'::pg_catalog.name, ARRAY['circles_admin_runtime'::pg_catalog.name]::pg_catalog.name[], 'r'::pg_catalog."char", true, 'true'::pg_catalog.text, NULL::pg_catalog.text),
      ('post_db09_12_group_consolidation'::pg_catalog.text, 'moderationActions'::pg_catalog.name, 'circles_app_deny_anon_authenticated'::pg_catalog.name, ARRAY['anon'::pg_catalog.name, 'authenticated'::pg_catalog.name]::pg_catalog.name[], '*'::pg_catalog."char", false, 'false'::pg_catalog.text, 'false'::pg_catalog.text),
      ('post_db09_12_group_consolidation'::pg_catalog.text, 'moderationActions'::pg_catalog.name, 'runtime_moderation_actions_policy'::pg_catalog.name, ARRAY['circles_app_runtime'::pg_catalog.name]::pg_catalog.name[], '*'::pg_catalog."char", true, 'true'::pg_catalog.text, 'true'::pg_catalog.text),
      ('post_db09_12_group_consolidation'::pg_catalog.text, 'moderationCases'::pg_catalog.name, 'circles_admin_native_exec_moderationcases'::pg_catalog.name, ARRAY['circles_admin_native_executor'::pg_catalog.name]::pg_catalog.name[], '*'::pg_catalog."char", true, 'true'::pg_catalog.text, 'true'::pg_catalog.text),
      ('post_db09_12_group_consolidation'::pg_catalog.text, 'moderationCases'::pg_catalog.name, 'circles_admin_parity_read_moderationcases'::pg_catalog.name, ARRAY['circles_admin_runtime'::pg_catalog.name]::pg_catalog.name[], 'r'::pg_catalog."char", true, 'true'::pg_catalog.text, NULL::pg_catalog.text),
      ('post_db09_12_group_consolidation'::pg_catalog.text, 'moderationCases'::pg_catalog.name, 'circles_app_deny_anon_authenticated'::pg_catalog.name, ARRAY['anon'::pg_catalog.name, 'authenticated'::pg_catalog.name]::pg_catalog.name[], '*'::pg_catalog."char", false, 'false'::pg_catalog.text, 'false'::pg_catalog.text),
      ('post_db09_12_group_consolidation'::pg_catalog.text, 'moderationCases'::pg_catalog.name, 'runtime_moderation_cases_policy'::pg_catalog.name, ARRAY['circles_app_runtime'::pg_catalog.name]::pg_catalog.name[], '*'::pg_catalog."char", true, 'true'::pg_catalog.text, 'true'::pg_catalog.text),
      ('post_db09_12_group_consolidation'::pg_catalog.text, 'posts'::pg_catalog.name, 'circles_admin_native_exec_posts'::pg_catalog.name, ARRAY['circles_admin_native_executor'::pg_catalog.name]::pg_catalog.name[], '*'::pg_catalog."char", true, 'true'::pg_catalog.text, 'true'::pg_catalog.text),
      ('post_db09_12_group_consolidation'::pg_catalog.text, 'posts'::pg_catalog.name, 'circles_admin_read_posts'::pg_catalog.name, ARRAY['circles_admin_runtime'::pg_catalog.name]::pg_catalog.name[], 'r'::pg_catalog."char", true, 'true'::pg_catalog.text, NULL::pg_catalog.text),
      ('post_db09_12_group_consolidation'::pg_catalog.text, 'posts'::pg_catalog.name, 'circles_app_deny_anon_authenticated'::pg_catalog.name, ARRAY['anon'::pg_catalog.name, 'authenticated'::pg_catalog.name]::pg_catalog.name[], '*'::pg_catalog."char", false, 'false'::pg_catalog.text, 'false'::pg_catalog.text),
      ('post_db09_12_group_consolidation'::pg_catalog.text, 'posts'::pg_catalog.name, 'runtime_posts_policy'::pg_catalog.name, ARRAY['circles_app_runtime'::pg_catalog.name]::pg_catalog.name[], '*'::pg_catalog."char", true, 'true'::pg_catalog.text, 'true'::pg_catalog.text),
      ('post_db09_12_group_consolidation'::pg_catalog.text, 'profiles'::pg_catalog.name, 'circles_admin_native_exec_profiles'::pg_catalog.name, ARRAY['circles_admin_native_executor'::pg_catalog.name]::pg_catalog.name[], '*'::pg_catalog."char", true, 'true'::pg_catalog.text, 'true'::pg_catalog.text),
      ('post_db09_12_group_consolidation'::pg_catalog.text, 'profiles'::pg_catalog.name, 'circles_admin_read_profiles'::pg_catalog.name, ARRAY['circles_admin_runtime'::pg_catalog.name]::pg_catalog.name[], 'r'::pg_catalog."char", true, 'true'::pg_catalog.text, NULL::pg_catalog.text),
      ('post_db09_12_group_consolidation'::pg_catalog.text, 'profiles'::pg_catalog.name, 'circles_app_deny_anon_authenticated'::pg_catalog.name, ARRAY['anon'::pg_catalog.name, 'authenticated'::pg_catalog.name]::pg_catalog.name[], '*'::pg_catalog."char", false, 'false'::pg_catalog.text, 'false'::pg_catalog.text),
      ('post_db09_12_group_consolidation'::pg_catalog.text, 'profiles'::pg_catalog.name, 'runtime_profiles_policy'::pg_catalog.name, ARRAY['circles_app_runtime'::pg_catalog.name]::pg_catalog.name[], '*'::pg_catalog."char", true, 'true'::pg_catalog.text, 'true'::pg_catalog.text),
      ('post_db09_12_group_consolidation'::pg_catalog.text, 'reactions'::pg_catalog.name, 'circles_admin_read_reactions'::pg_catalog.name, ARRAY['circles_admin_runtime'::pg_catalog.name]::pg_catalog.name[], 'r'::pg_catalog."char", true, 'true'::pg_catalog.text, NULL::pg_catalog.text),
      ('post_db09_12_group_consolidation'::pg_catalog.text, 'reactions'::pg_catalog.name, 'circles_app_deny_anon_authenticated'::pg_catalog.name, ARRAY['anon'::pg_catalog.name, 'authenticated'::pg_catalog.name]::pg_catalog.name[], '*'::pg_catalog."char", false, 'false'::pg_catalog.text, 'false'::pg_catalog.text),
      ('post_db09_12_group_consolidation'::pg_catalog.text, 'reactions'::pg_catalog.name, 'runtime_reactions_policy'::pg_catalog.name, ARRAY['circles_app_runtime'::pg_catalog.name]::pg_catalog.name[], '*'::pg_catalog."char", true, 'true'::pg_catalog.text, 'true'::pg_catalog.text),
      ('post_db09_12_group_consolidation'::pg_catalog.text, 'reports'::pg_catalog.name, 'circles_admin_read_reports'::pg_catalog.name, ARRAY['circles_admin_runtime'::pg_catalog.name]::pg_catalog.name[], 'r'::pg_catalog."char", true, 'true'::pg_catalog.text, NULL::pg_catalog.text),
      ('post_db09_12_group_consolidation'::pg_catalog.text, 'reports'::pg_catalog.name, 'circles_app_deny_anon_authenticated'::pg_catalog.name, ARRAY['anon'::pg_catalog.name, 'authenticated'::pg_catalog.name]::pg_catalog.name[], '*'::pg_catalog."char", false, 'false'::pg_catalog.text, 'false'::pg_catalog.text),
      ('post_db09_12_group_consolidation'::pg_catalog.text, 'reports'::pg_catalog.name, 'runtime_reports_policy'::pg_catalog.name, ARRAY['circles_app_runtime'::pg_catalog.name]::pg_catalog.name[], '*'::pg_catalog."char", true, 'true'::pg_catalog.text, 'true'::pg_catalog.text),
      ('post_db09_12_group_consolidation'::pg_catalog.text, 'socialSeedMarkers'::pg_catalog.name, 'circles_app_deny_anon_authenticated'::pg_catalog.name, ARRAY['anon'::pg_catalog.name, 'authenticated'::pg_catalog.name]::pg_catalog.name[], '*'::pg_catalog."char", false, 'false'::pg_catalog.text, 'false'::pg_catalog.text),
      ('post_db09_12_group_consolidation'::pg_catalog.text, 'socialSeedMarkers'::pg_catalog.name, 'runtime_social_seed_markers_policy'::pg_catalog.name, ARRAY['circles_app_runtime'::pg_catalog.name]::pg_catalog.name[], '*'::pg_catalog."char", true, 'true'::pg_catalog.text, 'true'::pg_catalog.text),
      ('post_db09_12_group_consolidation'::pg_catalog.text, 'socialUploads'::pg_catalog.name, 'circles_admin_parity_read_socialuploads'::pg_catalog.name, ARRAY['circles_admin_runtime'::pg_catalog.name]::pg_catalog.name[], 'r'::pg_catalog."char", true, 'true'::pg_catalog.text, NULL::pg_catalog.text),
      ('post_db09_12_group_consolidation'::pg_catalog.text, 'socialUploads'::pg_catalog.name, 'circles_app_deny_anon_authenticated'::pg_catalog.name, ARRAY['anon'::pg_catalog.name, 'authenticated'::pg_catalog.name]::pg_catalog.name[], '*'::pg_catalog."char", false, 'false'::pg_catalog.text, 'false'::pg_catalog.text),
      ('post_db09_12_group_consolidation'::pg_catalog.text, 'socialUploads'::pg_catalog.name, 'runtime_social_uploads_policy'::pg_catalog.name, ARRAY['circles_app_runtime'::pg_catalog.name]::pg_catalog.name[], '*'::pg_catalog."char", true, 'true'::pg_catalog.text, 'true'::pg_catalog.text),
      ('post_db09_12_group_consolidation'::pg_catalog.text, 'streams'::pg_catalog.name, 'circles_admin_native_exec_streams'::pg_catalog.name, ARRAY['circles_admin_native_executor'::pg_catalog.name]::pg_catalog.name[], '*'::pg_catalog."char", true, 'true'::pg_catalog.text, 'true'::pg_catalog.text),
      ('post_db09_12_group_consolidation'::pg_catalog.text, 'streams'::pg_catalog.name, 'circles_admin_read_streams'::pg_catalog.name, ARRAY['circles_admin_runtime'::pg_catalog.name]::pg_catalog.name[], 'r'::pg_catalog."char", true, 'true'::pg_catalog.text, NULL::pg_catalog.text),
      ('post_db09_12_group_consolidation'::pg_catalog.text, 'streams'::pg_catalog.name, 'circles_app_deny_anon_authenticated'::pg_catalog.name, ARRAY['anon'::pg_catalog.name, 'authenticated'::pg_catalog.name]::pg_catalog.name[], '*'::pg_catalog."char", false, 'false'::pg_catalog.text, 'false'::pg_catalog.text),
      ('post_db09_12_group_consolidation'::pg_catalog.text, 'streams'::pg_catalog.name, 'runtime_streams_policy'::pg_catalog.name, ARRAY['circles_app_runtime'::pg_catalog.name]::pg_catalog.name[], '*'::pg_catalog."char", true, 'true'::pg_catalog.text, 'true'::pg_catalog.text),
      ('post_db09_12_group_consolidation'::pg_catalog.text, 'users'::pg_catalog.name, 'circles_admin_native_exec_users'::pg_catalog.name, ARRAY['circles_admin_native_executor'::pg_catalog.name]::pg_catalog.name[], '*'::pg_catalog."char", true, 'true'::pg_catalog.text, 'true'::pg_catalog.text),
      ('post_db09_12_group_consolidation'::pg_catalog.text, 'users'::pg_catalog.name, 'circles_admin_native_users_lock_only'::pg_catalog.name, ARRAY['circles_admin_native_executor'::pg_catalog.name]::pg_catalog.name[], 'w'::pg_catalog."char", false, 'true'::pg_catalog.text, 'false'::pg_catalog.text),
      ('post_db09_12_group_consolidation'::pg_catalog.text, 'users'::pg_catalog.name, 'circles_admin_read_users'::pg_catalog.name, ARRAY['circles_admin_runtime'::pg_catalog.name]::pg_catalog.name[], 'r'::pg_catalog."char", true, 'true'::pg_catalog.text, NULL::pg_catalog.text),
      ('post_db09_12_group_consolidation'::pg_catalog.text, 'users'::pg_catalog.name, 'circles_app_deny_anon_authenticated'::pg_catalog.name, ARRAY['anon'::pg_catalog.name, 'authenticated'::pg_catalog.name]::pg_catalog.name[], '*'::pg_catalog."char", false, 'false'::pg_catalog.text, 'false'::pg_catalog.text),
      ('post_db09_12_group_consolidation'::pg_catalog.text, 'users'::pg_catalog.name, 'runtime_users_policy'::pg_catalog.name, ARRAY['circles_app_runtime'::pg_catalog.name]::pg_catalog.name[], '*'::pg_catalog."char", true, 'true'::pg_catalog.text, 'true'::pg_catalog.text)
  ), normalized_expected_policies AS (
    SELECT
      expected_policies.policy_state,
      expected_policies.table_name,
      expected_policies.policy_name,
      ARRAY(
        SELECT expected_role.role_name
        FROM pg_catalog.unnest(expected_policies.expected_roles) AS expected_role(role_name)
        ORDER BY expected_role.role_name
      )::pg_catalog.name[] AS roles,
      expected_policies.expected_command AS command,
      expected_policies.expected_permissive AS permissive,
      pg_catalog.regexp_replace(expected_policies.expected_qualification, '[[:space:]]+', ' ', 'g') AS qualification,
      pg_catalog.regexp_replace(expected_policies.expected_with_check, '[[:space:]]+', ' ', 'g') AS with_check
    FROM expected_policies
  ), observed_policy_roles AS (
    SELECT
      policy_catalog.oid AS policy_oid,
      COALESCE(
        pg_catalog.array_agg(role_catalog.rolname ORDER BY role_catalog.rolname)
          FILTER (WHERE role_catalog.oid IS NOT NULL),
        ARRAY[]::pg_catalog.name[]
      ) AS roles
    FROM pg_catalog.pg_policy AS policy_catalog
    LEFT JOIN LATERAL pg_catalog.unnest(policy_catalog.polroles) AS policy_role(role_oid)
      ON true
    LEFT JOIN pg_catalog.pg_roles AS role_catalog
      ON role_catalog.oid = policy_role.role_oid
    GROUP BY policy_catalog.oid
  ), observed_policies AS (
    SELECT
      relation_catalog.relname AS table_name,
      policy_catalog.polname AS policy_name,
      observed_policy_roles.roles,
      policy_catalog.polcmd AS command,
      policy_catalog.polpermissive AS permissive,
      pg_catalog.regexp_replace(
        pg_catalog.pg_get_expr(policy_catalog.polqual, policy_catalog.polrelid),
        '[[:space:]]+', ' ', 'g'
      ) AS qualification,
      pg_catalog.regexp_replace(
        pg_catalog.pg_get_expr(policy_catalog.polwithcheck, policy_catalog.polrelid),
        '[[:space:]]+', ' ', 'g'
      ) AS with_check
    FROM pg_catalog.pg_policy AS policy_catalog
    JOIN pg_catalog.pg_class AS relation_catalog
      ON relation_catalog.oid = policy_catalog.polrelid
    JOIN pg_catalog.pg_namespace AS namespace_catalog
      ON namespace_catalog.oid = relation_catalog.relnamespace
    JOIN observed_policy_roles
      ON observed_policy_roles.policy_oid = policy_catalog.oid
    WHERE namespace_catalog.nspname = 'circles_app'::pg_catalog.name
      AND relation_catalog.relkind IN ('r'::pg_catalog."char", 'p'::pg_catalog."char")
      AND relation_catalog.relname = ANY (v_expected_tables)
  ), allowed_policy_states AS (
    SELECT DISTINCT normalized_expected_policies.policy_state
    FROM normalized_expected_policies
  ), policy_state_matches AS (
    SELECT
      allowed_policy_states.policy_state,
      (SELECT pg_catalog.count(*) FROM observed_policies) = (
        SELECT pg_catalog.count(*)
        FROM normalized_expected_policies
        WHERE normalized_expected_policies.policy_state = allowed_policy_states.policy_state
      )
      AND NOT EXISTS (
        SELECT table_name, policy_name, roles, command, permissive, qualification, with_check
        FROM observed_policies
        EXCEPT ALL
        SELECT table_name, policy_name, roles, command, permissive, qualification, with_check
        FROM normalized_expected_policies
        WHERE normalized_expected_policies.policy_state = allowed_policy_states.policy_state
      )
      AND NOT EXISTS (
        SELECT table_name, policy_name, roles, command, permissive, qualification, with_check
        FROM normalized_expected_policies
        WHERE normalized_expected_policies.policy_state = allowed_policy_states.policy_state
        EXCEPT ALL
        SELECT table_name, policy_name, roles, command, permissive, qualification, with_check
        FROM observed_policies
      ) AS exact_match
    FROM allowed_policy_states
  )
  SELECT
    v_runtime_role_oid IS NOT NULL
    AND (
      SELECT pg_catalog.count(*)
      FROM pg_catalog.pg_roles AS role_catalog
      WHERE role_catalog.rolname IN (
        'anon'::pg_catalog.name,
        'authenticated'::pg_catalog.name,
        'circles_app_runtime'::pg_catalog.name,
        'circles_admin_runtime'::pg_catalog.name,
        'circles_admin_native_executor'::pg_catalog.name
      )
    ) = 5
    AND (
      SELECT pg_catalog.count(DISTINCT normalized_expected_policies.table_name)
      FROM normalized_expected_policies
      WHERE normalized_expected_policies.policy_state = 'current_pre_db09'::pg_catalog.text
    ) = pg_catalog.cardinality(v_expected_tables)
    AND NOT EXISTS (
      SELECT expected_table.table_name
      FROM pg_catalog.unnest(v_expected_tables) AS expected_table(table_name)
      EXCEPT
      SELECT DISTINCT normalized_expected_policies.table_name
      FROM normalized_expected_policies
      WHERE normalized_expected_policies.policy_state = 'current_pre_db09'::pg_catalog.text
    )
    AND COALESCE(
      (SELECT pg_catalog.bool_or(policy_state_matches.exact_match) FROM policy_state_matches),
      false
    )
    INTO v_policies_ok;

$anchor$;
  v_new_4 constant text := $anchor$  -- Complete source-approved current policy set; no policy is installed or normalized here.
  WITH expected_policies(variant, table_name, policy_name, roles, command, permissive, qualification, with_check) AS (VALUES
      ('current_full'::text, 'circleInviteAcceptances'::text, 'circles_app_deny_anon_authenticated'::text, ARRAY['anon'::text::pg_catalog.name, 'authenticated'::text::pg_catalog.name]::text[], '*'::text, false, 'false'::text, 'false'::text),
      ('current_full'::text, 'circleInviteAcceptances'::text, 'circles_app_runtime_all'::text, ARRAY['circles_app_runtime'::text::pg_catalog.name]::text[], '*'::text, true, 'true'::text, 'true'::text),
      ('current_full'::text, 'circleInvites'::text, 'circles_app_deny_anon_authenticated'::text, ARRAY['anon'::text::pg_catalog.name, 'authenticated'::text::pg_catalog.name]::text[], '*'::text, false, 'false'::text, 'false'::text),
      ('current_full'::text, 'circleInvites'::text, 'circles_app_runtime_all'::text, ARRAY['circles_app_runtime'::text::pg_catalog.name]::text[], '*'::text, true, 'true'::text, 'true'::text),
      ('current_full'::text, 'liveCleanupJobs'::text, 'circles_app_deny_anon_authenticated'::text, ARRAY['anon'::text::pg_catalog.name, 'authenticated'::text::pg_catalog.name]::text[], '*'::text, false, 'false'::text, 'false'::text),
      ('current_full'::text, 'liveCleanupJobs'::text, 'runtime_live_cleanup_policy'::text, ARRAY['circles_app_runtime'::text::pg_catalog.name]::text[], '*'::text, true, 'true'::text, 'true'::text),
      ('current_full'::text, 'userAgeRecords'::text, 'age_verification_result_runtime_update'::text, ARRAY['circles_app_runtime'::text::pg_catalog.name]::text[], 'w'::text, false, '((status)::text = ''accepted''::text)'::text, '((status)::text = ''accepted''::text)'::text),
      ('current_full'::text, '_dataMigrations'::text, 'circles_app_deny_anon_authenticated'::text, ARRAY['anon'::text::pg_catalog.name, 'authenticated'::text::pg_catalog.name]::text[], '*'::text, false, 'false'::text, 'false'::text),
      ('current_full'::text, '_dataMigrations'::text, 'runtime_data_migrations_read_policy'::text, ARRAY['circles_app_runtime'::text::pg_catalog.name]::text[], 'r'::text, true, 'true'::text, NULL::text),
      ('current_full'::text, 'accountSuspensions'::text, 'circles_app_deny_anon_authenticated'::text, ARRAY['anon'::text::pg_catalog.name, 'authenticated'::text::pg_catalog.name]::text[], '*'::text, false, 'false'::text, 'false'::text),
      ('current_full'::text, 'accountSuspensions'::text, 'runtime_account_suspensions_policy'::text, ARRAY['circles_app_runtime'::text::pg_catalog.name]::text[], '*'::text, true, 'true'::text, 'true'::text),
      ('current_full'::text, 'activeHostLeases'::text, 'circles_admin_native_exec_activehostleases'::text, ARRAY['circles_admin_native_executor'::text::pg_catalog.name]::text[], '*'::text, true, 'true'::text, 'true'::text),
      ('current_full'::text, 'activeHostLeases'::text, 'circles_admin_parity_read_activehostleases'::text, ARRAY['circles_admin_runtime'::text::pg_catalog.name]::text[], 'r'::text, true, 'true'::text, NULL::text),
      ('current_full'::text, 'activeHostLeases'::text, 'circles_app_deny_anon_authenticated'::text, ARRAY['anon'::text::pg_catalog.name, 'authenticated'::text::pg_catalog.name]::text[], '*'::text, false, 'false'::text, 'false'::text),
      ('current_full'::text, 'activeHostLeases'::text, 'runtime_active_host_leases_policy'::text, ARRAY['circles_app_runtime'::text::pg_catalog.name]::text[], '*'::text, true, 'true'::text, 'true'::text),
      ('current_full'::text, 'activityCirclePreferences'::text, 'circles_admin_native_exec_activitycirclepreferences'::text, ARRAY['circles_admin_native_executor'::text::pg_catalog.name]::text[], '*'::text, true, 'true'::text, 'true'::text),
      ('current_full'::text, 'activityCirclePreferences'::text, 'circles_app_deny_anon_authenticated'::text, ARRAY['anon'::text::pg_catalog.name, 'authenticated'::text::pg_catalog.name]::text[], '*'::text, false, 'false'::text, 'false'::text),
      ('current_full'::text, 'activityCirclePreferences'::text, 'runtime_activity_circle_preferences_policy'::text, ARRAY['circles_app_runtime'::text::pg_catalog.name]::text[], '*'::text, true, 'true'::text, 'true'::text),
      ('current_full'::text, 'activityItems'::text, 'circles_admin_native_exec_activityitems'::text, ARRAY['circles_admin_native_executor'::text::pg_catalog.name]::text[], '*'::text, true, 'true'::text, 'true'::text),
      ('current_full'::text, 'activityItems'::text, 'circles_admin_parity_read_activityitems'::text, ARRAY['circles_admin_runtime'::text::pg_catalog.name]::text[], 'r'::text, true, 'true'::text, NULL::text),
      ('current_full'::text, 'activityItems'::text, 'circles_app_deny_anon_authenticated'::text, ARRAY['anon'::text::pg_catalog.name, 'authenticated'::text::pg_catalog.name]::text[], '*'::text, false, 'false'::text, 'false'::text),
      ('current_full'::text, 'activityItems'::text, 'runtime_activity_items_policy'::text, ARRAY['circles_app_runtime'::text::pg_catalog.name]::text[], '*'::text, true, 'true'::text, 'true'::text),
      ('current_full'::text, 'activityPreferences'::text, 'circles_admin_native_exec_activitypreferences'::text, ARRAY['circles_admin_native_executor'::text::pg_catalog.name]::text[], '*'::text, true, 'true'::text, 'true'::text),
      ('current_full'::text, 'activityPreferences'::text, 'circles_app_deny_anon_authenticated'::text, ARRAY['anon'::text::pg_catalog.name, 'authenticated'::text::pg_catalog.name]::text[], '*'::text, false, 'false'::text, 'false'::text),
      ('current_full'::text, 'activityPreferences'::text, 'runtime_activity_preferences_policy'::text, ARRAY['circles_app_runtime'::text::pg_catalog.name]::text[], '*'::text, true, 'true'::text, 'true'::text),
      ('current_full'::text, 'applicationSessions'::text, 'circles_app_deny_anon_authenticated'::text, ARRAY['anon'::text::pg_catalog.name, 'authenticated'::text::pg_catalog.name]::text[], '*'::text, false, 'false'::text, 'false'::text),
      ('current_full'::text, 'applicationSessions'::text, 'runtime_application_sessions_policy'::text, ARRAY['circles_app_runtime'::text::pg_catalog.name]::text[], '*'::text, true, 'true'::text, 'true'::text),
      ('current_full'::text, 'bookmarks'::text, 'circles_admin_parity_read_bookmarks'::text, ARRAY['circles_admin_runtime'::text::pg_catalog.name]::text[], 'r'::text, true, 'true'::text, NULL::text),
      ('current_full'::text, 'bookmarks'::text, 'circles_app_deny_anon_authenticated'::text, ARRAY['anon'::text::pg_catalog.name, 'authenticated'::text::pg_catalog.name]::text[], '*'::text, false, 'false'::text, 'false'::text),
      ('current_full'::text, 'bookmarks'::text, 'runtime_bookmarks_policy'::text, ARRAY['circles_app_runtime'::text::pg_catalog.name]::text[], '*'::text, true, 'true'::text, 'true'::text),
      ('current_full'::text, 'circleBans'::text, 'circles_app_deny_anon_authenticated'::text, ARRAY['anon'::text::pg_catalog.name, 'authenticated'::text::pg_catalog.name]::text[], '*'::text, false, 'false'::text, 'false'::text),
      ('current_full'::text, 'circleBans'::text, 'runtime_circle_bans_policy'::text, ARRAY['circles_app_runtime'::text::pg_catalog.name]::text[], '*'::text, true, 'true'::text, 'true'::text),
      ('current_full'::text, 'circleMemberAudit'::text, 'circles_app_deny_anon_authenticated'::text, ARRAY['anon'::text::pg_catalog.name, 'authenticated'::text::pg_catalog.name]::text[], '*'::text, false, 'false'::text, 'false'::text),
      ('current_full'::text, 'circleMemberAudit'::text, 'runtime_circle_member_audit_policy'::text, ARRAY['circles_app_runtime'::text::pg_catalog.name]::text[], '*'::text, true, 'true'::text, 'true'::text),
      ('current_full'::text, 'circles'::text, 'circles_admin_native_exec_circles'::text, ARRAY['circles_admin_native_executor'::text::pg_catalog.name]::text[], '*'::text, true, 'true'::text, 'true'::text),
      ('current_full'::text, 'circles'::text, 'circles_admin_read_circles'::text, ARRAY['circles_admin_runtime'::text::pg_catalog.name]::text[], 'r'::text, true, 'true'::text, NULL::text),
      ('current_full'::text, 'circles'::text, 'circles_app_deny_anon_authenticated'::text, ARRAY['anon'::text::pg_catalog.name, 'authenticated'::text::pg_catalog.name]::text[], '*'::text, false, 'false'::text, 'false'::text),
      ('current_full'::text, 'circles'::text, 'runtime_circles_policy'::text, ARRAY['circles_app_runtime'::text::pg_catalog.name]::text[], '*'::text, true, 'true'::text, 'true'::text),
      ('current_full'::text, 'comments'::text, 'circles_admin_read_comments'::text, ARRAY['circles_admin_runtime'::text::pg_catalog.name]::text[], 'r'::text, true, 'true'::text, NULL::text),
      ('current_full'::text, 'comments'::text, 'circles_app_deny_anon_authenticated'::text, ARRAY['anon'::text::pg_catalog.name, 'authenticated'::text::pg_catalog.name]::text[], '*'::text, false, 'false'::text, 'false'::text),
      ('current_full'::text, 'comments'::text, 'runtime_comments_policy'::text, ARRAY['circles_app_runtime'::text::pg_catalog.name]::text[], '*'::text, true, 'true'::text, 'true'::text),
      ('current_full'::text, 'contentTakedowns'::text, 'circles_app_deny_anon_authenticated'::text, ARRAY['anon'::text::pg_catalog.name, 'authenticated'::text::pg_catalog.name]::text[], '*'::text, false, 'false'::text, 'false'::text),
      ('current_full'::text, 'contentTakedowns'::text, 'runtime_content_takedowns_policy'::text, ARRAY['circles_app_runtime'::text::pg_catalog.name]::text[], '*'::text, true, 'true'::text, 'true'::text),
      ('current_full'::text, 'conversationParticipants'::text, 'circles_app_deny_anon_authenticated'::text, ARRAY['anon'::text::pg_catalog.name, 'authenticated'::text::pg_catalog.name]::text[], '*'::text, false, 'false'::text, 'false'::text),
      ('current_full'::text, 'conversationParticipants'::text, 'runtime_conversation_participants_policy'::text, ARRAY['circles_app_runtime'::text::pg_catalog.name]::text[], '*'::text, true, 'true'::text, 'true'::text),
      ('current_full'::text, 'conversations'::text, 'circles_app_deny_anon_authenticated'::text, ARRAY['anon'::text::pg_catalog.name, 'authenticated'::text::pg_catalog.name]::text[], '*'::text, false, 'false'::text, 'false'::text),
      ('current_full'::text, 'conversations'::text, 'runtime_conversations_policy'::text, ARRAY['circles_app_runtime'::text::pg_catalog.name]::text[], '*'::text, true, 'true'::text, 'true'::text),
      ('current_full'::text, 'devicePushTokens'::text, 'circles_app_deny_anon_authenticated'::text, ARRAY['anon'::text::pg_catalog.name, 'authenticated'::text::pg_catalog.name]::text[], '*'::text, false, 'false'::text, 'false'::text),
      ('current_full'::text, 'devicePushTokens'::text, 'runtime_device_push_tokens_policy'::text, ARRAY['circles_app_runtime'::text::pg_catalog.name]::text[], '*'::text, true, 'true'::text, 'true'::text),
      ('current_full'::text, 'directMessageRequests'::text, 'circles_app_deny_anon_authenticated'::text, ARRAY['anon'::text::pg_catalog.name, 'authenticated'::text::pg_catalog.name]::text[], '*'::text, false, 'false'::text, 'false'::text),
      ('current_full'::text, 'directMessageRequests'::text, 'runtime_direct_message_requests_policy'::text, ARRAY['circles_app_runtime'::text::pg_catalog.name]::text[], '*'::text, true, 'true'::text, 'true'::text),
      ('current_full'::text, 'follows'::text, 'circles_admin_parity_read_follows'::text, ARRAY['circles_admin_runtime'::text::pg_catalog.name]::text[], 'r'::text, true, 'true'::text, NULL::text),
      ('current_full'::text, 'follows'::text, 'circles_app_deny_anon_authenticated'::text, ARRAY['anon'::text::pg_catalog.name, 'authenticated'::text::pg_catalog.name]::text[], '*'::text, false, 'false'::text, 'false'::text),
      ('current_full'::text, 'follows'::text, 'runtime_follows_policy'::text, ARRAY['circles_app_runtime'::text::pg_catalog.name]::text[], '*'::text, true, 'true'::text, 'true'::text),
      ('current_full'::text, 'liveChat'::text, 'circles_admin_parity_read_livechat'::text, ARRAY['circles_admin_runtime'::text::pg_catalog.name]::text[], 'r'::text, true, 'true'::text, NULL::text),
      ('current_full'::text, 'liveChat'::text, 'circles_app_deny_anon_authenticated'::text, ARRAY['anon'::text::pg_catalog.name, 'authenticated'::text::pg_catalog.name]::text[], '*'::text, false, 'false'::text, 'false'::text),
      ('current_full'::text, 'liveChat'::text, 'runtime_live_chat_policy'::text, ARRAY['circles_app_runtime'::text::pg_catalog.name]::text[], '*'::text, true, 'true'::text, 'true'::text),
      ('current_full'::text, 'liveSignals'::text, 'circles_admin_native_exec_livesignals'::text, ARRAY['circles_admin_native_executor'::text::pg_catalog.name]::text[], '*'::text, true, 'true'::text, 'true'::text),
      ('current_full'::text, 'liveSignals'::text, 'circles_app_deny_anon_authenticated'::text, ARRAY['anon'::text::pg_catalog.name, 'authenticated'::text::pg_catalog.name]::text[], '*'::text, false, 'false'::text, 'false'::text),
      ('current_full'::text, 'liveSignals'::text, 'runtime_live_signals_policy'::text, ARRAY['circles_app_runtime'::text::pg_catalog.name]::text[], '*'::text, true, 'true'::text, 'true'::text),
      ('current_full'::text, 'liveViewerMutes'::text, 'circles_app_deny_anon_authenticated'::text, ARRAY['anon'::text::pg_catalog.name, 'authenticated'::text::pg_catalog.name]::text[], '*'::text, false, 'false'::text, 'false'::text),
      ('current_full'::text, 'liveViewerMutes'::text, 'runtime_live_viewer_mutes_policy'::text, ARRAY['circles_app_runtime'::text::pg_catalog.name]::text[], '*'::text, true, 'true'::text, 'true'::text),
      ('current_full'::text, 'liveViewers'::text, 'circles_admin_read_liveviewers'::text, ARRAY['circles_admin_runtime'::text::pg_catalog.name]::text[], 'r'::text, true, 'true'::text, NULL::text),
      ('current_full'::text, 'liveViewers'::text, 'circles_app_deny_anon_authenticated'::text, ARRAY['anon'::text::pg_catalog.name, 'authenticated'::text::pg_catalog.name]::text[], '*'::text, false, 'false'::text, 'false'::text),
      ('current_full'::text, 'liveViewers'::text, 'runtime_live_viewers_policy'::text, ARRAY['circles_app_runtime'::text::pg_catalog.name]::text[], '*'::text, true, 'true'::text, 'true'::text),
      ('current_full'::text, 'mediaDeletionJobs'::text, 'circles_app_deny_anon_authenticated'::text, ARRAY['anon'::text::pg_catalog.name, 'authenticated'::text::pg_catalog.name]::text[], '*'::text, false, 'false'::text, 'false'::text),
      ('current_full'::text, 'mediaDeletionJobs'::text, 'runtime_media_deletion_jobs_policy'::text, ARRAY['circles_app_runtime'::text::pg_catalog.name]::text[], '*'::text, true, 'true'::text, 'true'::text),
      ('current_full'::text, 'memberships'::text, 'circles_admin_native_exec_memberships'::text, ARRAY['circles_admin_native_executor'::text::pg_catalog.name]::text[], '*'::text, true, 'true'::text, 'true'::text),
      ('current_full'::text, 'memberships'::text, 'circles_admin_read_memberships'::text, ARRAY['circles_admin_runtime'::text::pg_catalog.name]::text[], 'r'::text, true, 'true'::text, NULL::text),
      ('current_full'::text, 'memberships'::text, 'circles_app_deny_anon_authenticated'::text, ARRAY['anon'::text::pg_catalog.name, 'authenticated'::text::pg_catalog.name]::text[], '*'::text, false, 'false'::text, 'false'::text),
      ('current_full'::text, 'memberships'::text, 'runtime_memberships_policy'::text, ARRAY['circles_app_runtime'::text::pg_catalog.name]::text[], '*'::text, true, 'true'::text, 'true'::text),
      ('current_full'::text, 'messages'::text, 'circles_app_deny_anon_authenticated'::text, ARRAY['anon'::text::pg_catalog.name, 'authenticated'::text::pg_catalog.name]::text[], '*'::text, false, 'false'::text, 'false'::text),
      ('current_full'::text, 'messages'::text, 'runtime_messages_policy'::text, ARRAY['circles_app_runtime'::text::pg_catalog.name]::text[], '*'::text, true, 'true'::text, 'true'::text),
      ('current_full'::text, 'moderationActions'::text, 'circles_admin_native_exec_moderationactions'::text, ARRAY['circles_admin_native_executor'::text::pg_catalog.name]::text[], '*'::text, true, 'true'::text, 'true'::text),
      ('current_full'::text, 'moderationActions'::text, 'circles_admin_parity_read_moderationactions'::text, ARRAY['circles_admin_runtime'::text::pg_catalog.name]::text[], 'r'::text, true, 'true'::text, NULL::text),
      ('current_full'::text, 'moderationActions'::text, 'circles_app_deny_anon_authenticated'::text, ARRAY['anon'::text::pg_catalog.name, 'authenticated'::text::pg_catalog.name]::text[], '*'::text, false, 'false'::text, 'false'::text),
      ('current_full'::text, 'moderationActions'::text, 'runtime_moderation_actions_policy'::text, ARRAY['circles_app_runtime'::text::pg_catalog.name]::text[], '*'::text, true, 'true'::text, 'true'::text),
      ('current_full'::text, 'moderationAppeals'::text, 'circles_app_deny_anon_authenticated'::text, ARRAY['anon'::text::pg_catalog.name, 'authenticated'::text::pg_catalog.name]::text[], '*'::text, false, 'false'::text, 'false'::text),
      ('current_full'::text, 'moderationAppeals'::text, 'runtime_moderation_appeals_policy'::text, ARRAY['circles_app_runtime'::text::pg_catalog.name]::text[], '*'::text, true, 'true'::text, 'true'::text),
      ('current_full'::text, 'moderationCases'::text, 'circles_admin_native_exec_moderationcases'::text, ARRAY['circles_admin_native_executor'::text::pg_catalog.name]::text[], '*'::text, true, 'true'::text, 'true'::text),
      ('current_full'::text, 'moderationCases'::text, 'circles_admin_parity_read_moderationcases'::text, ARRAY['circles_admin_runtime'::text::pg_catalog.name]::text[], 'r'::text, true, 'true'::text, NULL::text),
      ('current_full'::text, 'moderationCases'::text, 'circles_app_deny_anon_authenticated'::text, ARRAY['anon'::text::pg_catalog.name, 'authenticated'::text::pg_catalog.name]::text[], '*'::text, false, 'false'::text, 'false'::text),
      ('current_full'::text, 'moderationCases'::text, 'runtime_moderation_cases_policy'::text, ARRAY['circles_app_runtime'::text::pg_catalog.name]::text[], '*'::text, true, 'true'::text, 'true'::text),
      ('current_full'::text, 'postShares'::text, 'circles_app_deny_anon_authenticated'::text, ARRAY['anon'::text::pg_catalog.name, 'authenticated'::text::pg_catalog.name]::text[], '*'::text, false, 'false'::text, 'false'::text),
      ('current_full'::text, 'postShares'::text, 'runtime_post_shares_policy'::text, ARRAY['circles_app_runtime'::text::pg_catalog.name]::text[], '*'::text, true, 'true'::text, 'true'::text),
      ('current_full'::text, 'posts'::text, 'circles_admin_native_exec_posts'::text, ARRAY['circles_admin_native_executor'::text::pg_catalog.name]::text[], '*'::text, true, 'true'::text, 'true'::text),
      ('current_full'::text, 'posts'::text, 'circles_admin_read_posts'::text, ARRAY['circles_admin_runtime'::text::pg_catalog.name]::text[], 'r'::text, true, 'true'::text, NULL::text),
      ('current_full'::text, 'posts'::text, 'circles_app_deny_anon_authenticated'::text, ARRAY['anon'::text::pg_catalog.name, 'authenticated'::text::pg_catalog.name]::text[], '*'::text, false, 'false'::text, 'false'::text),
      ('current_full'::text, 'posts'::text, 'runtime_posts_policy'::text, ARRAY['circles_app_runtime'::text::pg_catalog.name]::text[], '*'::text, true, 'true'::text, 'true'::text),
      ('current_full'::text, 'profiles'::text, 'circles_admin_native_exec_profiles'::text, ARRAY['circles_admin_native_executor'::text::pg_catalog.name]::text[], '*'::text, true, 'true'::text, 'true'::text),
      ('current_full'::text, 'profiles'::text, 'circles_admin_read_profiles'::text, ARRAY['circles_admin_runtime'::text::pg_catalog.name]::text[], 'r'::text, true, 'true'::text, NULL::text),
      ('current_full'::text, 'profiles'::text, 'circles_app_deny_anon_authenticated'::text, ARRAY['anon'::text::pg_catalog.name, 'authenticated'::text::pg_catalog.name]::text[], '*'::text, false, 'false'::text, 'false'::text),
      ('current_full'::text, 'profiles'::text, 'runtime_profiles_policy'::text, ARRAY['circles_app_runtime'::text::pg_catalog.name]::text[], '*'::text, true, 'true'::text, 'true'::text),
      ('current_full'::text, 'rateLimitBuckets'::text, 'circles_app_deny_anon_authenticated'::text, ARRAY['anon'::text::pg_catalog.name, 'authenticated'::text::pg_catalog.name]::text[], '*'::text, false, 'false'::text, 'false'::text),
      ('current_full'::text, 'rateLimitBuckets'::text, 'runtime_rate_limit_buckets_policy'::text, ARRAY['circles_app_runtime'::text::pg_catalog.name]::text[], '*'::text, true, 'true'::text, 'true'::text),
      ('current_full'::text, 'reactions'::text, 'circles_admin_read_reactions'::text, ARRAY['circles_admin_runtime'::text::pg_catalog.name]::text[], 'r'::text, true, 'true'::text, NULL::text),
      ('current_full'::text, 'reactions'::text, 'circles_app_deny_anon_authenticated'::text, ARRAY['anon'::text::pg_catalog.name, 'authenticated'::text::pg_catalog.name]::text[], '*'::text, false, 'false'::text, 'false'::text),
      ('current_full'::text, 'reactions'::text, 'runtime_reactions_policy'::text, ARRAY['circles_app_runtime'::text::pg_catalog.name]::text[], '*'::text, true, 'true'::text, 'true'::text),
      ('current_full'::text, 'reports'::text, 'circles_admin_read_reports'::text, ARRAY['circles_admin_runtime'::text::pg_catalog.name]::text[], 'r'::text, true, 'true'::text, NULL::text),
      ('current_full'::text, 'reports'::text, 'circles_app_deny_anon_authenticated'::text, ARRAY['anon'::text::pg_catalog.name, 'authenticated'::text::pg_catalog.name]::text[], '*'::text, false, 'false'::text, 'false'::text),
      ('current_full'::text, 'reports'::text, 'runtime_reports_policy'::text, ARRAY['circles_app_runtime'::text::pg_catalog.name]::text[], '*'::text, true, 'true'::text, 'true'::text),
      ('current_full'::text, 'safetyAdminActions'::text, 'circles_app_deny_anon_authenticated'::text, ARRAY['anon'::text::pg_catalog.name, 'authenticated'::text::pg_catalog.name]::text[], '*'::text, false, 'false'::text, 'false'::text),
      ('current_full'::text, 'safetyAdminActions'::text, 'runtime_safety_admin_actions_policy'::text, ARRAY['circles_app_runtime'::text::pg_catalog.name]::text[], '*'::text, true, 'true'::text, 'true'::text),
      ('current_full'::text, 'safetyReports'::text, 'circles_app_deny_anon_authenticated'::text, ARRAY['anon'::text::pg_catalog.name, 'authenticated'::text::pg_catalog.name]::text[], '*'::text, false, 'false'::text, 'false'::text),
      ('current_full'::text, 'safetyReports'::text, 'runtime_safety_reports_policy'::text, ARRAY['circles_app_runtime'::text::pg_catalog.name]::text[], '*'::text, true, 'true'::text, 'true'::text),
      ('current_full'::text, 'scheduledStreams'::text, 'circles_app_deny_anon_authenticated'::text, ARRAY['anon'::text::pg_catalog.name, 'authenticated'::text::pg_catalog.name]::text[], '*'::text, false, 'false'::text, 'false'::text),
      ('current_full'::text, 'scheduledStreams'::text, 'runtime_scheduled_streams_policy'::text, ARRAY['circles_app_runtime'::text::pg_catalog.name]::text[], '*'::text, true, 'true'::text, 'true'::text),
      ('current_full'::text, 'socialSeedMarkers'::text, 'circles_app_deny_anon_authenticated'::text, ARRAY['anon'::text::pg_catalog.name, 'authenticated'::text::pg_catalog.name]::text[], '*'::text, false, 'false'::text, 'false'::text),
      ('current_full'::text, 'socialSeedMarkers'::text, 'runtime_social_seed_markers_policy'::text, ARRAY['circles_app_runtime'::text::pg_catalog.name]::text[], '*'::text, true, 'true'::text, 'true'::text),
      ('current_full'::text, 'socialUploads'::text, 'circles_admin_parity_read_socialuploads'::text, ARRAY['circles_admin_runtime'::text::pg_catalog.name]::text[], 'r'::text, true, 'true'::text, NULL::text),
      ('current_full'::text, 'socialUploads'::text, 'circles_app_deny_anon_authenticated'::text, ARRAY['anon'::text::pg_catalog.name, 'authenticated'::text::pg_catalog.name]::text[], '*'::text, false, 'false'::text, 'false'::text),
      ('current_full'::text, 'socialUploads'::text, 'runtime_social_uploads_policy'::text, ARRAY['circles_app_runtime'::text::pg_catalog.name]::text[], '*'::text, true, 'true'::text, 'true'::text),
      ('current_full'::text, 'streams'::text, 'circles_admin_native_exec_streams'::text, ARRAY['circles_admin_native_executor'::text::pg_catalog.name]::text[], '*'::text, true, 'true'::text, 'true'::text),
      ('current_full'::text, 'streams'::text, 'circles_admin_read_streams'::text, ARRAY['circles_admin_runtime'::text::pg_catalog.name]::text[], 'r'::text, true, 'true'::text, NULL::text),
      ('current_full'::text, 'streams'::text, 'circles_app_deny_anon_authenticated'::text, ARRAY['anon'::text::pg_catalog.name, 'authenticated'::text::pg_catalog.name]::text[], '*'::text, false, 'false'::text, 'false'::text),
      ('current_full'::text, 'streams'::text, 'runtime_streams_policy'::text, ARRAY['circles_app_runtime'::text::pg_catalog.name]::text[], '*'::text, true, 'true'::text, 'true'::text),
      ('current_full'::text, 'teenGraduationChoices'::text, 'circles_app_deny_anon_authenticated'::text, ARRAY['anon'::text::pg_catalog.name, 'authenticated'::text::pg_catalog.name]::text[], '*'::text, false, 'false'::text, 'false'::text),
      ('current_full'::text, 'teenGraduationChoices'::text, 'runtime_teen_graduation_choices_policy'::text, ARRAY['circles_app_runtime'::text::pg_catalog.name]::text[], '*'::text, true, 'true'::text, 'true'::text),
      ('current_full'::text, 'teenGraduationReminders'::text, 'circles_app_deny_anon_authenticated'::text, ARRAY['anon'::text::pg_catalog.name, 'authenticated'::text::pg_catalog.name]::text[], '*'::text, false, 'false'::text, 'false'::text),
      ('current_full'::text, 'teenGraduationReminders'::text, 'runtime_teen_graduation_reminders_policy'::text, ARRAY['circles_app_runtime'::text::pg_catalog.name]::text[], '*'::text, true, 'true'::text, 'true'::text),
      ('current_full'::text, 'userAgeRecords'::text, 'circles_app_deny_anon_authenticated'::text, ARRAY['anon'::text::pg_catalog.name, 'authenticated'::text::pg_catalog.name]::text[], '*'::text, false, 'false'::text, 'false'::text),
      ('current_full'::text, 'userAgeRecords'::text, 'runtime_user_age_records_policy'::text, ARRAY['circles_app_runtime'::text::pg_catalog.name]::text[], '*'::text, true, 'true'::text, 'true'::text),
      ('current_full'::text, 'userBlockCutoffs'::text, 'circles_app_deny_anon_authenticated'::text, ARRAY['anon'::text::pg_catalog.name, 'authenticated'::text::pg_catalog.name]::text[], '*'::text, false, 'false'::text, 'false'::text),
      ('current_full'::text, 'userBlockCutoffs'::text, 'runtime_user_block_cutoffs_policy'::text, ARRAY['circles_app_runtime'::text::pg_catalog.name]::text[], '*'::text, true, 'true'::text, 'true'::text),
      ('current_full'::text, 'userBlocks'::text, 'circles_app_deny_anon_authenticated'::text, ARRAY['anon'::text::pg_catalog.name, 'authenticated'::text::pg_catalog.name]::text[], '*'::text, false, 'false'::text, 'false'::text),
      ('current_full'::text, 'userBlocks'::text, 'runtime_user_blocks_policy'::text, ARRAY['circles_app_runtime'::text::pg_catalog.name]::text[], '*'::text, true, 'true'::text, 'true'::text),
      ('current_full'::text, 'userMutes'::text, 'circles_app_deny_anon_authenticated'::text, ARRAY['anon'::text::pg_catalog.name, 'authenticated'::text::pg_catalog.name]::text[], '*'::text, false, 'false'::text, 'false'::text),
      ('current_full'::text, 'userMutes'::text, 'runtime_user_mutes_policy'::text, ARRAY['circles_app_runtime'::text::pg_catalog.name]::text[], '*'::text, true, 'true'::text, 'true'::text),
      ('current_full'::text, 'users'::text, 'circles_admin_native_exec_users'::text, ARRAY['circles_admin_native_executor'::text::pg_catalog.name]::text[], '*'::text, true, 'true'::text, 'true'::text),
      ('current_full'::text, 'users'::text, 'circles_admin_native_users_lock_only'::text, ARRAY['circles_admin_native_executor'::text::pg_catalog.name]::text[], 'w'::text, false, 'true'::text, 'false'::text),
      ('current_full'::text, 'users'::text, 'circles_admin_read_users'::text, ARRAY['circles_admin_runtime'::text::pg_catalog.name]::text[], 'r'::text, true, 'true'::text, NULL::text),
      ('current_full'::text, 'users'::text, 'circles_app_deny_anon_authenticated'::text, ARRAY['anon'::text::pg_catalog.name, 'authenticated'::text::pg_catalog.name]::text[], '*'::text, false, 'false'::text, 'false'::text),
      ('current_full'::text, 'users'::text, 'runtime_users_policy'::text, ARRAY['circles_app_runtime'::text::pg_catalog.name]::text[], '*'::text, true, 'true'::text, 'true'::text),
      ('current_full'::text, 'postVideoPosters'::text, 'runtime_post_video_posters_policy'::text, ARRAY['circles_app_runtime'::text::pg_catalog.name]::text[], '*'::text, true, 'true'::text, 'true'::text),
      ('current_full'::text, 'postVideoPosters'::text, 'circles_app_deny_anon_authenticated'::text, ARRAY['anon'::text::pg_catalog.name, 'authenticated'::text::pg_catalog.name]::text[], '*'::text, false, 'false'::text, 'false'::text),
      ('current_full'::text, 'safetyReportAttempts'::text, 'runtime_safety_report_attempts_policy'::text, ARRAY['circles_app_runtime'::text::pg_catalog.name]::text[], '*'::text, true, 'true'::text, 'true'::text),
      ('current_full'::text, 'safetyReportAttempts'::text, 'circles_app_deny_anon_authenticated'::text, ARRAY['anon'::text::pg_catalog.name, 'authenticated'::text::pg_catalog.name]::text[], '*'::text, false, 'false'::text, 'false'::text)
  ), observed_policies AS (
    SELECT r.relname::text AS table_name, p.polname::text AS policy_name,
      ARRAY(SELECT role.rolname::text FROM pg_catalog.pg_roles role WHERE role.oid = ANY(p.polroles)
            UNION ALL SELECT 'public' WHERE 0 = ANY(p.polroles) ORDER BY 1) AS roles,
      p.polcmd::text AS command, p.polpermissive AS permissive,
      pg_catalog.pg_get_expr(p.polqual, p.polrelid) AS qualification,
      pg_catalog.pg_get_expr(p.polwithcheck, p.polrelid) AS with_check
    FROM pg_catalog.pg_class r JOIN pg_catalog.pg_policy p ON p.polrelid = r.oid
    WHERE r.relnamespace = v_app_namespace_oid AND r.relkind IN ('r', 'p')
  )
  SELECT v_runtime_role_oid IS NOT NULL AND EXISTS (
    SELECT 1 FROM (SELECT DISTINCT variant FROM expected_policies) variants
    WHERE NOT EXISTS (
      (SELECT table_name, policy_name, roles, command, permissive, qualification, with_check FROM expected_policies e WHERE e.variant = variants.variant
       EXCEPT ALL SELECT * FROM observed_policies)
      UNION ALL
      (SELECT * FROM observed_policies EXCEPT ALL
       SELECT table_name, policy_name, roles, command, permissive, qualification, with_check FROM expected_policies e WHERE e.variant = variants.variant)
    )
  ) INTO v_policies_ok;

$anchor$;
  -- accepted_foundation_catalog
  v_old_5 constant text := $anchor$  v_healthy := v_shape_ok$anchor$;
  v_new_5 constant text := $anchor$  v_checks := v_checks || pg_catalog.jsonb_build_object('accepted_0061_0066_catalog', COALESCE((SELECT encode(sha256(convert_to(catalog::text, 'UTF8')), 'hex') = '81e1e5aed0da0490b454dd289f08f649ca34b7b1652907a7b379248d83985853' FROM (WITH new_expected(schema_name,table_name) AS (VALUES ('circles_auth','security_authorities'),('circles_auth','google_flows'),('circles_auth','google_handoffs'),('circles_auth','google_deletion_proofs'),('circles_auth','provider_erasure_receipts'),('circles_auth','provider_erasure_jobs'),('circles_auth','age_verification_requests'),('circles_identity','google_subjects'),('circles_app','liveCleanupJobs'),('circles_publish','commentWriteReceipts'),('circles_publish','messageWriteReceipts'),('circles_app','circleInvites'),('circles_app','circleInviteAcceptances')), delta_expected(schema_name,table_name) AS (VALUES ('circles_app','applicationSessions'),('circles_app','streams'),('circles_app','circleBans'),('circles_app','userAgeRecords'),('circles_app','devicePushTokens')), expected AS (SELECT * FROM new_expected UNION ALL SELECT * FROM delta_expected), relations AS (SELECT n.nspname AS schema_name,c.relname AS table_name,c.oid,c.relowner,c.relrowsecurity,c.relforcerowsecurity,c.relkind FROM expected e JOIN pg_namespace n ON n.nspname=e.schema_name JOIN pg_class c ON c.relnamespace=n.oid AND c.relname=e.table_name), new_relations AS (SELECT r.* FROM relations r JOIN new_expected e USING(schema_name,table_name)) SELECT jsonb_build_object(
'relations', (SELECT COALESCE(jsonb_agg(to_jsonb(x) ORDER BY schema_name,table_name),'[]') FROM (SELECT r.schema_name,r.table_name,pg_get_userbyid(r.relowner) AS owner,r.relrowsecurity AS rls,r.relforcerowsecurity AS force_rls,r.relkind AS kind FROM new_relations r ORDER BY schema_name,table_name LIMIT 100) x),
'columns',(SELECT COALESCE(jsonb_agg(to_jsonb(x) ORDER BY schema_name,table_name,ordinal),'[]') FROM (SELECT r.schema_name,r.table_name,a.attname AS name,a.attnum AS ordinal,format_type(a.atttypid,a.atttypmod) AS type,a.attnotnull AS not_null,a.attidentity AS identity,pg_get_expr(d.adbin,d.adrelid) AS default_value,has_column_privilege('circles_app_runtime',r.oid,a.attname,'UPDATE') AS runtime_update FROM relations r JOIN pg_attribute a ON a.attrelid=r.oid AND a.attnum>0 AND NOT a.attisdropped LEFT JOIN pg_attrdef d ON d.adrelid=r.oid AND d.adnum=a.attnum WHERE EXISTS(SELECT 1 FROM new_relations nr WHERE nr.oid=r.oid LIMIT 1) OR (r.table_name='applicationSessions' AND a.attname='authOrder') OR (r.table_name='streams' AND a.attname='cleanupQueuedAt') OR (r.table_name='circleBans' AND a.attname='bannedBy') OR r.table_name='userAgeRecords' OR (r.table_name='devicePushTokens' AND a.attname='locale') ORDER BY r.schema_name,r.table_name,a.attnum LIMIT 1000) x),
'column_grants',(SELECT COALESCE(jsonb_agg(to_jsonb(x) ORDER BY schema_name,table_name,name,role),'[]') FROM (SELECT r.schema_name,r.table_name,a.attname AS name,roles.role,has_column_privilege(roles.role,r.oid,a.attname,'SELECT') AS select,has_column_privilege(roles.role,r.oid,a.attname,'INSERT') AS insert,has_column_privilege(roles.role,r.oid,a.attname,'UPDATE') AS update,has_column_privilege(roles.role,r.oid,a.attname,'REFERENCES') AS references FROM relations r JOIN pg_attribute a ON a.attrelid=r.oid AND a.attnum>0 AND NOT a.attisdropped CROSS JOIN (VALUES ('circles_app_runtime'),('anon'),('authenticated'),('service_role'),('public')) roles(role) WHERE EXISTS(SELECT 1 FROM new_relations nr WHERE nr.oid=r.oid LIMIT 1) OR r.table_name='userAgeRecords' OR (r.table_name='devicePushTokens' AND a.attname='locale') ORDER BY 1,2,3,4 LIMIT 3000) x),
'constraints',(SELECT COALESCE(jsonb_agg(to_jsonb(x) ORDER BY schema_name,table_name,name),'[]') FROM (SELECT r.schema_name,r.table_name,c.conname AS name,c.contype AS type,c.convalidated AS validated,c.condeferrable AS deferrable,c.condeferred AS deferred,pg_get_constraintdef(c.oid) AS definition FROM relations r JOIN pg_constraint c ON c.conrelid=r.oid WHERE EXISTS(SELECT 1 FROM new_relations nr WHERE nr.oid=r.oid LIMIT 1) OR (r.table_name='circleBans' AND c.conname='circleBans_bannedBy_fkey') OR (r.table_name='devicePushTokens' AND c.conname='devicePushTokens_locale_check') UNION ALL SELECT 'circles_app','circles',c.conname,c.contype,c.convalidated,c.condeferrable,c.condeferred,pg_get_constraintdef(c.oid) FROM pg_constraint c WHERE c.conrelid='circles_app.circles'::regclass AND c.conname='circles_category_check' ORDER BY 1,2,3 LIMIT 1000) x),
'indexes',(SELECT COALESCE(jsonb_agg(to_jsonb(x) ORDER BY schema_name,table_name,name),'[]') FROM (SELECT r.schema_name,r.table_name,c.relname AS name,pg_get_indexdef(i.indexrelid) AS definition,i.indisvalid AS valid,i.indisready AS ready FROM new_relations r JOIN pg_index i ON i.indrelid=r.oid JOIN pg_class c ON c.oid=i.indexrelid UNION ALL SELECT n.nspname,t.relname,c.relname,pg_get_indexdef(i.indexrelid),i.indisvalid,i.indisready FROM pg_index i JOIN pg_class c ON c.oid=i.indexrelid JOIN pg_class t ON t.oid=i.indrelid JOIN pg_namespace n ON n.oid=t.relnamespace WHERE n.nspname='circles_app' AND c.relname IN('live_cleanup_stream_scan_idx','messages_actor_client_operation_idx') ORDER BY 1,2,3 LIMIT 1000) x),
'policies',(SELECT COALESCE(jsonb_agg(to_jsonb(x) ORDER BY schema_name,table_name,name),'[]') FROM (SELECT r.schema_name,r.table_name,p.polname AS name,p.polcmd AS command,p.polpermissive AS permissive,ARRAY(SELECT z.rolname::text FROM pg_roles z WHERE z.oid=ANY(p.polroles) UNION ALL SELECT 'public' WHERE 0=ANY(p.polroles) ORDER BY 1) AS roles,pg_get_expr(p.polqual,p.polrelid) AS using_expression,pg_get_expr(p.polwithcheck,p.polrelid) AS with_check_expression FROM relations r JOIN pg_policy p ON p.polrelid=r.oid WHERE EXISTS(SELECT 1 FROM new_relations nr WHERE nr.oid=r.oid LIMIT 1) OR (r.table_name='userAgeRecords' AND p.polname='age_verification_result_runtime_update') ORDER BY 1,2,3 LIMIT 1000) x),
'grants',(SELECT COALESCE(jsonb_agg(to_jsonb(x) ORDER BY schema_name,table_name,role),'[]') FROM (SELECT r.schema_name,r.table_name,roles.role,has_table_privilege(roles.role,r.oid,'SELECT') AS select,has_table_privilege(roles.role,r.oid,'INSERT') AS insert,has_table_privilege(roles.role,r.oid,'UPDATE') AS update,has_table_privilege(roles.role,r.oid,'DELETE') AS delete,has_table_privilege(roles.role,r.oid,'TRUNCATE') AS truncate,has_table_privilege(roles.role,r.oid,'REFERENCES') AS references,has_table_privilege(roles.role,r.oid,'TRIGGER') AS trigger,has_schema_privilege(roles.role,r.schema_name,'USAGE') AS schema_usage FROM new_relations r CROSS JOIN (VALUES ('circles_app_runtime'),('anon'),('authenticated'),('service_role'),('public')) roles(role) ORDER BY 1,2,3 LIMIT 1000) x),
'sequences',(SELECT COALESCE(jsonb_agg(to_jsonb(x) ORDER BY schema_name,name,role),'[]') FROM (SELECT n.nspname AS schema_name,c.relname AS name,pg_get_userbyid(c.relowner) AS owner,format_type(s.seqtypid,NULL) AS type,s.seqstart::text AS start,s.seqincrement::text AS increment,s.seqmin::text AS min,s.seqmax::text AS max,s.seqcache::text AS cache,s.seqcycle AS cycle,roles.role,has_sequence_privilege(roles.role,c.oid,'USAGE') AS usage,has_sequence_privilege(roles.role,c.oid,'SELECT') AS select,has_sequence_privilege(roles.role,c.oid,'UPDATE') AS update FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace JOIN pg_sequence s ON s.seqrelid=c.oid CROSS JOIN (VALUES ('circles_app_runtime'),('anon'),('authenticated'),('service_role'),('public')) roles(role) WHERE (n.nspname='circles_auth' AND c.relname='security_order_seq') OR (n.nspname='circles_app' AND c.relname IN('circleInvites_id_seq','liveCleanupJobs_id_seq')) ORDER BY 1,2,13 LIMIT 100) x),
'routines',(SELECT COALESCE(jsonb_agg(to_jsonb(x) ORDER BY schema_name,name,arguments,role),'[]') FROM (SELECT n.nspname AS schema_name,p.proname AS name,pg_get_function_identity_arguments(p.oid) AS arguments,pg_get_userbyid(p.proowner) AS owner,l.lanname AS language,p.prosecdef AS security_definer,p.prokind AS kind,pg_get_function_result(p.oid) AS result,p.pronargdefaults AS defaults,p.proconfig AS config,md5(p.prosrc) AS body_md5,roles.role,has_function_privilege(roles.role,p.oid,'EXECUTE') AS execute FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace JOIN pg_language l ON l.oid=p.prolang CROSS JOIN (VALUES ('circles_app_runtime'),('anon'),('authenticated'),('service_role'),('public')) roles(role) WHERE (n.nspname='circles_app' AND p.proname IN('circle_has_retained_evidence','lock_circle_retention_target','guard_circle_privacy_deletion')) OR (n.nspname='circles_stories' AND p.proname='purge_expired_stories') ORDER BY 1,2,3,12 LIMIT 100) x),
 'triggers',(SELECT COALESCE(jsonb_agg(to_jsonb(x) ORDER BY table_name,name),'[]') FROM (SELECT c.relname AS table_name,t.tgname AS name,t.tgenabled AS enabled,pg_get_triggerdef(t.oid) AS definition FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='circles_app' AND t.tgname IN('content_takedowns_circle_retention_lock','safety_reports_circle_retention_lock','circles_privacy_delete_guard') ORDER BY 1,2 LIMIT 10) x)
) AS catalog LIMIT 1) foundation_catalog), false));

  v_healthy := COALESCE((v_checks ->> 'accepted_0061_0066_catalog')::pg_catalog.bool, false)
    AND v_shape_ok$anchor$;
BEGIN
  IF session_user <> 'postgres' OR current_user <> 'postgres'
     OR pg_catalog.current_setting('circles.dbpolicy_approval', true) IS DISTINCT FROM 'DBPOLICY_OWNER_APPROVED_V1' THEN
    RAISE EXCEPTION '0067 requires explicit postgres owner approval';
  END IF;
  IF v_oid IS NULL OR (SELECT count(*) FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'circles_ops' AND p.proname = 'run_daily_migration_health') <> 1 THEN
    RAISE EXCEPTION '0067 requires exactly one admitted daily health predecessor';
  END IF;
  SELECT p.oid, p.proowner, p.proacl, p.prosecdef, p.proconfig, p.prosrc, pg_catalog.pg_get_functiondef(p.oid) AS definition
    INTO v_before FROM pg_catalog.pg_proc p WHERE p.oid = v_oid;
  IF v_before.proowner IS DISTINCT FROM (SELECT oid FROM pg_catalog.pg_roles WHERE rolname = 'postgres')
     OR NOT v_before.prosecdef OR v_before.proconfig IS DISTINCT FROM ARRAY['search_path=pg_catalog']::text[]
     OR v_before.proacl IS DISTINCT FROM ARRAY['postgres=X/postgres']::aclitem[]
     OR pg_catalog.md5(v_before.prosrc) IS DISTINCT FROM 'cb79bdc3473cf886fc86d5d6723f9f52'
     OR pg_catalog.md5(v_before.definition) IS DISTINCT FROM 'bd17fd2023d91a6610caf02d60a52ff2' THEN
    RAISE EXCEPTION '0067 refuses unknown predecessor definition/security metadata';
  END IF;
  IF false
     OR pg_catalog.cardinality(pg_catalog.string_to_array(v_before.prosrc, v_old_0)) <> 2
     OR pg_catalog.cardinality(pg_catalog.string_to_array(v_before.prosrc, v_old_1)) <> 2
     OR pg_catalog.cardinality(pg_catalog.string_to_array(v_before.prosrc, v_old_2)) <> 2
     OR pg_catalog.cardinality(pg_catalog.string_to_array(v_before.prosrc, v_old_3)) <> 2
     OR pg_catalog.cardinality(pg_catalog.string_to_array(v_before.prosrc, v_old_4)) <> 2
     OR pg_catalog.cardinality(pg_catalog.string_to_array(v_before.prosrc, v_old_5)) <> 2 THEN
    RAISE EXCEPTION '0067 source anchors absent or not unique';
  END IF;
  v_body := pg_catalog.replace(pg_catalog.replace(pg_catalog.replace(pg_catalog.replace(pg_catalog.replace(pg_catalog.replace(v_before.prosrc, v_old_0, v_new_0), v_old_1, v_new_1), v_old_2, v_new_2), v_old_3, v_new_3), v_old_4, v_new_4), v_old_5, v_new_5);
  v_definition := pg_catalog.replace(pg_catalog.replace(pg_catalog.replace(pg_catalog.replace(pg_catalog.replace(pg_catalog.replace(v_before.definition, v_old_0, v_new_0), v_old_1, v_new_1), v_old_2, v_new_2), v_old_3, v_new_3), v_old_4, v_new_4), v_old_5, v_new_5);
  IF pg_catalog.md5(v_body) IS DISTINCT FROM 'a903f07ed37bb22856dbf48c63ab1916' THEN
    RAISE EXCEPTION '0067 generated successor fingerprint drift';
  END IF;
  EXECUTE v_definition;
  SELECT p.oid, p.proowner, p.proacl, p.prosecdef, p.proconfig, p.prosrc, pg_catalog.pg_get_functiondef(p.oid) AS definition
    INTO v_after FROM pg_catalog.pg_proc p WHERE p.oid = v_oid;
  IF v_after.oid IS DISTINCT FROM v_before.oid OR v_after.proowner IS DISTINCT FROM v_before.proowner
     OR v_after.proacl IS DISTINCT FROM v_before.proacl OR v_after.prosecdef IS DISTINCT FROM v_before.prosecdef
     OR v_after.proconfig IS DISTINCT FROM v_before.proconfig OR v_after.prosrc IS DISTINCT FROM v_body
     OR v_after.definition IS DISTINCT FROM v_definition THEN
    RAISE EXCEPTION '0067 successor preservation postflight failed';
  END IF;
END;
$current_health$;
COMMIT;

/**
 * Fixed client error copy that is thrown as an English Error message and later
 * shown to members (status messages, notices, publish errors). The throwing
 * code and its safe-message allow-lists keep comparing the English text; the
 * display boundary (normalizeStatusMessage, postPublishErrorMessage) maps an
 * exact English match to the active locale with localizeKnownMessage().
 */
export const safeErrors = {
  signInAgainBeforeSharingYourStory: "Sign in again before sharing your story.",
  chooseAnApprovedCircleOrAllSigned:
    "Choose an approved circle or All signed-in people.",
  removeUnsupportedCharactersFromYourStory:
    "Remove unsupported characters from your story.",
  keepYourStoryWithin2000Characters: "Keep your story within 2,000 characters.",
  textStoriesCannotIncludeMedia: "Text stories cannot include media.",
  addAStoryOrAFewWords: "Add a story or a few words first.",
  chooseATextPhotoOrVideoStory: "Choose a text, photo, or video story.",
  chooseAPhotoOrVideoBeforePublishing:
    "Choose a photo or video before publishing.",
  useAManagedUploadForYourStory:
    "Use a managed upload for your story. Choose the media again.",
  retryThePendingStoryBeforeChangingYour:
    "Retry the pending story before changing your draft.",
  secureStoryPublicationIdentityIsUnavailableYour:
    "Secure story publication identity is unavailable. Your draft has been kept.",
  prepareTheStoryBeforePublishing: "Prepare the story before publishing.",
  unableToReachTheAPICheckYour:
    "Unable to reach the API. Check your connection and try again.",
  liveRelayCredentialsAreUnavailablePleaseRetry:
    "Live relay credentials are unavailable. Please retry.",
  chooseAJPEGPNGWebPPhotoOr:
    "Choose a JPEG, PNG, WebP photo or MP4 video. Other formats aren’t supported yet.",
  keepYourPhotoOrVideoUnder20: "Keep your photo or video under 20 MB.",
  thisMediaFileCouldNotBeRead: "This media file could not be read.",
  retryThePendingPublicationBeforeChangingYour:
    "Retry the pending publication before changing your draft.",
  cameraAndMicrophoneAreNotReady: "Camera and microphone are not ready.",
  weCouldntConfirmSetupForThisAccount:
    "We couldn’t confirm setup for this account.",
  chooseAJoinedPublicCircleFirst: "Choose a joined public circle first.",
  thatCircleIsNoLongerAvailableFor:
    "That circle is no longer available for this introduction. Choose a joined public circle or explore instead.",
  circleCoversNeedAJPEGPNGOr: "Circle covers need a JPEG, PNG, or WebP photo.",
  signInToShareYourStory: "Sign in to share your story.",
  theSelectedCircleIsUnavailableYourDraft:
    "The selected circle is unavailable. Your draft and audience have been kept.",
  storyPublicationCouldNotBeConfirmedFor:
    "Story publication could not be confirmed for this account.",
  theCameraDidNotReturnAVideo: "The camera did not return a video file.",
  thisMP4FileIsIncompleteOrDamaged:
    "This MP4 file is incomplete or damaged. Record it again and try again.",
  chooseAStandardMP4VideoQuickTimeWebM:
    "Choose a standard MP4 video. QuickTime, WebM, and other video formats are not supported.",
  thisVideoMustUseH264Video: "This video must use H.264 video with AAC audio.",
  thisVideoIsMissingTheMetadataNeeded:
    "This video is missing the metadata needed to publish it.",
  theVideoUploadLimitIsUnavailableTry:
    "The video upload limit is unavailable. Try again shortly.",
  keepYourRecordedVideoUnderTheAllowed:
    "Keep your recorded video under the allowed size.",
  thisRecordingIsLongerThanTheSelected:
    "This recording is longer than the selected time limit.",
  thisFragmentedMP4RecordingIsNotSupported:
    "This fragmented MP4 recording is not supported.",
  thisRecordingIsNoLongerAvailableRecord:
    "This recording is no longer available. Record it again and try again.",
  thisVideoFileCouldNotBeRead:
    "This video file could not be read. Record it again and try again.",
  thisVideoFileChangedBeforeItCould:
    "This video file changed before it could be inspected.",
  thisVideoFileCouldNotBeRead2: "This video file could not be read completely.",
  thisRecordingChangedAfterPreviewRecordIt:
    "This recording changed after preview. Record it again and try again.",
  retrySafePublishingIsTemporarilyUnavailableYour:
    "Retry-safe publishing is temporarily unavailable. Your local draft has been kept.",
} as const;

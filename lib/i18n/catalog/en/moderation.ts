export const moderation = {
  pendingAppeal: "Pending appeal",
  pendingAppeals: "Pending appeals",
  noPendingAppeals: "No pending appeals.",
  pendingAppealsDescription: "Appeals awaiting a decision will appear here.",

  decisionKept: "Kept",
  decisionRemoved: "Removed",
  thisReportsLinkIsntValid: "This Reports link isn’t valid.",
  returnToACircleToReview: "Return to a circle to review its reports.",
  checkYourConnectionThenTryAgain:
    "Check your connection, then try again before reviewing this circle’s reports.",
  reportsAreForCircleManagers: "Reports are for circle managers.",
  signInWithAnOwnerOr:
    "Sign in with an owner or moderator account to review this circle’s reports.",
  openReportCase: "Open report case {id}",
  opensTheCurrentReportDetailsAnd:
    "Opens the current report details and review history.",
  lastReported: "Last reported {lastReportedAt} · {statusLabel}",
  appeal: "Appeal",
  theAuthorAppealedThisRemoval: "The author appealed this removal.",
  thisAppealWasReviewedAndThe:
    "This appeal was reviewed and the removal stands.",
  reviewerNote: "Reviewer note: {decisionNote}",
  youCantDecideAnAppealAbout:
    "You can’t decide an appeal about your own post. Another current owner or moderator can review it.",
  appealDecisionNote: "Appeal decision note",
  optionalNoteForTheAppealRecord: "Optional note for the appeal record",
  upholding: "Upholding…",
  upholdRemoval: "Uphold removal",
  overturning: "Overturning…",
  overturn: "Overturn",
  overturnRemoval: "Overturn removal",
  noFinalDecisionHasBeenRecorded: "No final decision has been recorded yet.",
  by: "{decision} by",
  aFormerReviewer: "a former reviewer",
  backToReportsQueue: "Back to Reports queue",
  reportsQueue: "Reports queue",
  yourModerationAccessChanged: "Your moderation access changed.",
  refreshYourCurrentPermissionsBeforeViewing:
    "Refresh your current permissions before viewing or reviewing this report.",
  weCouldntLoadThisReport: "We couldn’t load this report.",
  reportsAreAvailableOnlyToCurrent:
    "Reports are available only to current owners and moderators of this circle.",
  circleCare: "CIRCLE CARE",
  reviewReportedMomentsForThisCircle:
    "Review reported moments for this circle. Reporter identities are never shown here.",
  refreshYourCurrentPermissionsBeforeViewing2:
    "Refresh your current permissions before viewing or acting on these reports.",
  weCouldntLoadReports: "We couldn’t load Reports.",
  noOpenReports: "No open reports.",
  noResolvedReports: "No resolved reports.",
  whenThisCircleHasAReport:
    "When this circle has a report to review, it will appear here.",
  finalKeepAndRemoveDecisionsWill:
    "Final Keep and Remove decisions will appear here.",
  showMoreReports: "Show more reports",
  youveReachedTheEndOfThese: "You’ve reached the end of these reports.",
  decision: "Decision",
  keptFinal: "Kept — final",
  removedFinal: "Removed — final",
  removedHoldDaysLeft: {
    one: "Held for {count} more day, then permanently deleted.",
    other: "Held for {count} more days, then permanently deleted.",
  },
  removedHoldEndsWithAppeal:
    "Hold ended. Kept until the appeal is decided, then deleted if upheld.",
  removedHoldEnded: "Hold ended. It will be permanently deleted shortly.",
  removedPermanentlyDeleted: "Permanently deleted after its 90-day hold.",
  finalCasesAreReadOnlyAnd:
    "Final cases are read-only and later reports do not reopen them automatically.",
  youCantReviewYourOwnMoment: "You can’t review your own moment.",
  anotherCurrentOwnerOrModeratorCan:
    "Another current owner or moderator can review this report. It will remain open until then.",
  addAnOptionalPrivateReviewerNote:
    "Add an optional private reviewer note. It is limited to {MODERATION_NOTE_MAX} characters.",
  resolutionNote: "Resolution note",
  optionalNoteForTheCirclesReviewer:
    "Optional note for the circle’s reviewer history.",
  optionalNoteForTheReviewHistory: "Optional note for the review history",
  keeping: "Keeping…",
  keepMoment: "Keep moment",
  removing: "Removing…",
  removeMoment: "Remove moment",
  confirmRemoval: "Confirm removal",
  removeThisMoment: "Remove this moment?",
  thisRecordsAFinalRemoveDecision:
    "This records a final Remove decision and removes the current moment from the circle. It does not confirm provider-object erasure.",
  confirmRemove: "Confirm Remove",
  showReports: "Show {label} reports",
  backToCircle: "Back to circle",
  reviewHistory: "Review history",
  whyPeopleReportedThis: "Why people reported this",
  noReportReasonsAreAvailable: "No report reasons are available.",
  reportCase: "REPORT CASE",
  reviewReports: "Review reports",
  lastReported2: "{reportCount} {value} · last reported {lastReportedAt}",
  currentMoment: "Current moment",
  reportedMomentBy: "Reported moment by {name}",
  thisMomentIsUnavailable: "This moment is unavailable.",
  youCanStillRecordAFinal:
    "You can still record a final Keep or Remove decision for this case.",
  open: "Open",
  resolved: "Resolved",
  recordingKeepDecision: "Recording Keep decision…",
  recordingRemoveDecision: "Recording Remove decision…",
  keepDecisionRecorded: "Keep decision recorded.",
  removeDecisionRecorded: "Remove decision recorded.",
  weCouldntRecordThatDecisionPlease:
    "We couldn’t record that decision. Please try again.",
  remove: "Remove",
  keepTheResolutionNoteUnderCharacters:
    "Keep the resolution note under {MODERATION_NOTE_MAX} characters.",
  d6AppealRestored:
    "The removal was overturned. The content is available to you again. The case remains on record.",
  d6AppealUnavailable:
    "The removal was overturned on the record, but the content remains unavailable to you. The case remains on record.",
  d6AppealPurged:
    "The removal was overturned on the record. The content was permanently deleted and cannot be restored from this case. The case remains on record.",
  d6AppealUnknown: "The removal was overturned. The case remains on record.",
  d6AppealLimit:
    "{count}/{max} Unicode code points after trimming outer whitespace. Maximum {max}.",
  d6AppealShorten:
    "Shorten your text by {excess} code points to stay within the {max}-code-point limit. Your draft has not been cut.",
  d6ModeratorAppealError:
    "We couldn’t record your appeal decision. Your note is still here. Check your connection, then retry your decision.",
  d6CaseIdentity: "Case #{id}",
} as const;

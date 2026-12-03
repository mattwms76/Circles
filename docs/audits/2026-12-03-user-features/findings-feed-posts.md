# Findings — Home feed, posts, composer, comments, reporting, sharing, media, stories, lists (FEED)

Repo: mattwms76/Circles @ 9a05fa4 (read-only review). Paths are relative to the repo root.

Summary by type: BUG 3 · STATE 2 · FRICTION 5 · A11Y 1 · I18N 1 · PERF 3 · IDEA 3 (18 findings total; FEED-12 is tagged PERF+BUG and is counted once, as PERF)

---

### [FEED-01] Stop telling signed-in members their feed is "example content" that "starts with sign-in" [BUG]

- **User impact**: Every signed-in member who scrolls to the end of Home sees "You're all caught up… Example community content · Your own story starts with sign-in." Screen-reader users hear "End of feed. Example community content. Your own story starts with sign-in." This is guest/demo copy. It tells real members their real feed is fake and that they need to sign in, when they already have.
- **Evidence**:
  - `app/(tabs)/index.tsx:282-311`: the end-of-feed block renders `feed.endOfFeedExampleCommunityContent` (a11y label) and `feed.exampleCommunityContentYourOwnStory` (caption) with no `authState` check.
  - `lib/i18n/catalog/en/feed.ts:31-33,68`: the copy itself ("Example community content… starts with sign-in").
  - `server/age-gate.ts:18`: `spaceProcedure = protectedProcedure.use(...)`. The feed is signed-in only, so only members ever reach this state.
  - `lib/feed-ui-helpers.ts:323-326`: `showEnd` depends only on paging state.
- **Effort**: S
- **Risk**: LOW. Copy and conditional only.
- **Confidence**: HIGH
- **Fix sketch**: Remove the "example content / sign-in" caption and a11y text for authenticated viewers. Keep "You're all caught up" and perhaps a "Make a moment" button that links to `/create`.

### [FEED-02] Let people pick a reason when reporting a post, like they can for comments and messages [FRICTION]

- **User impact**: Tapping "Report inappropriate content" in a post's options sends the report immediately with no reason step and no confirmation. The reason is always the fixed English string "Inappropriate or harmful content". Comments, messages, people and live streams get the six-reason picker; posts do not. So a child-safety concern about a post reaches moderators as the same generic string as mild spam, and a mis-tap files a report with no undo.
- **Evidence**:
  - `hooks/post-card/use-post-card-actions.ts:121-145`: `report.mutate({ postId, reason: "Inappropriate or harmful content" })`, called directly from the button.
  - `components/post-card/post-card-menu-modal.tsx:88-96`: the Report button's `onPress={submitReport}`, with no intermediate step.
  - `components/report-controls.tsx:55-87`: the `ReportReasons` picker over `REPORT_REASONS`, used for comments/messages (`:210`, `:290`) and live (`app/live/[id].tsx:593`), but not posts.
  - `server/social-router-posts.ts:94-98`: the legacy `social.report` endpoint takes free-text `reason`. Posts are already a `REPORT_TARGET_TYPES` member (`shared/safety-reasons.ts:14-21`).
- **Effort**: S–M
- **Risk**: LOW. Reuses the existing reason component and the generic report mutation.
- **Confidence**: HIGH
- **Fix sketch**: In the post options modal, swap the one-tap button for a "report" step that renders `<ReportReasons>` and submits through `useReport({ targetType: "post", targetId })`. Then retire the hard-coded reason.

### [FEED-03] Confirm before deleting your own post (comments and stories already do) [FRICTION]

- **User impact**: "Remove my moment" deletes the post the moment it is tapped. There is no "Are you sure?" and no undo, so photos, captions, comments and likes are gone after one mis-tap in a small centred dialog. Deleting a comment or a story asks first, so the app is inconsistent.
- **Evidence**:
  - `hooks/post-card/use-post-card-actions.ts:160-181`: `removePost` calls `remove.mutate` straight away.
  - `components/post-card/post-card-menu-modal.tsx:98-106`: `onPress={removePost}`.
  - `components/report-controls.tsx:158-165`: comment/message delete goes through `confirmAction(...)` first.
  - `components/stories-viewer-playback.tsx:244-283`: story delete has a confirm step (`window.confirm` / native alert).
- **Effort**: S
- **Risk**: LOW
- **Confidence**: HIGH
- **Fix sketch**: Wrap `removePost` in the same `confirmAction(t(...), t(...), t("common.delete"))` used for comments. Optionally show an "Undo" toast if deletion is soft on the server.

### [FEED-04] Allow editing a post's caption (and comments) after publishing [FRICTION]

- **User impact**: A typo, wrong circle mention or missing detail can only be fixed by deleting the post, which also loses its likes and comments, and posting again. Members expect at least caption editing in a social feed. The same applies to comments, which can only be deleted.
- **Evidence**:
  - `server/social-router-posts.ts:24-99`: post procedures are create, publicationStatus, like, share, save, commentsPage, comment, deletePost and report. There is no update/edit.
  - `server/social-router-safety.ts:21-23`: comments have `deleteComment` only.
  - `drizzle/schema.ts:223-240`: `posts.updatedAt` exists but no write path sets it.
  - Repo-wide search for `editPost|updatePost|editComment` in `server/ shared/ app/ components/ hooks/` returns only `deleteComment`.
- **Effort**: M–L. Needs a mutation, moderation considerations (edit after report), an "edited" marker, cache updates and tests.
- **Risk**: MED. Editing reported content needs moderation-evidence handling (keep the original text for open reports).
- **Confidence**: HIGH (absence confirmed in routers and UI)
- **Fix sketch**: Add a `social.editPost({postId, text})` that is author-only, text-only, records `updatedAt` and keeps the prior text for any open report. Add an "Edit caption" item in the options modal and an "Edited" meta label on the card.

### [FEED-05] Add Report (and Mute) to the story viewer — the backend already supports story reports [FRICTION]

- **User impact**: Someone who sees a harmful or harassing story has no way to report it from the viewer. The only story action is "Delete" for the author's own story. They have to leave, find the person and report the account instead, and moderators never see which story was the problem.
- **Evidence**:
  - `server/social-messages-thread.ts:378-388`: `reportableTargetSubject` handles `targetType === "story"` via `storyReportSubject`.
  - `server/stories-service.ts:733`: `storyReportSubject` exists.
  - `shared/safety-reasons.ts:14-21`: `"story"` is a valid `REPORT_TARGET_TYPES` entry.
  - `components/stories-viewer-playback.tsx:244-283,393-397`: delete is the only action. Searching the stories viewer components and the whole UI for `targetType="story"` finds no usage (the only `targetType=` uses are comment, message and live_stream).
- **Effort**: S–M
- **Risk**: LOW. The server path exists and is visibility-checked.
- **Confidence**: HIGH
- **Fix sketch**: For non-own stories, add a "Report" control in the viewer footer that pauses playback and opens `<ReportReasons>` with `useReport({ targetType: "story", targetId: story.id })`. Resume when it closes.

### [FEED-06] Make "Share" send something a recipient can open, not an internal media path [BUG]

- **User impact**: Sharing a moment sends the English text "`<Name> on Circles: <full caption>`" plus the raw `post.media` value. For uploaded photos and videos that value is the app's authenticated, encrypted managed-media path, which the recipient cannot open. There is no link back to the post, so the recipient gets a dead or useless URL. The full caption of a private-circle post is also copied out without any hint. The share count goes up even when the sheet is dismissed without sharing, despite the code comment saying otherwise.
- **Evidence**:
  - `components/post-card/post-card-action-bar.tsx:123-134`: `Share.share({ message: \`${post.author.name} on Circles: ${post.text}${post.media ? \`\n${post.media}\` : ""}\` })`. It then calls `recordShare()`without checking`result.action`(iOS returns`dismissedAction`).
  - `shared/media.ts:80-103`: managed media resolves only through the authenticated `/api/media/<key>` route, so it is not publicly fetchable.
  - `hooks/post-card/use-post-card-interactions.ts:308-316`: share recorded fire-and-forget.
  - `app/` has no post-detail route (`(tabs) account chat circle live moderation oauth person stories updates`), so there is nothing to link to.
- **Effort**: M (with a permalink, see FEED-IDEA-2); S to just drop the media path and check `result.action`.
- **Risk**: LOW
- **Confidence**: HIGH
- **Fix sketch**: Share a translated message with a deep link to the post (`circles://post/<id>` / web URL) instead of `post.media`. Only call `recordShare()` when `result.action === Share.sharedAction`. Consider disabling or warning on share for private-circle posts.

### [FEED-07] Stop refetching every loaded feed page after each like, save, share or comment [PERF]

- **User impact**: Each heart, bookmark, share or comment invalidates all `social.feedPage` infinite queries, both Home filters and profile feeds. React Query then refetches every loaded page. A member who has tapped "Show more" three times and likes a post triggers a re-download of 80 posts. Each post is served by its own DB transaction plus a `postOutputWithDb` lookup on the server. On mobile data this means visible lag, battery use and possible list jumps, even though the like itself is already shown optimistically.
- **Evidence**:
  - `hooks/post-card/use-post-card-interactions.ts:281,314,345`: `invalidatePostFeeds(utils)` on like, share and save success.
  - `hooks/post-card/use-post-card-actions.ts:88`: also after every comment, plus `comments.refetch()`.
  - `lib/source-query-invalidation.ts:53-57`: `invalidatePostFeeds` = `invalidateAll([utils.social.feedPage])` (all inputs).
  - `server/social-feed.ts:47-56,320-356`: per-candidate `db.transaction(assertPostAccess…; postOutputWithDb…)`, an N+1 per page.
- **Effort**: M
- **Risk**: MED. Cache-patching must keep the safety rules (blocked or taken-down content) intact.
- **Confidence**: HIGH
- **Fix sketch**: On like, save or share success, patch the single post in cached `feedPage` pages with `utils.social.feedPage.setInfiniteData` (liked/likes/saved/shares). Invalidate only the "saved" filter on save. Batch `postOutputWithDb` per page on the server.

### [FEED-08] Make the feed actually virtualised and scroll-driven (and add pull-to-refresh) [PERF]

- **User impact**: The Home feed, Discover and comments are described as "windowed virtualised", but the `FlatList` is rendered with `scrollEnabled={false}` inside the app shell's own vertical `ScrollView`. Without its own scroll events, FlatList cannot window, so every loaded card (images, video posters, comment sheets, modals) stays mounted as members page deeper, and memory and jank grow. Members also have to find and tap "Show more moments" at the bottom; there is no infinite scroll. There is no pull-to-refresh to see new posts, so the only refresh is leaving and returning. The comments sheet renders every loaded comment with a plain `.map`.
- **Evidence**:
  - `components/virtual-list.tsx:19-25,55-76`: the docstring claims "Windowed virtualised list for Feeds, Discover, and Comments", but the code uses `scrollEnabled={false}` with no `onEndReached`.
  - `components/app-shell.tsx:612-630`: children are wrapped in a vertical `ScrollView` with no `RefreshControl`. Searching for `RefreshControl` in `app/ components/` finds nothing.
  - `app/(tabs)/index.tsx:237-241,273-280`: `VirtualList` inside the shell, plus a manual "Show more moments" button.
  - `components/post-card/post-card-comments-modal.tsx:147-187`: `commentItems.map(...)` inside a `ScrollView`.
- **Effort**: M–L. Home must become a single FlatList with header/footer components (intro, stories rail, filters as `ListHeaderComponent`).
- **Risk**: MED. Layout regression risk on web/wide layouts; needs visual QA.
- **Confidence**: MED (nested-list behaviour is from RN semantics; not run on device)
- **Fix sketch**: Give `AppShell` a `scroll={false}` mode for Home. Render one scrolling `FlatList` with the intro, rail and filters as `ListHeaderComponent`, `onEndReached` → `fetchNextPage`, and `refreshControl` → `refetch`. Keep the "Show more" button only as an accessible fallback.

### [FEED-09] Don't silently throw away a composer draft when the person closes or leaves [STATE]

- **User impact**: Text, a picked photo or a freshly recorded video in the composer exists only in React state. Tapping ✕, using the back gesture, or switching tabs discards it with no "Discard draft?" prompt. The recorded video file is actively deleted on blur. Someone who records a 30-second clip, checks a message and comes back finds it gone.
- **Evidence**:
  - `components/create/create-header.tsx:26-37`: Close calls `router.back()` / `replace("/")` directly, with no confirm.
  - `hooks/create/use-create-focus.ts:85-90`: the blur cleanup does `deleteRecordedVideo(owned.localUri)`, `setRecordedDraft(null)` and `setAsset(null)`.
  - `hooks/create/use-create-base.ts:28`: `draftText` is plain `useState`. A search for `beforeRemove|usePreventRemove|discard` in `hooks/create components/create app/create.tsx` finds nothing.
  - Contrast: `lib/offline-draft-outbox.ts` already persists drafts (see FEED-IDEA-1).
- **Effort**: S for a discard prompt; M for persistence.
- **Risk**: LOW
- **Confidence**: HIGH
- **Fix sketch**: When the draft is non-empty, intercept Close and navigation (`usePreventRemove`) with a translated "Discard this moment?" confirm. Stop deleting a recorded video on a simple tab blur; delete it only on explicit discard or successful publish.

### [FEED-10] Show the real reason when a story, circle or live setup fails, not post-specific or generic copy [BUG]

- **User impact**: The composer runs every mode's errors through the post publish error mapper:
  - Circle creation without a confirmed date of birth (`PRECONDITION_FAILED`) says "Retry-safe publishing is temporarily unavailable. Your local draft has been kept.", which is wrong and unhelpful.
  - A circle `CONFLICT` would say "The original publication cannot be reused…".
  - Story-specific messages ("The selected circle is unavailable…", "Stories are not available yet…", "Sign in to share your story.") and "Circle covers need a JPEG, PNG, or WebP photo." are not in the allow-list, so people only see "Could not share. Your draft is still here. Please try again." and can retry forever without learning what to change.
- **Evidence**:
  - `hooks/create/use-create-submit.ts:119,147-149,137,203`: story errors thrown as English `Error`s.
  - `hooks/create/use-create-submit.ts:288-294`: `postPublishErrorMessage(error)` applied to all modes (story, circle, live).
  - `lib/post-publish-error.ts:3-18,21-46`: allow-list holds only recording/post strings; code→message mapping is post-specific (`PRECONDITION_FAILED` → "Retry-safe publishing…").
  - `server/social-circles-membership.ts:95-96`: circle creation throws `PRECONDITION_FAILED "Confirm your date of birth first"`.
  - `hooks/create/use-create-media.ts:251-253`: circle-cover error string, not in the allow-list. `shared/stories.ts:68-69`: `STORIES_UNAVAILABLE_MESSAGE` (English, not in the allow-list).
- **Effort**: S–M
- **Risk**: LOW
- **Confidence**: HIGH
- **Fix sketch**: Pass `snapshot.mode` into the error mapper with per-mode messages. For circle `PRECONDITION_FAILED`, link to DOB confirmation. Move the thrown story and circle-cover strings into the catalogue and the allow-list (or throw typed error codes).

### [FEED-11] Show upload progress and allow cancelling a slow media upload [STATE]

- **User impact**: Publishing a video re-encodes it, base64-encodes the whole file in memory and sends it as one tRPC JSON request (33% larger). The only feedback is the static text "Preparing and uploading encrypted media". The draft is locked and the composer's ✕ is disabled while this runs. On a slow or flaky connection a member stares at a spinner with no percentage, no time estimate and no way to back out, short of killing the app.
- **Evidence**:
  - `components/create/create-publish-actions.tsx:78-88`: one static status line while `isPublishing`.
  - `components/create/create-header.tsx:29,37`: Close is ignored or disabled while `draftEditingLocked()` / `isDraftLocked`.
  - `hooks/create/use-create-media.ts:263-300`: compress → `base64` → single `upload.mutateAsync({ base64, ... })`.
  - `server/social-router-inputs.ts:141`: `MAX_BASE64_CHARACTERS` sized for whole-file base64 payloads.
- **Effort**: M (progress + cancel via `AbortController`); L for chunked/streamed uploads.
- **Risk**: MED. Cancel must not leave a half-published post; uploads already support discard/reuse per docs/cba06-media-lifecycle.md.
- **Confidence**: HIGH
- **Fix sketch**: Split the stage text into compressing → uploading (with byte progress via an XHR/fetch upload) → publishing. Allow "Cancel upload" before the publish request starts (`postRequestStarted === false`), keeping the draft. Longer term, move to a binary or multipart upload endpoint.

### [FEED-12] Pause feed videos when they scroll away or the screen loses focus [PERF] [BUG]

- **User impact**: Once a member taps play on a feed video, it loops with sound indefinitely. Nothing pauses it on scroll-out, tab switch, opening comments or app backgrounding. Because cards are never unmounted (see FEED-08), several videos can end up playing at once, and audio continues while the member reads elsewhere. After one failed retry the video stays "unavailable" with no further retry.
- **Evidence**:
  - `components/post-video.tsx:100-104`: `p.loop = true; p.play()`. There is no visibility, focus (`useIsFocused`) or `AppState` handling anywhere in the file.
  - `components/post-video.tsx:46-50`: `onRetry` only while `retryAttempt === 0`, so it is a dead end after that.
  - `components/post-video.tsx:141-149`: `VideoView` with `nativeControls` but `accessible` plus `accessibilityRole="image"`, which groups the native controls into one image element for screen readers (A11Y side-effect).
  - Contrast: `components/stories-viewer-playback.tsx:143-151` pauses on `AppState`/hold.
- **Effort**: S–M
- **Risk**: LOW
- **Confidence**: MED (behaviour inferred from expo-video semantics and missing handlers; not observed on device)
- **Fix sketch**: Pause the player on screen blur and `AppState` background, and on leaving the viewport (via FlatList `onViewableItemsChanged` once FEED-08 lands). Default to muted with a tap to unmute. Allow repeated retries. Drop `accessibilityRole="image"` so the native controls stay reachable.

### [FEED-13] Translate the remaining hard-coded English in feed, report and comment surfaces [I18N]

- **User impact**: People using the app in another language still see or hear English:
  - all six report reasons;
  - "this comment"/"this message" spliced into translated sentences;
  - screen-reader values "12 likes" and "3 comments";
  - the share text "… on Circles: …";
  - comment push notifications ("New comment / Someone commented on your post.");
  - raw server or transport error text in the Home feed error card.

  Comment counts also read "View all 1 comments", because plural forms are not used even though the i18n layer supports them.

- **Evidence**:
  - `shared/safety-reasons.ts:2-9`: `REPORT_REASONS` English labels, rendered verbatim by `components/report-controls.tsx:75-82` (`title={reason}`).
  - `components/report-controls.tsx:156,210,290`: `noun = "comment" | "message"` and ``targetLabel={`this ${noun}`}`` passed into `t(...)`.
  - `components/post-card/post-card-action-bar.tsx:67,100,127`: `` `${likeCount} likes` ``, `` `${post.comments} comments` ``, the English share template.
  - `server/social-comments.ts:164-171`: push `title: "New comment"`, `body: "Someone commented on your post."`.
  - `app/(tabs)/index.tsx:204-206`: `text={feed.error?.message || t(...)}` shows the server message verbatim. `lib/i18n/catalog/en/feed.ts` `openComments`/`viewAllComments` are flat strings, while `lib/i18n/index.ts:119-177` supports `one`/`other` forms.
- **Effort**: M (catalogue keys plus server push localisation by recipient locale)
- **Risk**: LOW. The server must keep storing a stable reason code; translate only the label.
- **Confidence**: HIGH
- **Fix sketch**: Store report reasons as codes with translated labels, and pass translated nouns. Move a11y values and share copy into `feed.*` keys with plural forms. Map feed errors to fixed catalogue copy. Localise push copy using the recipient's saved locale.

### [FEED-14] Let authors add alt text, and stop cropping every photo to the same landscape frame [A11Y]

- **User impact**: Blind and low-vision members hear only "Photo shared by Sam" or "Video shared by Sam" for every image, because the composer cannot capture a description and the data model has nowhere to store one. Sighted members lose content too: every photo is forced into a 1.38:1 `cover` frame, so portrait photos are cropped (heads and text cut off), and there is no tap-to-view-full-image.
- **Evidence**:
  - `hooks/post-card/use-post-card-comment-access.ts:126-129`: the media label is always `feed.photoSharedBy` / `feed.videoSharedBy` with the author name.
  - `drizzle/schema.ts:223-240`: `posts` has `media` and `mediaType` only, with no alt/description column. `server/social-router-inputs.ts:168-180`: `createPostInput` has no alt field.
  - `components/post-card/post-card-media.tsx:21-24`: `aspectRatio: 1.38`, `contentFit="cover"`, with no `onPress`. `components/post-video.tsx:14` uses the same fixed frame.
- **Effort**: M (schema column, input, composer field, card label, tests)
- **Risk**: LOW
- **Confidence**: HIGH
- **Fix sketch**: Add an optional `mediaAlt` (≤ 1,000 chars) to posts and stories, an "Add a description" field under the media preview in `create-media-section.tsx`, and use it as the image `accessibilityLabel`. Keep the author label as the fallback. Size images by their stored aspect ratio (clamped) and open a full-screen viewer on tap.

### [FEED-15] Make the comment conversation easy to join and follow [FRICTION]

- **User impact**:
  - Comments load oldest-first, 20 at a time, and the input sits at the very bottom of the scroll after all loaded comments and the "Load more comments" button. On a busy post you scroll past everything to type.
  - After sending, your own comment does not appear until you page through to the end, because it is newest and the refetch only returns the first 20 oldest.
  - The post author's push notification is a generic "Someone commented on your post." that carries no post ID, so tapping it cannot open that post or conversation.
- **Evidence**:
  - `server/social-comments.ts:117`: `orderBy(asc(comments.createdAt), asc(comments.id))` with a forward cursor.
  - `hooks/post-card/use-post-card-comment-access.ts:59-60`: `limit: 20`.
  - `components/post-card/post-card-comments-modal.tsx:93-256`: input and send button are inside the same `ScrollView`, after the list and "Load more".
  - `hooks/post-card/use-post-card-actions.ts:84-88`: no optimistic insert, only `comments.refetch()` of loaded pages.
  - `server/social-comments.ts:164-171`: push `data: { kind: "comment_on_your_post" }` with no `postId` or actor name.
- **Effort**: M
- **Risk**: LOW
- **Confidence**: HIGH
- **Fix sketch**: Pin the comment input below the scroll area (outside the `ScrollView`). Load newest-first, or jump to the end, and optimistically append the sender's comment. Include `postId` (and the commenter's display name, honouring privacy settings) in push data so it deep-links to the post.

---

## Direction (grounded feature ideas)

### [FEED-IDEA-1] Wire the already-built offline draft outbox into the composer and comments [IDEA]

- **User impact**: People on trains or with patchy signal lose posts and comments today (see FEED-09 and FEED-11). A durable, actor-scoped outbox already exists, is unit-tested and is cleared on logout, but nothing ever queues into it, so members get no benefit.
- **Evidence**:
  - `lib/offline-draft-outbox.ts:8-29`: typed items for `post`, `comment` and `message`.
  - `lib/offline-draft-outbox.ts:85,108,157,176`: `listOfflineDrafts`, `enqueueOfflineDraft`, `removeOfflineDraft`, `flushOfflineDraftOutbox`.
  - Repo search (excluding tests): only `clearOfflineDraftOutbox` is imported (`lib/actor-boundary.ts:92`, `lib/client-session.ts:263`). `tests/storage-age-and-outbox.test.ts` covers it.
  - It persists to `window.localStorage` only (`:39-65`); native needs a storage adapter.
- **Effort**: M–L
- **Risk**: MED. Must reuse the retry-safe `clientPublishId` so a queued post is never published twice.
- **Confidence**: HIGH
- **Fix sketch**: Autosave text-only composer and comment drafts to the outbox (with a native storage backend). Show a "1 moment waiting to send" chip on Home, and flush through the existing idempotent `createPost` / `comment` mutations on reconnect. Media drafts stay manual.

### [FEED-IDEA-2] Add a post permalink screen (`/post/[id]`) [IDEA]

- **User impact**: There is no URL for a single moment. Shares can't link to it (FEED-06), comment pushes can't open it (FEED-15), and saved or circle posts can't be revisited directly. The app already knows how to render one authorised post outside the feed for Activity items, so the building block exists.
- **Evidence**:
  - `app/updates/[id].tsx:304-308`: resolves one post and renders `<PostCard post={resolved.post} actionsAvailable=...>`.
  - `server/social-feed.ts:47-56`: `postOutputForProtectedRead` already gives an access-checked single post.
  - The `app/` route list has no `post` route.
- **Effort**: M
- **Risk**: LOW. Reuses existing access checks, and NOT_FOUND/FORBIDDEN already map to null.
- **Confidence**: HIGH
- **Fix sketch**: Expose `social.post({postId})` over `postOutputForProtectedRead` and add `app/post/[id].tsx` using `PostCard` with loading, not-found and no-access states. Point share, push and activity links at it.

### [FEED-IDEA-3] Turn "Saved" into a real collection ordered by when you saved it [IDEA]

- **User impact**: Saved posts appear in the order they were originally posted, not when the member saved them. Something saved today from last month is buried, which defeats "save for later". Saved is only reachable from your own profile tab, although Home's filter and the hook already support a `"saved"` filter.
- **Evidence**:
  - `server/social-feed.ts:302-316,347`: the saved filter loads all of a user's bookmark IDs into an `IN (...)` list, then orders by `posts.createdAt`.
  - `drizzle/schema.ts:315-322`: `bookmarks.createdAt` exists but is unused for ordering.
  - `app/(tabs)/index.tsx:51-53` and `hooks/server/use-home-screen-data.ts:7`: the `"saved"` filter is typed but has no Home pill. `hooks/server/use-profile-feed.ts:15`: used only from the profile "Saved" tab.
- **Effort**: M
- **Risk**: LOW
- **Confidence**: HIGH
- **Fix sketch**: Page saved posts by joining `bookmarks` and ordering by `bookmarks.createdAt DESC` with its own cursor (this also removes the unbounded `IN` list). Optionally add a "Saved" pill on Home and an "Unsave" undo toast.

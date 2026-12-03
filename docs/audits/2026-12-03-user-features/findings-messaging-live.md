# Findings — Messaging & Live (area prefix MSG)

Repo: mattwms76/Circles @ 9a05fa4 (read-only). Scope: Messages inbox, DM and circle chat, message requests/DM safety, receipts/typing, chat media, realtime vs polling, Live lobby/room/chat/reactions/scheduling/mutes/ending.

Note on React Query semantics used below: the app uses `@tanstack/react-query` ^5.108 (`package.json:59`) with global `retry: 1` (`app/_layout.tsx:55`). In v5, when a background refetch fails and cached data exists, `error`/`isError` are set while `data` is kept, so UI that branches on `error`/`isError` first will swap out content on one failed poll.

---

### [MSG-01] Stop a failed live-list poll from ending the host's broadcast [BUG]

- **User impact**: A host who is live (and every viewer) can lose the stream because of a short network drop. The live room gets its stream from the global `live.list` query that polls every 4s on native. If one background refetch fails (two attempts with `retry: 1`), the room switches to "We couldn't load this live moment". That unmounts `<LiveMedia>`, and on unmount the host session calls `live.end`. Viewers also lose their player and have to re-join. The same teardown happens if the stream drops out of the list's newest-100 window, because the room then shows "This live moment has ended".
- **Evidence**:
  - `app/live/[id].tsx:136` — `const live = lives.data?.find(...)`. The room's only source is the list. There is no per-stream query.
  - `app/live/[id].tsx:137-141, 445-459` — `livesDisplayState === "error"` and `!live` replace the whole room, including `<LiveMedia>` at `:469`.
  - `lib/fnd001-query-display-state.ts` — `isError` wins over `hasContent`, so cached data is ignored when a refetch fails.
  - `components/live-media-session.ts:1110-1112` — on `release()` (unmount), a host with a generation calls `endHostedStream`. `components/live-media-core.ts:351-358` then runs `api.live.end.mutate`.
  - `server/live-handlers-lifecycle.ts:116` — the list is capped at `.limit(100)` newest rows before visibility filtering.
- **Effort**: M
- **Risk**: MED. This touches the live lifecycle. Keep the media mount stable and only change what wraps it.
- **Confidence**: HIGH
- **Fix sketch**: Add a `live.get({streamId})` query, or at least key the error branch on `isError && !data` (`isLoadingError`) so the room stays mounted with an inline "reconnecting" banner. Never unmount the host's `LiveMedia` because of a list read. End only on explicit host action or a server terminal code.

### [MSG-02] Confirm before a host's back gesture, tab switch or app switch ends the stream [BUG]

- **User impact**: The "End live?" confirmation only appears from the in-page back arrow. An iOS swipe-back, the Android hardware back button, or switching browser tabs ends the broadcast for all viewers immediately. So does any brief "inactive" state on iOS (Control Center, notification shade, incoming-call banner). The host then sees "Rejoin live video to continue", but the stream has already ended, so rejoining fails. This message is also hard-coded English. Stopping the camera when the app is backgrounded is a deliberate privacy decision (SEC27). Ending the whole stream, and offering a rejoin that can't work, is the harmful part.
- **Evidence**:
  - `app/live/[id].tsx:426` — the confirmation (`openEndConfirmation`) is wired only to the in-page back IconButton. `rg beforeRemove|usePreventRemove|BackHandler` finds nothing in app/components/hooks.
  - `components/live-media.native.tsx:322-341` — both `"inactive"` and `"background"` call `onTerminate`.
  - `components/live-media.web.tsx:161-178` — `visibilitychange` to hidden calls `onTerminate("web-hidden")`.
  - `components/capture-lifecycle.ts:54-62` together with `components/live-media-session.ts:865-868` — terminate sends `endHostedStream` for the host.
  - `components/live-media-session.ts:854-857` — the hard-coded English "Live video was disconnected… Rejoin live video to continue." is surfaced through `mediaError` in `app/live/[id].tsx`.
- **Effort**: M
- **Risk**: MED. A host grace period changes the server lease semantics. The existing heartbeat/lease expiry already bounds it.
- **Fix sketch**: Add a `usePreventRemove`/`BackHandler` guard for hosts that opens the existing end modal. On inactive/background, stop capture as today, but let the server lease expire (or set a "host paused" state) instead of calling `live.end`. Show a translated "You paused your stream — resume within N s" message instead of "Rejoin".

### [MSG-03] Keep the thread and inbox on screen when a background poll fails [BUG]

- **User impact**: On native, the chat thread polls every 2s and the inbox every 3s. One failed poll (for example in a lift or on a train) replaces the whole conversation and composer with "This conversation is unavailable" and "Back to inbox". The body text is the raw transport error (e.g. "Failed to fetch"). It comes back on the next successful poll, so the screen flickers between the thread and a dead end. The inbox likewise swaps a populated list for "Your inbox is unavailable right now".
- **Evidence**:
  - `hooks/chat-screen/use-chat-effects.ts:54` — `conversationUnavailable = !!messagesError && !hasOlderPageError`. This does not exclude refetch errors when data is present.
  - `components/chat-screen/chat-screen-view.tsx:157-169` — the unavailable branch replaces `ChatThread` and `ChatComposerArea`, with text `messagesError?.message`.
  - `hooks/chat-screen/use-chat-data.ts:43` — fast 2s polling while the stream is unhealthy (always on native, per `lib/live-chat-refresh.ts:11-13`).
  - `app/(tabs)/messages.tsx:177-193` — the inbox shows the error branch before items, whatever cached data exists.
  - Contrast: `lib/paged-display.ts:54` and `hooks/circle-screen/use-circle-data.ts:101` already model `isRefetchError` separately.
- **Effort**: S
- **Risk**: LOW. Display logic only.
- **Confidence**: HIGH
- **Fix sketch**: Treat `isRefetchError` with existing data as a non-blocking inline "Reconnecting…" banner and keep the transcript and composer mounted. Use a translated, friendly message rather than `error.message`. Keep the hard "unavailable" state for explicit authority errors, which `chatAuthorityLocked` already handles.

### [MSG-04] Don't yank readers to the bottom when a new message arrives [FRICTION]

- **User impact**: Someone scrolled up reading earlier messages in a busy circle chat is snapped to the newest message every time anyone posts, and loses their place. There is also no "N new messages ↓" pill.
- **Evidence**:
  - `lib/transcript-anchor.ts:45-52` — any content growth that isn't a prepended history page calls `scrollToEnd`, whatever the current offset.
  - `hooks/chat-screen/use-chat-effects.ts:114-116` — an extra `scrollToEnd({animated:true})` runs on every change of `newestDeliveredMessageId`.
  - `components/chat-screen/chat-thread.tsx:50-65` — scroll offset is tracked but only used for history anchoring.
- **Effort**: S
- **Risk**: LOW
- **Confidence**: HIGH
- **Fix sketch**: Only auto-scroll if the reader is within ~100px of the bottom, or if the new message is their own. Otherwise show a "New messages" pill that scrolls down when tapped.

### [MSG-05] Tell people why an attachment can't be sent, at pick time [STATE]

- **User impact**: The picker offers any photo or video. Unsupported formats and files over 20 MB only fail when the user taps Send, and the specific reason is thrown away. The user sees "We couldn't prepare this attachment. Try again." Retrying always fails, and the attachment stays stuck in the composer. iPhone library videos are commonly QuickTime, so they will likely hit this (MED: depends on expo-image-picker export defaults). Large uploads also show no progress beyond a disabled button, because the base64 goes through one tRPC call.
- **Evidence**:
  - `hooks/chat-screen/use-chat-actions.ts:88-89` — `mediaTypes: ["images","videos"]` with no format or size check after selection.
  - `lib/media.ts:6-21` — `supportedMime` throws a specific message ("Choose a JPEG, PNG, WebP photo or MP4 video…", "Keep your photo or video under 20 MB."). The message is in English and not in the catalogue.
  - `hooks/chat-screen/use-chat-actions.ts:156, 233-235` — `assetBase64` runs `supportedMime` before `sendWasAttempted`. The catch replaces the error with the generic `chat.weCouldntPrepareThisAttachmentTry`.
  - `components/chat-screen/chat-thread.tsx:271` — playback detection is a `.mp4` URL regex, so the format limit is structural.
- **Effort**: S
- **Risk**: LOW
- **Confidence**: HIGH for discarding the reason. MED for the iOS `.mov` share.
- **Fix sketch**: Validate in `selectMedia` and show translated reasons immediately. Or set the picker's `videoExportPreset` / `preferredAssetRepresentationMode` so iOS returns MP4/JPEG. Pass the specific (translated) reason through instead of the generic toast.

### [MSG-06] Tell live-chat senders when they're muted or rate-limited [FRICTION]

- **User impact**: A viewer the host has muted sees "We couldn't send your message. Try again." on every attempt. The composer stays enabled, so they keep retrying without knowing why. Tapping the heart twice within 5 seconds also gives "We couldn't send that reaction. Try again." The server returns clear reasons, but the client throws them away.
- **Evidence**:
  - `server/live-handlers-chat.ts:124, 175` — `forbidden("The host has muted you in this stream.")` for chat and reactions.
  - `server/live-service-signals.ts:336` — `TOO_MANY_REQUESTS "Live chat is busy. Please wait and retry."`.
  - `shared/live-chat-limits.ts:11-16` — 5 messages per 10s, and 1 reaction per 5s.
  - `app/live/[id].tsx:268-270, 300-302` — the catch ignores the error and shows generic toasts.
- **Effort**: S
- **Risk**: LOW
- **Confidence**: HIGH
- **Fix sketch**: Map FORBIDDEN-muted to a persistent "The host has muted you in this stream" state that disables the composer and heart. Map TOO_MANY_REQUESTS to a short cooldown on the heart button (visual throttle) instead of an error toast. Send a stable error code from the server and translate it on the client.

### [MSG-07] Show live reactions as reactions, not chat lines, and follow the newest chat [FRICTION]

- **User impact**: Each heart tap is saved and shown as a full chat row ("Name / ❤"). In an active stream, hearts push real conversation out of the 270px chat box. They also count toward the per-stream (1,000) and per-person (200) chat row caps, so long or enthusiastic streams hit "Live chat is busy" for everyone sooner. The live chat box also never scrolls to new lines, so viewers have to scroll down by hand to follow along.
- **Evidence**:
  - `server/live-handlers-chat.ts:183-189` — a reaction inserts `liveChat` with `text: "❤"`.
  - `shared/live-chat-limits.ts:6-8` — `MAX_LIVE_CHAT_ROWS_PER_STREAM = 1_000`, `…_PER_PARTICIPANT = 200`. Both kinds share them.
  - `app/live/[id].tsx:626-632` — the chat `ScrollView` has `maxHeight: 270`, no ref and no `scrollToEnd`. Rows are appended oldest-to-newest (`server/live-handlers-chat.ts:68, 84`).
- **Effort**: M
- **Risk**: LOW
- **Confidence**: HIGH
- **Fix sketch**: Store reactions as a counter or separate table and render a floating heart burst plus a count on the video. Exclude them from chat caps. Auto-scroll the live chat when the viewer is at the bottom (same rule as MSG-04).

### [MSG-08] Make host chat moderation reachable, reversible and findable [A11Y]

- **User impact**: The host's "Remove" and "Mute" controls are small coloured text links, about 17px of text plus 8px hitSlop, well under the 44pt target. Remove deletes the line immediately with no confirmation or undo. A muted viewer can only be unmuted from one of their visible chat lines. Once those lines scroll out of the 100-line window, or are removed, the host has no way to unmute them, because there is no muted-viewers list.
- **Evidence**:
  - `components/live/live-chat-message-row.tsx:41-70` — the Pressables wrap `variant="meta"` text with `hitSlop={8}`. There is no minHeight. Remove calls `onRemove` directly.
  - `server/live-router.ts:164-172` — `muteViewer`/`unmuteViewer` exist, but there is no procedure to list mutes. `server/live-handlers-chat.ts:73-82` only annotates rows that are currently returned.
  - `shared/live-chat-limits.ts:6` — `MAX_LIVE_CHAT_POLL_BATCH = 100`.
- **Effort**: M
- **Risk**: LOW
- **Confidence**: HIGH
- **Fix sketch**: Move the actions into a long-press/"⋯" action menu with 44pt rows, matching `ContentActionsMenu` in DMs. Add an undo toast for Remove. Add a host-only "Muted in this stream" sheet backed by a small `live.mutedViewers` query.

### [MSG-09] Give message requests context and close the loop for senders [FRICTION]

- **User impact**: A recipient only sees "{name} wants to message you" with Accept/Decline. There is no avatar, no link to the profile, and no Block/Report, so they have to decide blind or leave the inbox to research the person. Decline is permanent and can't be reviewed. The sender is never told when a request is accepted, so they only find out by tapping Message again. A sender who hits the daily request cap gets the generic "We couldn't open a conversation" instead of the server's "You've sent a lot of message requests today".
- **Evidence**:
  - `components/message-requests.tsx:51-74` — only the name and two buttons are rendered.
  - `server/dm-safety-service.ts:441-457` — the query selects only `name`. There is no avatar or handle (`from: Pick<Profile,"id"|"name">`).
  - `server/dm-safety-service.ts:460-507` — `respondToMessageRequest` sends no realtime event or notification to the sender. `server/social-router-safety.ts:58-69` only opens the conversation for the recipient.
  - `server/dm-safety-service.ts:396-400` together with `components/profile-screen.tsx:146-153` — the TOO_MANY_REQUESTS message is collapsed into `profile.weCouldntOpenAConversationCheck`.
- **Effort**: M
- **Risk**: LOW. Accept notifications should go through `filterNotifiableRecipients`, as sends already do.
- **Confidence**: HIGH
- **Fix sketch**: Return avatar and handle, and make the row open the profile. Add a "⋯" with Block/Report using the existing `PersonSafetyMenu`. On accept, publish an `activity` hint plus an activity item to the sender ("X accepted your message request"). Show the rate-limit message on the profile screen.

### [MSG-10] Fill in thread basics: multi-line compose, copy text, honest group receipts [FRICTION]

- **User impact**: (a) The DM/circle composer is single-line, and Return sends, so people can't write paragraphs or lists. Live chat, by contrast, is multiline. (b) The message menu offers only Delete (own) or Report (others). There is no Copy, so you can't copy an address or link someone sent. (c) In circle chats a message shows "Seen" (green double-check) as soon as any one member reads it. In a 50-person circle that overstates delivery.
- **Evidence**:
  - `components/chat-screen/chat-composer-area.tsx:101-110` — the `TextInput` has no `multiline`, plus `onSubmitEditing={sendMessage}` and `returnKeyType="send"`. Compare `app/live/[id].tsx` (live chat input: `multiline`).
  - `components/report-controls.tsx:252-277` — the menu items are `delete` or `report` only.
  - `server/social-message-rules.ts:69-77` — the circle branch uses `participants.some(...)`. `components/chat-screen/chat-thread.tsx:333-343` renders "Seen".
- **Effort**: S (a, b). M (c).
- **Risk**: LOW
- **Confidence**: HIGH
- **Fix sketch**: Make the composer multiline with a grow limit and keep the Send button. Add "Copy text" via `expo-clipboard`. In circle chats, show "Seen by N", or drop "Seen" and keep "Sent".

### [MSG-11] Debounce inbox search and cut redundant polling [PERF]

- **User impact**: Each keystroke in "Find a conversation" starts a new server query with no cached data. The whole list is replaced by a spinner on every character, so typing feels jumpy. The inbox polls every 3s even when the realtime stream is healthy. On native, the open thread's infinite query re-fetches every loaded history page every 2s, so after "Load earlier messages" ×5 that is 6 requests every 2s. Each request runs per-author profile lookups. The thread itself is an unvirtualised `ScrollView` + `map`.
- **Evidence**:
  - `app/(tabs)/messages.tsx:113-116, 175-176` — `onChangeText={setSearch}` with no debounce. `conversations.isLoading ? <Loading/>` replaces the list.
  - `hooks/server/use-messages-screen-data.ts:22-39` — the query key includes raw `search`. There is no `placeholderData`. `refetchInterval: cursor ? false : 3000` ignores `realtimeStreamHealthy` (unlike the thread at `hooks/chat-screen/use-chat-data.ts:43`).
  - `hooks/chat-screen/use-chat-data.ts:36-46` — `useInfiniteQuery` with `refetchInterval` and no `maxPages`, so every page refetches.
  - `components/chat-screen/chat-thread.tsx:44, 135` — `ScrollView` + `loadedMessages.map`.
- **Effort**: M
- **Risk**: LOW
- **Confidence**: HIGH
- **Fix sketch**: Debounce search by 250ms and use `placeholderData: keepPreviousData` with an inline "searching" hint. Gate the inbox interval on `realtimeStreamHealthy` like the thread does. For native polling, refetch only the newest page (separate live-page query, or `maxPages`). Move the transcript to the app's existing `VirtualList`/inverted `FlatList`.

### [MSG-12] Move remaining English strings in chat and live into the catalogue [I18N]

- **User impact**: Non-English users see English in the inbox and chat, and screen readers announce mixed-language labels. Examples: every empty conversation preview reads "No messages yet" or "Attachment"; DM names can fall back to "Direct message"; requesters can show as "Circles member"; the chat header's spoken label says "Hide/Show … Your conversation"; menus say "Delete this message"; the live disconnect message is English. The client already has translated fallbacks, but the server's non-empty English strings stop them from ever showing.
- **Evidence**:
  - `server/social-message-rules.ts:93-99` — `messagePreview` returns "No messages yet" / "Attachment". That defeats the client fallback at `app/(tabs)/messages.tsx:285` (`conversation.lastMessage || t("chat.noMessagesYet")`).
  - `server/social-messages-access.ts:315` — `"Direct message"`. `server/dm-safety-service.ts:454` — `"Circles member"`.
  - `components/chat-screen/chat-header.tsx:56-57` — `value: identityExpanded ? "Hide" : "Show"` and `"Your conversation"` are passed into `chat.fullConversationName`.
  - `components/report-controls.tsx:156, 211, 290` — the English noun `"comment"/"message"` and `` `this ${noun}` `` are interpolated into translated strings.
  - `components/live-media-session.ts:856`, `lib/media.ts:16, 20`, and `components/live/scheduled-streams-panel.tsx:36` (raw `failure.message` shown).
- **Effort**: S
- **Risk**: LOW
- **Confidence**: HIGH
- **Fix sketch**: Return empty or typed values from the server (`lastMessageKind: "none"|"attachment"|"text"`, `name: null`) and translate on the client. Replace the noun interpolation with separate catalogue keys per target type. Route the media and live messages through `t()`.

### [MSG-13] Let people mute a busy circle chat, and make message pushes useful [FRICTION]

- **User impact**: Every message in every circle chat sends a push to every approved member. The only way to quiet a busy circle is to mute each sender one by one, and there is no per-conversation mute or notification setting. Every push (messages and scheduled-stream reminders) arrives as "Circles — Open Circles to check for updates." and tapping it can't open the conversation. The client has a route resolver, but no route data is ever sent. Generic payloads are a deliberate privacy decision. The missing per-conversation mute is not.
- **Evidence**:
  - `server/social-messages-thread.ts:262-287` — a push for each approved circle participant on every send (filtered only by user-level mute/block).
  - `server/push-notifications.ts:255-277` — `_payload` is ignored, and the wire body is always the generic text.
  - `server/scheduled-streams.ts:181-188` — the reminder title and body ("starts in 15 minutes…") are discarded by the above.
  - `lib/push-registration.ts:153-161` + `lib/push-routing.ts:62` — the tap router expects a route that is never present.
  - `drizzle/schema.ts:397-408` — `conversationParticipants` has no muted or notification column. `rg muteConversation` finds nothing in server or UI.
- **Effort**: M
- **Risk**: LOW
- **Confidence**: HIGH
- **Fix sketch**: Add `mutedUntil` to `conversationParticipants`, a "Mute this chat" option in the chat header, and filter pushes on it. To keep the privacy stance and still allow a tap to deep-link, send an opaque one-time notification token that the app resolves to a route after opening, or open the Activity inbox at the newest item.

### [MSG-14] Ship typing indicators — the server half is already built [IDEA]

- **User impact**: DMs feel less alive than users expect, with no "… is typing". The backend, router and realtime event already exist and are authorised and TTL'd, but no client calls or renders them.
- **Evidence**:
  - `server/social-router-messages.ts:80-85` — `social.typing` mutation.
  - `server/social-messages-thread.ts:475-527` — `broadcastTyping` with a 6s TTL and access checks. `server/realtime-bus.ts:17-27` — `typing` event type.
  - `lib/live-chat-realtime-apply.ts:127-150` — typing events are explicitly dropped on the client.
  - `rg "\.typing\b|typing\.use" app components hooks lib` finds no caller. `tests/circle-typing-real-postgres.test.ts` covers the server only.
- **Effort**: M
- **Risk**: LOW. Web only, because native has no SSE stream. Native would need polling or the stream.
- **Confidence**: HIGH
- **Fix sketch**: Throttle `social.typing` from the composer to one call every 3s while text changes. Keep a per-conversation `{userId, expiresAt}` map from realtime events and render "Name is typing…" above the composer, with `accessibilityLiveRegion="polite"`.

### [MSG-15] Turn scheduled streams into something audiences can see [IDEA]

- **User impact**: Scheduling only serves the host. It is a private list with a generic reminder, so viewers can't discover or plan around upcoming streams, and circle members aren't told. The UI can't attach a schedule to a circle, even though the server supports it. A schedule also only auto-links to a stream with the same circle scope, so a scheduled "global" stream that the host starts in a circle stays in "Coming up". The panel also lacks edit/reschedule, Cancel has no confirmation or error feedback, and the time chips are under 44pt.
- **Evidence**:
  - `server/scheduled-streams.ts:18-22, 58-85` — `circleId` is accepted and membership-checked. `components/live/scheduled-streams-panel.tsx:32-33` never sends it.
  - `server/scheduled-streams.ts:199-218` — `markScheduledStreamStarted` matches on an exact circle scope.
  - `server/live-router.ts:174-187` — `upcomingScheduledStreams` is host-only. There is no audience query and no update procedure.
  - `components/live/scheduled-streams-panel.tsx:67-79` — chips use `paddingVertical: 8` with meta text. `:131` — `cancel.mutate` has no confirmation and no `onError`.
- **Effort**: L
- **Risk**: MED. Audience visibility must respect the age-space and circle rules already used by `live.list`.
- **Confidence**: HIGH
- **Fix sketch**: Add a circle picker to the panel and an audience-visible `live.upcoming` (circle members / followers) shown in the lobby and on circle home, with "Remind me". Add reschedule and confirm-cancel. Make the chips 44pt.

---

## Counts by type

- BUG: 3 (MSG-01, MSG-02, MSG-03)
- STATE: 1 (MSG-05)
- FRICTION: 6 (MSG-04, MSG-06, MSG-07, MSG-09, MSG-10, MSG-13)
- A11Y: 1 (MSG-08)
- PERF: 1 (MSG-11)
- I18N: 1 (MSG-12)
- IDEA: 2 (MSG-14, MSG-15)

Total: 15 findings (BUG 3, STATE 1, FRICTION 6, A11Y 1, PERF 1, I18N 1, IDEA 2).

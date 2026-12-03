# Circles: user-facing features and functionality audit

Repo: `mattwms76/Circles`, branch `main` at `9a05fa4` (3 December 2026). Read-only review: no code was changed.

Scope: every user-facing area of the mobile app. That covers sign-up and age gate, onboarding, profiles, Discover, Home feed, posting, comments, stories, circles and moderation, Updates, push, messages and live video. The question for each area was "what would make this better for the people using it?" The review covered bugs users would hit, dead ends, missing basics, accessibility, language support and how fast things feel.

59 findings in total. Each one was traced through the code (screen → hook → API → service) with file and line references. The highest-impact ones were then re-checked independently. Full evidence for every finding is in the four area files alongside this report:

- `findings-onboarding-profile.md` (ONB, 15)
- `findings-feed-posts.md` (FEED, 18)
- `findings-circles-activity.md` (CIR, 14)
- `findings-messaging-live.md` (MSG, 15)

---

## Fix before launch

These either break a core flow, lose people's work, or undercut safety. Most are small.

| #       | What users experience                                                                                                                                                                                                                                                              | Size                   | Evidence                                                                                                                                          |
| ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| MSG-01  | A host's live stream can end on its own after one failed background check of the live list. The room swaps to an error screen, which unmounts the video, and unmounting ends the broadcast for everyone. A stream that drops out of the newest-100 list is torn down the same way. | M                      | `app/live/[id].tsx:136-141, 445-469`, `lib/fnd001-query-display-state.ts` (error beats cached data), `components/live-media-session.ts:1110-1112` |
| MSG-02  | A host's swipe-back, Android back button, tab switch, or even opening Control Center ends the stream with no "End live?" prompt. They are then offered a "Rejoin" that can't work.                                                                                                 | M                      | `app/live/[id].tsx:426`, `components/live-media.native.tsx:322-341`, `components/live-media.web.tsx:161-178`                                      |
| ONB-01  | On iPhone, the compulsory date-of-birth step opens a number pad with no "-" key, but only accepts `YYYY-MM-DD`. New iPhone users can't get past it without pasting.                                                                                                                | S                      | `components/age-gate.tsx:153-174`, `shared/age.ts:96`                                                                                             |
| FEED-01 | Every signed-in member who reaches the end of Home is told their feed is "Example community content" and that "Your own story starts with sign-in".                                                                                                                                | S                      | `app/(tabs)/index.tsx:282-311`, `lib/i18n/catalog/en/feed.ts:31-33, 68`                                                                           |
| MSG-03  | One failed poll (lift, train, weak signal) replaces an open chat or the inbox with "This conversation is unavailable", showing raw text like "Failed to fetch". It flickers back on the next success.                                                                              | S                      | `hooks/chat-screen/use-chat-effects.ts:54`, `components/chat-screen/chat-screen-view.tsx:157-169`, `app/(tabs)/messages.tsx:177-193`              |
| FEED-02 | Reporting a post is one tap, with no reason picker and no confirmation. Every post report reaches moderators as the same fixed text, "Inappropriate or harmful content". Comments, messages, people and live already get the six-reason picker.                                    | S–M                    | `hooks/post-card/use-post-card-actions.ts:121-145`, `components/report-controls.tsx:55-87`                                                        |
| FEED-05 | Stories can't be reported from the viewer, even though the server already accepts story reports.                                                                                                                                                                                   | S–M                    | `server/stories-service.ts:733`, `shared/safety-reasons.ts:14-21`, `components/stories-viewer-playback.tsx:393-397`                               |
| CIR-03  | "Remove member" is a one-tap permanent ban, with no confirmation and no warning that it is a ban.                                                                                                                                                                                  | S                      | `components/circle-screen/circle-manage-members.tsx:186-199`, `server/social-circles-membership.ts:416-429`                                       |
| FEED-03 | "Remove my moment" deletes a post instantly. Comments and stories ask first.                                                                                                                                                                                                       | S                      | `hooks/post-card/use-post-card-actions.ts:160-181`                                                                                                |
| FEED-09 | A composer draft (text, photo or a just-recorded video) is thrown away on close, back gesture or tab switch, with no "Discard?" prompt. The recorded video file is deleted on blur.                                                                                                | S                      | `components/create/create-header.tsx:26-37`, `hooks/create/use-create-focus.ts:85-90`                                                             |
| ONB-03  | Spanish is picked automatically for any Spanish-language phone, but only about 150 of about 1,600 strings are translated. Sign-in, age gate, onboarding, safety and account deletion appear in English.                                                                            | S to gate, L to finish | `lib/i18n/locales.ts:22-25, 48-60`, `lib/i18n/catalog/es/index.ts`                                                                                |
| ONB-02  | The age-gate screens (refused, suspended, pending, required) have no Sign out button. The pending screen never re-checks, so people are stuck until they restart the app.                                                                                                          | S                      | `components/age-gate.tsx:70-127`, `hooks/server/use-age-gate-data.ts:4-7`                                                                         |

---

## Patterns behind many findings

Most findings fall into a handful of recurring patterns. Fixing each pattern once, rather than screen by screen, gives the biggest return.

### 1. Errors hide the real reason

The server returns specific, useful reasons, but the app replaces them with "check your connection" or "try again". People retry forever at something that will never work.

- Banned from a circle, or the last moderator trying to leave → "Check your connection" (CIR-02: `components/circle-card.tsx:126-144`, `hooks/circle-screen/use-circle-membership.ts:108-117`).
- Muted by a live host, or reacting too fast → "We couldn't send your message" (MSG-06: `server/live-handlers-chat.ts:124, 175`, `app/live/[id].tsx:268-302`).
- Unsupported or over-20 MB attachment → only reported at Send, with a generic message (MSG-05: `hooks/chat-screen/use-chat-actions.ts:88-89, 233-235`).
- Circle creation before date of birth is confirmed → "Retry-safe publishing is temporarily unavailable" (FEED-10: `lib/post-publish-error.ts`).
- Message-request daily limit → "We couldn't open a conversation" (MSG-09).
- Account deletion shows raw English server text (ONB-10).

One fix: add a stable reason code to server errors (`banned`, `muted`, `rate_limited`, `dob_required`, `needs_moderator`, `unsupported_media`, and so on), and add a single client helper that maps codes to translated copy. Keep "check your connection" only for genuine network and server failures.

### 2. A failed background refresh wipes out what's on screen

The shared display-state helper lets an error win over data that is already loaded (`lib/fnd001-query-display-state.ts`). Because chats, inbox and live poll every 2–4 seconds, one blip blanks the screen. In live, it ends the stream (MSG-01, MSG-03). The app already models "refetch error with data present" correctly elsewhere (`lib/paged-display.ts:54`, `hooks/circle-screen/use-circle-data.ts:101`).

One fix: show a hard error only when there is no data. When data is present, show a small "Reconnecting…" banner.

### 3. Destructive actions with no confirmation or undo

Deleting a post (FEED-03), removing and banning a member (CIR-03), leaving a private circle (CIR-04), removing a live chat line (MSG-08), cancelling a scheduled stream (MSG-15) and discarding a draft (FEED-09) all happen in one tap. The app already has a `confirmAction` helper used for comments and stories. Use it consistently, and say clearly when something is a ban or needs approval to undo.

### 4. Search fires on every keystroke and blanks the list

Discover runs four searches per keystroke (ONB-08: `hooks/server/use-discover-screen-instance-data.ts:5-19`). Circles search (CIR-07) and inbox search (MSG-11) do the same, and each replaces results with a full spinner. Typing "photography" in Discover sends around 44 requests. One fix: a shared debounced search term (about 250 ms) plus "keep previous results" while loading. Also, people search fails for "@handle", because the `@` isn't stripped from the search term (ONB-07: `server/social-profiles.ts:72-107` vs `:250`).

### 5. One tap reloads everything

- A like, save, share or comment re-downloads every loaded feed page (FEED-07: `lib/source-query-invalidation.ts:53-57`).
- Unblocking someone refetches every cached query in the app (ONB-09: `components/safety-actions.tsx:131-161`, `utils.invalidate()` with no target).
- "Mark read" refetches the whole inbox twice and locks every row (CIR-08: `app/updates/index.tsx:227-243`).
- Opening a circle loads Home twice (CIR-14).

The fix is to update the one changed item in the cache and refresh only the affected list.

### 6. Features already built but never connected

These are cheap wins, because the hard part already exists and is tested.

| What                                                                               | Built                                                                                    | Missing                                                                                                                       |
| ---------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| Circle owner settings: rename, change privacy, transfer ownership, delete (CIR-01) | Server and real-Postgres tests (`server/social-circles-settings.ts:95-234`)              | Any screen. Owners also can't leave (`social-circles-membership.ts:200`), so they are stuck with circles they no longer want. |
| Profile photo (ONB-05)                                                             | Server accepts and checks `avatar` (`server/social-profiles.ts:239-269`)                 | Picker in the edit sheet. Everyone shows initials, and every cover is the same stock mountains photo.                         |
| Story reporting (FEED-05)                                                          | Server path (`server/stories-service.ts:733`)                                            | Report button in the viewer                                                                                                   |
| Typing indicators (MSG-14)                                                         | Mutation, realtime event, 6 s expiry, tests (`server/social-messages-thread.ts:475-527`) | Client call and display. The client deliberately drops the event (`lib/live-chat-realtime-apply.ts:127-150`).                 |
| Offline drafts (FEED-IDEA-1)                                                       | Typed, tested outbox for posts, comments and messages (`lib/offline-draft-outbox.ts`)    | Nothing ever writes to it. It is web-only storage today.                                                                      |
| Scheduled streams for a circle (MSG-15)                                            | Server accepts and checks `circleId` (`server/scheduled-streams.ts:58-85`)               | The schedule panel never sends it, and audiences can't see upcoming streams.                                                  |
| Circle prompt (CIR-12)                                                             | Prompt and response tables                                                               | No Answer button. Any post made in the circle while a prompt is active is silently counted as a response.                     |

### 7. Notifications don't take people anywhere useful

Push wording is generic on purpose ("Open Circles to check for updates") for privacy, and that decision stands. The problems are around it:

- The OS permission prompt appears straight after sign-in with no explanation, and there is no in-app place to see or re-enable push (CIR-10: `lib/push-registration.ts:62-68`, `components/activity-preferences.tsx:236-244`).
- Every tap opens Updates, including taps on message pushes, and Updates doesn't show messages (CIR-10, MSG-13: `lib/push-routing.ts:28-36`).
- There's no way to mute a busy circle chat. Every member gets a push for every message (MSG-13: `server/social-messages-thread.ts:262-287`; there is no mute column on `conversationParticipants`).
- Owners aren't told about join requests or new reports, and requesters aren't told when they're declined (CIR-11: `shared/activity.ts:6-12`).
- Comment pushes carry no post ID, so they can't open the post (FEED-15).

### 8. Language support has gaps beyond Spanish

Even with full catalogues, English words get spliced into translated sentences: "follow"/"unfollow", "member"/"members", raw "public"/"private", "this comment", "12 likes", "View all 1 comments". Some text is fixed when the app loads, so it never changes language. Report reasons, push copy and several server-side strings ("No messages yet", "Direct message", "Circles member") are English-only. These are ONB-04, CIR-09, FEED-13 and MSG-12. The translation layer already supports plurals, so most fixes are copy-only.

---

## Missing basics people expect

These are absent from both the server and the app (checked in both).

- **Edit a post caption or comment** (FEED-04). The only fix for a typo is delete and repost, which loses likes and comments.
- **Invite someone to a circle or share a circle link** (CIR-13). The circle header's "Share" button actually opens the post composer.
- **A link to a single post** (FEED-IDEA-2). With no `/post/[id]` screen, Share sends an internal media path the recipient can't open (FEED-06: `components/post-card/post-card-action-bar.tsx:123-134`). It also counts a share even when the sheet is dismissed.
- **Followers and following lists** (ONB-06). The counts show but can't be tapped, and no API returns the lists.
- **Show or hide password** on any password field (ONB-12). A failed reset also clears both fields.
- **Multi-line messages and Copy text** in chat (MSG-10). Return sends, and the message menu only has Delete or Report. Circle chats show "Seen" as soon as any one member reads a message.
- **Pull-to-refresh** anywhere, and real scroll-to-load on Home (FEED-08). The feed list is inside another scroll view, so it never actually windows. Cards pile up in memory, and people must tap "Show more moments".
- **Alt text for photos, and uncropped portrait photos** (FEED-14). Every image is announced as "Photo shared by X" and cropped to a fixed landscape frame, with no full-screen view.
- **Saved posts in the order you saved them** (FEED-IDEA-3). They're ordered by original post date.

---

## Smaller polish by area

**Profiles and account**

- Deleting an account is impossible for accounts without a stored email. The single masked field asking for "password or email" is confusing (ONB-10).
- On phones, "Download my data" is shared as a giant text message rather than a `.json` file (ONB-11).
- Settings, blocked lists and Delete account sit between the profile header and your posts. A separate Settings screen would be clearer (ONB-13).
- The language button only flips between English and Spanish. A proper picker could include "Use device language" (ONB-15).
- Teens get only a Home banner for the 7-day graduation window. A push reminder is listed as unbuilt in `docs/teen-graduation.md` (ONB-14).

**Feed and posting**

- Feed videos keep playing with sound after scrolling away or switching tabs, and give up after one retry (FEED-12).
- Uploads show a static "Preparing and uploading" message with no progress and no cancel, and the close button is locked (FEED-11).
- Comments open oldest-first, the input is at the very bottom of the list, and your new comment doesn't appear until you page to the end (FEED-15).

**Circles and moderation**

- Leaving a private circle needs no confirmation, and the Leave button is only on the About tab (CIR-04).
- Moderators opening an "author appealed" update see the author's copy with no link to review it. Pending appeals are hidden in the Resolved tab (CIR-05).
- "Food" can be chosen when creating a circle but has no filter chip. The "20 circles" count shows how many are loaded, not how many match (CIR-06).

**Messages and live**

- New messages yank you to the bottom while you're reading history (MSG-04).
- Live hearts are saved as chat lines, which push conversation out and use up the chat limits. Live chat doesn't follow new lines (MSG-07).
- Host Mute and Remove are tiny text links. There's no list of muted viewers, so unmuting can become impossible (MSG-08).
- Message requests show only a name, with no photo, profile link, or block and report options, and senders are never told when they're accepted (MSG-09).

---

## Suggested order

1. **Fix before launch** (table above). About 12 items, mostly small. MSG-01 and MSG-02 need the most care because they touch the live lifecycle.
2. **Patterns 1–3** (error reasons, refresh-without-wiping, confirmations). Each is one shared change that fixes 5–8 findings at once.
3. **Already-built features** (pattern 6): circle owner settings, profile photo, story reports, typing indicators.
4. **Performance patterns 4–5**: debounced search, targeted cache updates, real feed virtualisation with pull-to-refresh.
5. **Missing basics**, starting with post permalinks. That unlocks working Share, comment push deep links and invites.
6. **Notifications**: permission timing, chat mute, routing.
7. **Language**: decide whether Spanish is labelled beta now, then do the copy fixes.

---

## What this review did not cover

- **Real devices and runtime behaviour.** Nothing was run on a phone. The findings come from reading the code. A few depend on device behaviour (FEED-08 virtualisation, FEED-12 video playback, MSG-05 iPhone `.mov` files) and are marked as medium confidence in the area files.
- **Security, database, infrastructure and CI**, which earlier audits covered.
- **Circles Admin** (the separate operator console).
- **Visual design and layout.** A separate design audit exists in `design-audit/`.
- **Deliberate decisions**, which are treated as intended: generic push wording, no end-to-end encryption, sign-in required to see anything, polling as a fallback, and no machine translation.

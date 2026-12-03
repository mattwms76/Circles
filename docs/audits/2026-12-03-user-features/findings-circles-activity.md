# Findings — Circles, circle detail/governance, Activity inbox, push (area CIR)

Reviewer scope: Circles tab & discovery, circle detail/home/members/join-leave/private requests/invites, governance & moderator workspace (bans, appeals), Updates inbox, push & notification preferences. Repo `mattwms76/Circles` @ `9a05fa4`, read-only.

Counts: 14 findings — BUG 2, FRICTION 5, PERF 3, I18N 1, IDEA 3 (one primary tag per finding). State gaps (e.g. prompt error shown as "no prompt", errors masked as connectivity) are folded into CIR-02/CIR-12.

---

### [CIR-01] Give circle owners a settings screen to edit, hand over, or delete their circle [FRICTION]

- **User impact**: Owners can't rename a circle, fix a typo in the description, change the category, or switch between public and private after they create it. They can't hand the circle to someone else or delete it either. The owner also can't leave (server blocks it), so the only way out of a circle they no longer want is to leave it abandoned. The backend for all of this already exists and is tested, but nothing in the app calls it.
- **Evidence**:
  - `server/social-router-circles.ts:45-71`: `updateCircle` ("Owner-only: rename, re-describe, re-categorise or change privacy"), `transferCircle` and `deleteCircle` procedures exist.
  - `server/social-circles-settings.ts:95-135` (update), `:137-188` (transfer, which demotes the old owner to moderator), `:200-234` (delete; ends live streams and cancels schedules). There are real-Postgres tests in `tests/circle-delete-live-real-postgres.test.ts:181`.
  - Searching outside `server/` and `tests/` for `updateCircle|transferCircle|deleteCircle` finds no client caller.
  - `server/social-circles-membership.ts:200-201`: "The circle owner cannot leave their circle". `components/circle-screen/circle-about-tab.tsx:96-100` only shows owners "Appoint moderators in Manage…".
  - `updateCircle` has no `image` field (`social-router-circles.ts:48-55`), so the cover can't be changed even through the API.
- **Effort**: M. Owner-only "Circle settings" section in Manage (edit form, transfer picker over the members list, delete with typed confirmation), plus UI tests. Adding cover editing is M on top.
- **Risk**: MED. Privacy flips and deletion are consequential, so they need confirmation copy. The server already enforces the rules.
- **Confidence**: HIGH
- **Fix sketch**: Add a Settings card to `circle-manage-tab.tsx` for `group.role === "owner"` that calls `social.updateCircle`, then `social.transferCircle` (member picker) and `social.deleteCircle` (destructive confirm), and invalidates the circle directories. Show "Transfer ownership" next to the owner's "can't leave" note in About.

### [CIR-02] Show the real reason when joining or leaving fails, not "check your connection" [BUG]

- **User impact**: A banned person who taps Join gets "Couldn't join X. Check your connection and try again." They retry forever without learning they were removed. A moderator who can't leave because they are the circle's last eligible moderator only sees "We couldn't update your membership." Users who haven't confirmed their date of birth hit the same wall. All of these are deterministic server refusals that look like network faults.
- **Evidence**:
  - `components/circle-card.tsx:126-144`: `onError` ignores the error and always uses `couldntJoinCheckYourConnectionAnd` or `couldntRequestToJoinCheckYour`. Those strings are at `lib/i18n/catalog/en/circle.ts:201-204`.
  - `hooks/circle-screen/use-circle-membership.ts:108-117`: `onError` always sets `t("circle.weCouldntUpdateYourMembership")`.
  - `server/social-circles-membership.ts:185-188`: FORBIDDEN "You were removed from this circle and cannot rejoin".
  - `server/circle-governance.ts:96-100`: FORBIDDEN "This circle needs another eligible moderator in its age space before you can leave."
- **Effort**: S–M. Map the tRPC error code plus a stable reason tag to catalogue strings, and hide the Join button for banned viewers.
- **Risk**: LOW. Copy-only on the client. Add a `reason` field to the server error data rather than showing raw English messages.
- **Confidence**: HIGH
- **Fix sketch**: Add a typed reason (`banned`, `needs_moderator`, `dob_required`) to the `apiError` data. Have both handlers map it to localised copy, and only fall back to "check your connection" for network or 5xx errors. Optionally return `banned: true` on `circleOutput` so the card shows "You can't rejoin this circle" instead of a Join button.

### [CIR-03] Warn moderators that "Remove member" is a permanent ban, and confirm first [FRICTION]

- **User impact**: One tap on "Remove member" deletes the membership and adds a ban, so the person can never rejoin unless someone lifts the ban from the Banned list. The button, success toast ("X was removed from the circle") and absence of a confirmation all suggest a simple, reversible kick. A mis-tap on a long member list silently bans someone. The removed person isn't told either.
- **Evidence**:
  - `components/circle-screen/circle-manage-members.tsx:186-199`: label `circle.removeMember`, with `onPress={() => removeManagedMember(member)}` called directly.
  - `hooks/circle-screen/use-circle-manage.ts:148-167`: no confirmation step. The success message is `wasRemovedFromTheCircle`. The code comment says "removal bans, a decline lets them ask again".
  - `server/social-circles-membership.ts:416-429`: "Removal is a ban", which inserts into `circleBans`.
  - By contrast, the moderator post-removal flow does confirm (`docs/moderator-workspace.md`: "Removing a post requires confirmation").
- **Effort**: S
- **Risk**: LOW
- **Confidence**: HIGH
- **Fix sketch**: Rename the action "Remove and ban" (or offer "Remove" vs "Remove and ban" if a non-ban kick is wanted). Add a confirm dialog that explains the ban and points to Manage → Banned to undo it, and make the success toast mention the ban.

### [CIR-04] Confirm before leaving a circle, and make Leave easier to find [FRICTION]

- **User impact**: "Leave this circle" runs immediately with no confirmation. In a private circle, leaving by mistake means asking to join again and waiting for approval. The button is only in the About tab, so members looking for it in the header or Manage won't find it.
- **Evidence**:
  - `components/circle-screen/circle-about-tab.tsx:87-94`: `onPress={() => updateMembership(false)}`.
  - `hooks/circle-screen/use-circle-membership.ts:74-90`: mutates straight away.
  - `server/social-circles-membership.ts:189-191`: rejoining a private circle recreates a `pending` row.
  - `components/circle-screen/circle-header.tsx:134-151`: the joined header only offers Chat and Share.
- **Effort**: S
- **Risk**: LOW
- **Confidence**: HIGH
- **Fix sketch**: Add a confirm dialog whose copy depends on privacy ("You'll need approval to rejoin"). Consider a "Joined ▾" menu in the header with Leave and Mute updates.

### [CIR-05] Fix the moderator view of "An author appealed a removal" and make pending appeals findable [BUG]

- **User impact**: A moderator gets an Updates row reading "In X. Open the moderation workspace to review." Opening it shows the author-facing card: "Moderation update — Your appeal is with the circle's moderators." There is no button to the workspace. Inside the workspace, a removed case with a pending appeal sits in the Resolved tab with nothing marking it, so moderators have to open resolved cases one by one to find appeals waiting on them.
- **Evidence**:
  - `lib/activity-ui.ts:254-262`: row copy promises the moderation workspace.
  - `server/activity-service.ts:407-441`: `moderation_appeal_received` resolves to the same `{type:"moderation", canAppeal, appealStatus}` target as the author's notice.
  - `app/updates/[id].tsx:94-103`: the only copy is author-perspective (`yourAppealIsWithTheCircles` = "Your appeal is with the circle's moderators.", `lib/i18n/catalog/en/activity.ts:3`). Lines 106-144 add no workspace link.
  - `components/moderation-workspace/moderation-filter-bar.tsx:19`: only `open` and `resolved` filters. `server/moderation-service.ts:224-228`: Resolved = `kept|removed`, with no appeal flag in `mapCase` (`:114-131`).
- **Effort**: M
- **Risk**: LOW
- **Confidence**: HIGH
- **Fix sketch**: Return `perspective: "reviewer"` (or a separate target type) for `moderation_appeal_received` and render "An author appealed. Review in Reports", with a button to `/moderation/{circleId}` that deep-links the case. Add an "Appeals" filter, or a "Pending appeal" badge in the case list, backed by a join on `moderationAppeals.status = 'pending'`.

### [CIR-06] Show every creatable category in discovery, and count results truthfully [FRICTION]

- **User impact**: A creator can pick "Food" when making a circle, but the Circles tab has no Food chip. Food circles only turn up through text search. Onboarding interests (Travel, Books, Gaming, Technology, Art) have no matching discovery filter either. The "N circles" counter shows how many are loaded (20), not how many match, so a busy search reads "20 circles".
- **Evidence**:
  - `app/(tabs)/circles.tsx:199-207`: chips are All, Lifestyle, Outdoors, Design, Photography, Fitness and Music.
  - `components/create/create-circle-settings.tsx:45-53`: creation also offers "Food". `lib/i18n/labels.ts:18` has a `Food` label.
  - `shared/onboarding.ts:44-66`: interests include Food, Travel, Books, Gaming, Technology and Art.
  - `app/(tabs)/circles.tsx:264`: `countLabel(items.length, "circle")`, while `hasNextPage` may be true.
- **Effort**: S
- **Risk**: LOW
- **Confidence**: HIGH
- **Fix sketch**: Drive both lists from one shared `CIRCLE_CATEGORIES` constant (aligned with onboarding interests). Show "20+ circles" when `hasNextPage`, or return a total count from `circlesPage`.

### [CIR-07] Debounce circle search and keep results on screen while typing [PERF]

- **User impact**: Each keystroke in "Find a circle for your thing" starts a new server query, and the list is swapped for a full spinner because each new query key starts with no data. Typing "photography" causes about 11 round-trips and flicker. Each page of 20 circles also costs the server about 60 extra queries, so on slow networks the whole tab feels sluggish.
- **Evidence**:
  - `app/(tabs)/circles.tsx:47,175-178`: `onChangeText={setSearch}` feeds the query directly.
  - `hooks/server/use-circles-screen-data.ts:12-22`: `useInfiniteQuery({search,…})` has no debounce and no `placeholderData: keepPreviousData`.
  - `app/(tabs)/circles.tsx:269-270`: a `loading` state replaces the list with `<Loading />`.
  - `server/social-circles-core.ts:270-272` and `:128-148`: each row calls `circleOutputWithDb`, which re-selects the circle, checks the viewer's space, reads the role and counts members. That is about four queries per row.
- **Effort**: S on the client (debounce of about 250 ms plus keepPreviousData), M to batch role and count queries on the server.
- **Risk**: LOW
- **Confidence**: HIGH
- **Fix sketch**: Debounce `search` before it goes into the query key, and keep the previous page visible with an inline "Searching…" indicator. On the server, fetch member counts and viewer roles for the page's circle IDs in two grouped queries.

### [CIR-08] Make "Mark read" instant instead of re-downloading the inbox twice [PERF]

- **User impact**: Tapping "Mark read" on one update disables every row. It then refetches every loaded inbox page plus the unread count, then invalidates both and refetches them again, before the dot disappears. On a phone with three pages loaded, that's about eight requests for one tap, and the whole list is locked meanwhile. "Mark all read" does the same.
- **Evidence**:
  - `app/updates/index.tsx:227-243`: `markRead.mutateAsync`, then `refreshActivity()` (`list.refetch()` + `unread.refetch()`, `:223-225`), then `utils.activity.list.invalidate` + `unreadCount.invalidate`.
  - `app/updates/index.tsx:294-299`: same pattern for mark-all.
  - `app/updates/index.tsx:435`: `disabled={interactionsDisabled || pendingId !== null}` locks every row.
  - `hooks/server/use-activity-inbox-data.ts:5-22`: `staleTime: 0, refetchOnMount: "always"`.
- **Effort**: S
- **Risk**: LOW. The server mark-read is idempotent.
- **Confidence**: HIGH
- **Fix sketch**: Optimistically set `readAt` in the infinite-query cache and decrement the unread count, then roll back on error. Do a single invalidate, not refetch plus invalidate, and only lock the row being marked.

### [CIR-09] Move the remaining hard-coded English in circle and update screens into the catalogue [I18N]

- **User impact**: Users running the app in another language still see English fragments: "public" or "private" on every circle card, "You're the owner / a moderator" in the circle header, raw role words ("owner", "member") on member badges, "In {circle}" on every comment update, and "unread" read aloud by screen readers. The Circles tab error can also show raw server text.
- **Evidence**:
  - `components/circle-card.tsx:287`: `· {circle.privacy}` (a raw enum).
  - `components/circle-screen/circle-header.tsx:84`: `value: group.role === "owner" ? "the owner" : \`a ${group.role}\``.
  - `components/circle-screen/circle-members-tab.tsx:111`: `{member.role}`.
  - `lib/activity-ui.ts:240`: `` `In ${item.circleName}` `` (other kinds use `t("activity.inOpen…", {circleName})`).
  - `app/updates/index.tsx:57`: `item.readAt ? null : "unread"` inside the accessibility label.
  - `app/(tabs)/circles.tsx:275`: `circles.error?.message ||` shows the server message as body text.
- **Effort**: S
- **Risk**: LOW
- **Confidence**: HIGH
- **Fix sketch**: Add `roleLabel()` and `privacyLabel()` helpers in `lib/i18n/labels.ts` next to `circleCategoryLabel`, add the `activity.inCircle` and `activity.unread` keys, and always show the catalogue error copy on the Circles tab.

### [CIR-10] Explain push before asking for permission, add an in-app push control, and route taps sensibly [FRICTION]

- **User impact**: The OS permission prompt appears the moment a user signs in, with no explanation, so many will tap "Don't allow". After that there is nowhere in the app to see push status or turn it back on. Update preferences only cover inbox categories. Every push (by design) says "Open Circles to check for updates" and carries no data, so tapping a push about a new direct message lands on Updates, which doesn't show messages. The user has to hunt for the message.
- **Evidence**:
  - `hooks/circles-provider/use-circles-live.ts:77-85`: `registerForPushNotifications` runs on first authentication.
  - `lib/push-registration.ts:62-68`: `requestPermissionsAsync()` with no pre-prompt.
  - `server/push-notifications.ts:255-277`: the payload is ignored and replaced with a generic `{title:"Circles", body:"Open Circles to check for updates."}`. This is documented as deliberate in `docs/push-installation-ownership.md:30-38`. `server/social-messages-thread.ts:282` also pushes for messages.
  - `lib/push-routing.ts:28-36`: an empty payload goes to `/updates`. `docs/activity-inbox.md` ("separate from Messages… DM duplication… outside v1").
  - `components/activity-preferences.tsx:236-244`: the only toggles are comments and membership approvals. No push or permission control exists under `app/` or `components/`.
- **Effort**: M
- **Risk**: LOW. Keep the generic wire payload; only client behaviour changes.
- **Confidence**: HIGH (the generic payload is by design; only its routing and permission UX are reported)
- **Fix sketch**: Ask for permission after a meaningful action (first post, comment or join) with an in-app explainer. Add a "Push notifications" row in Update preferences that shows OS status and links to system settings. On a generic push tap, route to Messages when there are unread conversations, or to a combined "what's new" view, instead of always Updates.

### [CIR-11] Tell owners and moderators about new join requests and reports, and tell requesters when they're declined [IDEA]

- **User impact**: Owners of private circles only find out someone asked to join if they happen to open Manage. The tab has no count or badge, and they get no Updates item or push. The same goes for new reports. Moderators are only notified about appeals. People whose request is declined are never told; their button quietly reverts to "Request to join".
- **Evidence**:
  - `shared/activity.ts:6-12`: activity kinds are only `comment_on_your_post`, `membership_approved` and three `moderation_*`. There's no `join_requested`, `report_opened` or `request_declined`.
  - `server/social-circles-membership.ts:189-197`: the pending row is inserted with no activity record. `:478-516`: `declineJoinRequest` writes an audit entry only.
  - `server/activity-events.ts:86-108`: an owner/moderator fan-out pattern already exists for `moderation_appeal_received`, so it can be reused.
  - `components/circle-screen/circle-manage-tab.tsx:92-96`: the "Open reports" button has no count. `docs/moderator-workspace.md`: "does not add … notifications or push" (a v1 scope decision).
- **Effort**: M
- **Risk**: LOW. Add new kinds behind the existing category preferences and per-circle mute.
- **Confidence**: HIGH
- **Fix sketch**: Add `join_request_received` (fan out to owner and moderators, grouped per circle) and `report_case_opened` kinds that reuse `recordModerationAppealReceivedActivity`'s fan-out. Show pending-request and open-report counts on the Manage tab. Optionally add a `join_request_declined` notice for requesters.

### [CIR-12] Finish the circle prompt: an Answer button, real responses, and an honest error state [IDEA]

- **User impact**: "This week's prompt" looks like a call to respond, but members have no "Answer" button. Instead, any post made in the circle while a prompt is active is silently counted as a response, even if it has nothing to do with the prompt. Responses appear as plain, untappable text with no author. If loading the prompt fails, members see "No prompt is active right now" instead of an error. Prompts never expire despite the "this week" label.
- **Evidence**:
  - `server/social-posts.ts:521-525`: every circle post calls `attachCirclePromptResponse`.
  - `server/circle-prompt.ts:83-99`: attaches whenever a prompt exists. `:33-51`: responses are `{id,text,createdAt}` only, with no author.
  - `components/circle-home-panel.tsx:690-700`: responses are rendered as `<T>` without a press handler. `:659`: when `prompt.isError`, the code falls through to the "no prompt" copy (`:683-689`). There's no answer CTA for non-managers.
  - `docs/database-parity-20261111.md:62`: lists `circlePrompts` and `promptPosts` among "unwired… half-built scaffolding".
- **Effort**: M
- **Risk**: LOW
- **Confidence**: HIGH
- **Fix sketch**: Add an "Answer" button that opens `/create?circleId=…&promptResponse=1`, and only attach posts created through it. Return author profiles and make responses open the post. Show an error-and-retry state on `isError`. Store `startsAt`/`endsAt`, or rename the label to "Circle prompt".

### [CIR-13] Let members invite people to a circle, and rename the header "Share" button [IDEA]

- **User impact**: There is no way to invite a friend to a circle or share a link to it. The only "Share" button on a circle opens the post composer, so users who tap it expecting to share the circle end up writing a post. There are no invitation pages, although deep linking to `/circle/[id]` is already set up.
- **Evidence**:
  - `components/circle-screen/circle-header.tsx:144-150`: `title={t("circle.share")}` ("Share", `lib/i18n/catalog/en/circle.ts:128`) with `router.push(\`/create?circleId=${circleId}\`)`.
  - Under `app/`, `components/`, `server/` and `hooks/` there are no "invite"/"invitation" routes, components or procedures. `Share.share` is only used for posts (`components/post-card/post-card-action-bar.tsx:126`) and data export.
  - `app.config.ts:116-130`: custom-scheme and https app links are configured. `components/circle-screen/circle-screen-view.tsx:121-127` already handles invalid circle links.
- **Effort**: S for the rename and a "Share circle" link via `Share.share`. L for private-circle invite tokens that skip approval.
- **Risk**: LOW for the link share. MED for invite tokens (they bypass approval, and age-space rules must hold).
- **Confidence**: HIGH
- **Fix sketch**: Rename the composer button "Post" or "Share a moment". Add "Invite" in the header to share `https://<app-link-host>/circle/{id}`. Later, add owner-issued invite tokens for private circles that create an approved membership after the age-space check.

### [CIR-14] Stop the circle screen double-fetching Home and refetching everything after each membership change [PERF]

- **User impact**: Opening a circle loads Home twice: once from `refetchOnMount: "always"` and again from an effect that calls `refetch()` on mount. After any join or leave, the screen refetches the circle, members, bans, feed, Home and every circle directory. That causes visible re-spinners on slow networks right after the user's own action.
- **Evidence**:
  - `hooks/circle-screen/use-circle-data.ts:32-40`: `refetchOnMount: "always", staleTime: 0`. `:51-53`: `useEffect(() => { if (homeQueryEnabled) void refetchHome(); }, …)`.
  - `hooks/circle-screen/use-circle-membership.ts:61-69,98`: `refresh()` fires six refetches and invalidations after each membership change.
- **Effort**: S
- **Risk**: LOW. The scope-fencing intent (fresh read per viewer) is kept by the query key.
- **Confidence**: MED (the double request depends on React Query's dedupe timing, but both triggers are present)
- **Fix sketch**: Drop the mount effect and rely on the scoped query key plus `refetchOnMount`. After a membership change, update the `social.circle` cache from the mutation result and invalidate only directories and Home. The members and feed lists can refetch lazily when their tab is shown.

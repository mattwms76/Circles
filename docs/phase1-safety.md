# Phase 1 safety changes (14 Nov 2026)

Operator notes for the Phase 1 safety branch. Nothing here has been applied to any database.

## 1. Teen Space / Adult Space age model

- Product rule: Teen Space (16–17) and Adult Space (18+) never mix. Under-16s cannot use Circles.
- `circles_app."userAgeRecords"` holds one server-side age record per user: private date of birth,
  verification method and status. The band is **derived from the date of birth on every read**
  (`server/age-space.ts` `ageBandSql`, mirrored by `shared/age.ts`), so a teen moves to Adult Space
  on their 18th birthday automatically. No job is needed.
- The band changes at **midnight UTC** on the birthday, not local midnight. `ageBandSql` compares
  against PostgreSQL `current_date` in the database session time zone (UTC), and `shared/age.ts`
  computes "today" in UTC too. So someone in, say, Sydney moves up during their birthday morning,
  and someone in Los Angeles moves up on the evening before. The same applies to the 16 minimum.
- The runtime role has SELECT and INSERT only on age records. A date of birth can be set once and
  never edited through the app. To correct a genuine mistake an operator must, as `postgres`,
  delete the row so the person repeats the age step (log who asked and why).
- Under-16 declarations are refused and remembered (`status = 'refused_under_minimum'`, no date of
  birth kept). Re-trying with a different date does not work. The refusal also follows the sign-in
  email (`userAgeRecords.emailHash`, a SHA-256 of the lowercased address, never the address), so a new
  account created through another sign-in method with the same email starts refused, and the age
  step refuses any account sharing a refused email. Clearing a refusal is an operator action, as
  above.
- Verification is pluggable (`server/age-verification.ts`). The default is self-declared. A provider
  can return `pending`, which stores the record but grants no social access until it is
  `verified`.
- `spaceProcedure` (`server/age-gate.ts`) wraps every social, live, activity, moderation and
  circle-home procedure. Existing accounts without a date of birth get `PRECONDITION_FAILED` until
  they finish the age step. The app shows a blocking age screen (`components/age-gate.tsx`).
- Circles carry a fixed `space`. Circles created before this change have no space and are hidden
  from everyone until their owner completes the age step, which files the owner's circles in the
  owner's space.
- When a teen turns 18 they leave Teen Space completely: their teen circles, DMs and followers
  stop being visible to them and they stop being visible to teens. Posts, stories and media keep
  the space they were created in (`drizzle/0005_content_space.sql`). Adult Space does not show
  anything created before the author's 18th birthday, including downloads. A teen circle whose
  owner has aged out is handed to the longest-standing eligible member, or new posts, chat and
  live in that circle stop until one joins. The last eligible member cannot leave.
- Migration: `operations/migrations/0037_circles_age_spaces.sql` (after 0036).

## 2. Direct-message safety: blocking and message requests

- **Blocking** (`social.block` / `social.unblock` / `social.blockedUsers`): once either person
  blocks, both disappear from each other everywhere the age-space rule applies (people directory,
  profiles, feed, comments, circle members, DMs and circle chat authors, activity, live). Follows
  are removed in both directions and pending and accepted message requests in both directions
  become declined. After an unblock, a legacy thread's "they already replied" consent only counts
  messages written since the block, so the two need mutual follows or a new request to talk again. Blocking is idempotent.
  Someone who has been blocked can still block back. Blocking only works inside your own space, so
  it cannot be used to discover accounts in the other space. Unblocking restores visibility but not
  the old follows.
- **Message requests** (`social.messageRequests` / `social.respondMessageRequest`): two people may
  DM straight away only if they follow each other, if either has accepted a request from the
  other, or (for older threads) if the other person has already written in their shared thread.
  Otherwise opening a DM records a request and returns `FORBIDDEN` with "Message request sent. You
  can chat once they accept." A request carries no text, so nothing reaches the recipient before
  they consent. A declined request stays closed and the sender is not told. Each sender can make
  at most 20 new requests in 24 hours.
- Sending in a direct thread checks the same consent rule, so one-sided older threads cannot be
  used to keep messaging someone who never replied. The recipient can always reply.
- Age-band separation applies first: requests are never created across spaces (`NOT_FOUND`).
- Migration: `operations/migrations/0038_circles_dm_safety.sql` (after 0037).
- Not done here: app screens for block / unblock / message requests. The server procedures are
  ready; until the UI ships, a refused DM shows the server message.

## 3. Platform reporting, takedowns and suspensions

- **Reporting** (`safety.report`): any member can report a global post, a comment, a direct or
  circle-chat message, a person, or a live stream. The existing post report button
  (`social.report`) now files global posts here too; circle posts still go to that circle's
  moderators as before. Reporters must be able to see what they report (`NOT_FOUND` otherwise),
  but blocking never stops reporting: you can report someone you blocked, and a DM in your own
  thread. Re-reporting the same thing updates the reason. At most 30 new reports per person per
  24 hours.
- **Admin queue** (`safety.adminQueue`, `adminResolve`, `adminTakedown`, `adminRestore`,
  `adminSuspend`, `adminUnsuspend`): platform admins only (`users.role = 'admin'`), checked on
  the server by `adminProcedure`. Resolving a report closes every open report on the same target.
  Every action is written to `safetyAdminActions`, which the app can only append to.
- **Takedown** keeps the row as evidence but filters it out of every read for everyone, the
  author included: feed and post pages, comments and comment counts, messages and inbox
  previews, live list and every live stream call. Taking down a live stream ends it at once.
  `adminRestore` reverses a takedown (a stream stays ended).
- **Suspension** is enforced in `spaceProcedure`, so a suspended account gets `FORBIDDEN` on every
  social call, and sees an "Account suspended" screen. Suspended people are also hidden from
  everyone through the shared visibility rule, and their live streams are ended. Admins cannot
  suspend themselves or another admin (an operator must demote first).
- Also fixed while here: live chat and inbox previews now hide blocked/suspended authors.
- Product decisions: no admin web screen yet (the procedures are ready for one); reported people
  are not told who reported them; there is no automatic action on report counts.
- Promoting an admin is an operator action: `update circles_app.users set role = 'admin' where id = …`.
- The admin-only `safety` router is deliberately left out of `scripts/recover-api.mjs`
  `SOURCE_ROUTERS`, because recovery probes run as an ordinary user.
- Migration: `operations/migrations/0039_circles_platform_safety.sql` (after 0038).

## Reporting and removal (outcome 3)

- Report buttons: posts (circle and global), comments, direct and circle-chat messages, people (profile and chat header) and live streams. One reason list (`shared/safety-reasons.ts`), one server path (`safety.report` / `social.report`) into the platform safety queue. Reporters are anonymous to the reported person and cannot report what they cannot see.
- Authors delete their own comments (`social.deleteComment`) and messages (`social.deleteMessage`). Circle owners/moderators can remove comments and circle-chat messages in their circle.
- Every removal is a soft delete: a `contentTakedowns` row hides the item everywhere (author included) while the content row, media and report stay as evidence. Reasons: `author_deleted`, `moderator_removed`, `circle_moderation`, or an admin takedown. An overturned circle-moderation appeal removes only the `circle_moderation` row, so it restores the post without undoing an admin takedown.
- Admins act through `safety.admin*` (admin role only), every action is written to the append-only `safetyAdminActions` log.

### Removed content: 90-day hold, then deletion (migration 0060)

- **Rule**: removed content is held for 90 days (`REMOVED_CONTENT_HOLD_DAYS`, `shared/removed-content-hold.ts`) and is hidden from everyone while held. This covers feed posts (video, photo, text) and stories, whatever removed them: an admin takedown, a circle moderator, a moderator, or the author (`author_deleted`).
- **Data**: `contentTakedowns."purgeAfter"` = removal time + 90 days (the column default; the server also sets it explicitly), and `"purgedAt"` is set when the content is permanently deleted. Content is *held* while `"purgedAt" IS NULL`. When an admin takes over a circle removal, the first removal's clock is kept.
- **Appeals** (circle moderation cases) are accepted only while the post is held and before `"purgeAfter"` (`moderation.submitAppeal` refuses with CONFLICT; the Updates screen hides the Appeal button and says "Held until {date}. You can appeal until then."). Moderators see how many days of hold are left on a removed case.
- **Restore** (admin `adminRestore`, or an overturned appeal) brings the content back exactly as before while it is held. It is refused once `"purgedAt"` is set: the content is gone. Author deletions are still never restored.
- **Deletion**: the daily `removedContentPurge` maintenance job (`server/removed-content-purge.ts`) deletes each due post in its own transaction. Due means held, `now() >= "purgeAfter"`, and no `moderationAppeals` row with status `pending` on its case; a pending appeal keeps the post held until it is decided (upheld: deleted on the next run; overturned: restored). It deletes the post row (reactions, bookmarks, comments, shares, poster link cascade), queues the post's media and video poster in `mediaDeletionJobs` (reason `moderation_removed`, only when nothing else uses them), sets `"purgedAt"` on the takedown and on its comments' takedowns, and writes a `purge` row to `safetyAdminActions` with no admin (the system). It runs at most `CIRCLES_REMOVED_CONTENT_PURGE_BATCH` (default 100) posts per run; `CIRCLES_REMOVED_CONTENT_PURGE_INTERVAL_SECONDS` (default 86400) sets the interval, and the first run is 10 minutes after start.
- **Stories** are deleted by the database's `circles_stories.purge_expired_stories()` (the runtime role has no DELETE on stories). 0060 replaces it so a taken-down story is kept until its `"purgeAfter"`, then deleted with the same tombstone and audit row.
- **What survives**: `moderationCases` (its `"postId"` becomes null; `"sourcePostId"` keeps the id), `moderationActions`, `moderationAppeals`, `safetyReports`, `safetyAdminActions`, and the takedown row as a tombstone. Takedowns of comments, messages and live streams get a `"purgeAfter"` too but are not deleted by this job.
- **Before 0060 is applied** the code probes for the column and behaves as before: no window, no purge.
- Known limit: an author can still hard-delete their own *post* immediately when it has no open case or report (existing behaviour); with one open it is held like any removal. Reports already filed stay in the queue.

## No anonymous reads (outcome 4)

- Signed-in, age-checked, not-suspended accounts only (`spaceProcedure`): global feed, circle list and detail, public circle members, profiles and profile search, comments, live list, Circle Home, story rail/status. Teen profiles are therefore never visible to logged-out visitors, and the Teen/Adult filters keep them from adults.
- Media (`/api/media/*`, which serves avatars, covers, post, story and live media): nothing is served without a session. Anyone other than the uploader must also pass the same-space / no-block / not-suspended rule, and taken-down posts, messages and streams stop authorizing their media.
- Still public, on purpose (no personal data): `auth.me` (returns null when signed out, needed to start sign-in), `auth.logout`, `platform.status` (maintenance flag), `system.health`, and the plain HTTP `/api/health`, `/api/ready` and OAuth/email sign-in endpoints. A test fails if any other public procedure appears.
- Signed-out visitors see a sign-in screen; only `/oauth/*` and `/account/*` (email confirm/reset links) work signed out.

## Account deletion and data export (outcome 5)

- **Download my data** (`account.exportData`): one JSON file with the person's account, profile, date of birth, posts, comments, messages they sent, conversations, follows, blocks, mutes, saves, likes, memberships, circles they own, message requests, upload list, stories, notification preferences and reports they filed. Not included: other people's content, reports about them and admin notes, push tokens, session secrets, the media files themselves. Limited to 3 per hour per person. Large sections continue with `{ section, afterId }` pages, which have their own larger hourly allowance; a section request without `afterId` is refused, so it cannot be used as a cheap full re-export.
- **Delete my account** (`account.delete`, requires the word `DELETE`): in one transaction it hands every circle they own to the longest-standing moderator (else member) so `circles.ownerId ON DELETE RESTRICT` can never block it. A successor must have an accepted age record whose current band matches the circle's space, must not be suspended and must not be in a block with the departing owner; a circle with no such member is deleted, reassigns circle-prompt authorship, queues every stored upload, avatar and cover for physical deletion (`mediaDeletionJobs`, reason `account_deleted`), ends sessions, then deletes the user row. PostgreSQL cascades the rest (profile, posts, comments, messages, follows, blocks, mutes, saves, likes, memberships, stories, notifications, push tokens, sign-in links, age record).
- Both are `protectedProcedure`, not `spaceProcedure`, so someone who has not finished the age step, or was refused as under 16, can still export and erase. The buttons are on your own profile and on the age screens.
- **Safety holds**: an account that is suspended, or has an open safety report against it, cannot be deleted yet (it would destroy evidence); the person is told to contact support. They can still download their data.
- **Evidence kept**: a report someone filed survives their deletion with `reporterId` set to null (migration 0040). Reviewed reports about a deleted person also stay, with `subjectUserId` set to null (migration 0039).
- **Under-16s**: a declared under-16 is scrubbed but the bare user row and refusal stay, so signing up again with the same sign-in cannot enter a different birth date. The scrub walks every table in the export registry (`server/account-data-registry.ts` `shellScrubPlan`) and does what the user-row cascade would have done to each person column, then checks nothing is left. Stories, story views and publish receipts are erased by the owner function `circles_app.erase_refused_account_rows` (0040), which only works for a refused account.
- **Story purge**: `circles_stories.purge_expired_stories()` deletes stories (and views) 7 days after they expire and queues their media; scheduled daily through pg_cron when installed. Until now expired stories were only hidden. Since 0060 a taken-down story is kept until its 90-day hold ends.
- Migration: `operations/migrations/0040_circles_account_deletion.sql` (after 0039; also needs 0033 and 0034).
- Not covered: backups taken before a deletion keep that data until they age out; the media drain only deletes files once the operator deletion capability is configured (server/storage.ts).

## Applying the Phase 1 migrations

Generated, **not applied**. In order, as the `postgres` owner, each in its own session after `SET circles.dbpolicy_approval = 'DBPOLICY_OWNER_APPROVED_V1';`:
`0037_circles_age_spaces.sql`, `0038_circles_dm_safety.sql`, `0039_circles_platform_safety.sql`, `0040_circles_account_deletion.sql`. Take a backup first. Deploy the server code only after all four are applied (the code needs the tables). After applying, make at least one account `role='admin'` for the safety queue and, if you want a different story retention than 7 days, edit the schedule in 0040 before running it.

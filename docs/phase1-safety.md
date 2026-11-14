# Phase 1 safety changes (14 Nov 2026)

Operator notes for the Phase 1 safety branch. Nothing here has been applied to any database.

## 1. Teen Space / Adult Space age model

- Product rule: Teen Space (16–17) and Adult Space (18+) never mix. Under-16s cannot use Circles.
- `circles_app."userAgeRecords"` holds one server-side age record per user: private date of birth,
  verification method and status. The band is **derived from the date of birth on every read**
  (`server/age-space.ts` `ageBandSql`, mirrored by `shared/age.ts`), so a teen moves to Adult Space
  on their 18th birthday automatically. No job is needed.
- The runtime role has SELECT and INSERT only on age records. A date of birth can be set once and
  never edited through the app. To correct a genuine mistake an operator must, as `postgres`,
  delete the row so the person repeats the age step (log who asked and why).
- Under-16 declarations are refused and remembered (`status = 'refused_under_minimum'`, no date of
  birth kept). Re-trying with a different date does not work. Clearing a refusal is an operator
  action, as above.
- Verification is pluggable (`server/age-verification.ts`). The default is self-declared. A provider
  can return `pending`, which stores the record but grants no social access until it is
  `verified`.
- `spaceProcedure` (`server/age-gate.ts`) wraps every social, live, activity, moderation and
  circle-home procedure. Existing accounts without a date of birth get `PRECONDITION_FAILED` until
  they finish the age step. The app shows a blocking age screen (`components/age-gate.tsx`).
- Circles carry a fixed `space`. Circles created before this change have no space and are hidden
  from everyone until their owner completes the age step, which files the owner's circles in the
  owner's space.
- When a teen turns 18 they leave Teen Space completely: their teen circles, DMs, followers and
  older posts stop being visible to them and they stop being visible to teens. A teen circle they
  own is left without an owner who can see it; an admin needs to transfer ownership (follow-up).
- Migration: `operations/migrations/0037_circles_age_spaces.sql` (after 0036).

## 2. Direct-message safety: blocking and message requests

- **Blocking** (`social.block` / `social.unblock` / `social.blockedUsers`): once either person
  blocks, both disappear from each other everywhere the age-space rule applies (people directory,
  profiles, feed, comments, circle members, DMs and circle chat authors, activity, live). Follows
  are removed in both directions and pending message requests are closed. Blocking is idempotent.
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

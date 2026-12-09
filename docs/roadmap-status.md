# Roadmap status: what is built, and what still needs the owner

This records the Phase 0-7 roadmap work on branch `cursor/phased-roadmap-4d47`. It separates what the
code now does from what cannot be completed from a development machine. Nothing in the second list
has been done, and none of it should be reported as done.

## Built in code (verified by type-check, zero-warning lint and the full unit/render suite)

- Launch blockers and wiring from Phases 1-3 (see the branch history).
- Phase 4: typing indicators, profile photo and cover, offline message outbox, circle prompt answers,
  circle scheduled streams, follower/following lists, circle invite and post, post caption editing,
  chat that follows the newest line, multiline composer, video pause in the background, message
  request avatars, iOS export file share, live chat that follows the newest line.
- Comment editing (author only, refused while the comment is reported) and removing a follower from your own followers list.
- Phase 5: per-kind push routing, per-person circle chat mute, and the remaining hard-coded English in
  onboarding, circle, feed, report, chat-inbox and age-gate screens moved into the catalogue.

## Applied live (7–8 Dec 2026, with owner approval)

- `0060` removed-content 90-day hold, `0065` membership request activity and `0066` per-person chat
  mute, then `0067` (deny policy on the new mutes table). Checked afterwards in the live catalog:
  columns, constraints, the story purge function, row security, the runtime policy and grants are present.
- `0068`–`0072` (alts, replies/reactions, events, comment client ids, product fields) applied earlier
  on 7–8 Dec 2026.
- `0073`–`0077` applied on 8 Dec 2026: message-request activity kinds, invite tokens, member TOTP,
  preferred locale, and post extra media. Live catalog confirmed tables/column/constraints and FORCE RLS.
- `0061` to `0063` in the operations/migrations folder are not for this database’s approved-products
  cohort naming collision; the live cohort used separately named Supabase migrations.

## Not done, and why

- **Dark mode (DS-06, DS-09, DS-10, DS-26, DS-32).** The owner withdrew dark mode on 12 Nov 2026
  ("change the colour scheme back to the original", see `TODO.md`). It must not be re-applied unless the
  owner asks.
- **Large-text and header-reflow outcomes (D28-xxx, I-05/06/07).** The source-level work is recorded in
  `TODO.md`; the renderer and device outcome stays open until checked on real iOS and Android devices.
- **Server-side translation of pushes and errors.** There is no stored locale per member, so the server
  cannot choose a language. It needs a locale column (a migration) and an owner decision.
- **Spanish completion.** Roughly 150 of 1,600 strings are translated; the rest need a human translator.
- **Done since:** image descriptions (alt text, table `postMediaAlts`, migration `0068`, applied live on
  7 Dec 2026; editable from Edit post), message "Copy text" (`expo-clipboard`), comment editing,
  removing a follower, and a search box for a circle's moments.
- **Smaller items left undone:** upload progress (FEED-11),
  "Seen by N" group receipts (MSG-10c), live
  reactions kept apart from chat rows (MSG-07), accepting a notification to reach a request sender
  (MSG-09), Android file share for data export, and queueing posts or comments
  offline.

## Phase 0 and Phase 7: owner, device and infrastructure work

None of this can be done from a development machine.

- Billing, secret rotation, and the TOTP / `circles_admin` setup.
- The age-verification provider.
- Physical iOS and Android camera, microphone and two-party live tests (`docs/device-test-plan.md`).
- A live media transport (LiveKit or a TURN relay) and `CIRCLES_LIVE_RELEASE_ACCEPTED`; the coturn setup
  was deferred by the owner.
- Multi-instance OAuth state, and shipping the OAuth cleanup fix to every running API.
- Signed store builds and submission (`docs/release-readiness.md`).
- Encrypted media and key continuity, backup observation, and the Circles-Admin parity and integration
  journeys.
- Remaining dependency advisories, and real email delivery.

## Feature ideas not started

Older roadmap note: several of these are now built on `cursor/phased-feature-completion-4d47`,
with migrations `0073`–`0077` applied live on 8 Dec 2026 (message-request activity kinds, invite
tokens, member TOTP, preferred locale, post extra media). Remaining open items are still the
owner/device/infrastructure gates in Phase 0 and Phase 7 above.

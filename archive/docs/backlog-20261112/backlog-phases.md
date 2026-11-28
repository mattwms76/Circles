# Circles — older backlog in phases

These are the 68 unchecked `TODO.md` items from the 22–29 October sessions, reviewed against the current source (PR #7, `390ac0f`) and the live database snapshots from 11 Nov. Each item was reviewed separately. Phases are ordered by what can happen first. "TODO line" is the line number in `TODO.md` on the `the previous platform/design-fixes-2026-11-11` branch.

## Overview

| Phase | Items | Who | Count |
| --- | --- | --- | ---: |
| Phase 1 — Close out finished items | B20, B21, B23, B26, B28, B31, B32, B34, B39, B40, B42, B44, B58, B59, B62, B63, B65, B66, B67, B68 | Me (task-list update) | 20 |
| Phase 2 — Code work I can do in the sandbox | B14, B25, B61 | Me | 3 |
| Phase 3 — Secure the exposed credentials | B06, B07 | You | 2 |
| Phase 4 — Database decisions and activation | B29, B37, B33, B30, B35, B13, B36, B38, B41 | You decide; I prepare, rehearse and apply after approval | 9 |
| Phase 5 — Infrastructure and providers | B08, B02, B15, B60, B18, B24 | You provision; I configure and verify | 6 |
| Phase 6 — Backups and recovery | B12, B64, B11 | You (backup repo access); I can rehearse in isolation | 3 |
| Phase 7 — Physical device verification | B01, B04, B05, B09, B19, B22, B27, B43, B16, B17, B45, B46, B47, B48, B49, B50, B51, B52, B53, B54, B55, B56, B57 | You, with devices (I can prepare a single test script) | 23 |
| Phase 8 — Release | B10, B03 | You (signing and store accounts); I can run the builds | 2 |
| **Total** | | | **68** |

## Phase 1 — Close out finished items

These are already achieved, or no longer apply. Tick them off in `TODO.md`; no work needed. **Who:** Me (task-list update).

| ID | TODO line | Item | Status | Priority | What's left / why it can close |
| --- | ---: | --- | --- | --- | --- |
| B20 | 301 | Install private email identity map | Done | None | Email identity mapping is installed and locked down live; its CI drills pass. |
| B21 | 329 | Validate/save 31 design repairs | Done | None | The 31 October design fixes passed CI in October and are saved. |
| B23 | 358 | Preserve parity regressions and CI | Done | None | Parity regression tests are in source; CI and container checks pass on the current commit. |
| B26 | 387 | Integrate/review security fixes | Done | None | Security fixes were integrated and reviewed; current CI passes. |
| B28 | 413 | Recover stale Metro directory/details | Superseded | None | Superseded: Preview was rebuilt on 11 Nov and all 22 pages render with no errors. |
| B31 | 419 | Trusted-server authorization hardening | Done | None | Server authorization hardening is in source; its PostgreSQL 17 drill passes. |
| B32 | 432 | Bounded OAuth/session-retention tooling | Done | None | Bounded clean-up tooling is in source and tested. Turning it on live is tracked in B37. |
| B34 | 434 | Verify/save database remediation | Done | None | Database remediation was reviewed, saved and passes CI. |
| B39 | 446 | Save activation evidence and CI | Done | None | Activation evidence is saved and CI passes. Activation itself is tracked in Phase 4. |
| B40 | 456 | Reconcile schema histories and CI | Done | None | Schema reconciliation is merged, both histories are kept, and CI passes. |
| B42 | 464 | Recover managed Git/checkpoint | Done | None | Managed Git was recovered with both source histories preserved. |
| B44 | 485 | Validate/save 13 D28 repairs | Done | None | The 13 D28 design repairs are saved and pass CI. |
| B58 | 505 | Validate/save conditional D28 source | Done | None | D28 repairs are validated and saved. Their device checks are tracked in Phase 7. |
| B59 | 514 | People ranking and Preview recovery | Done | None | People ranking and the Preview supervisor are validated; CI passes. |
| B62 | 541 | Approved multi-policy health variants | Done | None | The live health check already accepts the approved policy set; its drill passes. |
| B63 | 553 | Integrated audit and contract checks | Done | None | Integrated audit checks are complete; CI passes. |
| B65 | 562 | Restore database/People readiness | Done | None | Database readiness and People reads work (verified 11 Nov). |
| B66 | 579 | Synchronize histories to main | Done | None | The October source sync is merged into main. |
| B67 | 580 | Confirm combined-source hosted CI | Done | None | CI passes on the combined source. |
| B68 | 588 | Verify saved CI portability fixes | Done | None | The CI portability fixes are on main; CI passes. |

## Phase 2 — Code work I can do in the sandbox

Real code work with no owner or device dependency. **Who:** Me.

| ID | TODO line | Item | Status | Priority | What's left / why it can close |
| --- | ---: | --- | --- | --- | --- |
| B14 | 146 | Resolve dependency advisories safely | Partly done | High | Four groups of security warnings remain in indirect dependencies; find compatible updates. |
| B25 | 379 | Advisories and unsupported packages | Partly done | High | Same warnings as B14, plus the outdated Drizzle loader and ESLint 9 chain. Do together with B14. |
| B61 | 535 | Safe orphan-upload lifecycle | Partly done | Medium | Make a repeated upload discard succeed, and add a real expiry path for abandoned uploads. |

## Phase 3 — Secure the exposed credentials

Do this first among the owner tasks: it protects everything else. **Who:** You.

| ID | TODO line | Item | Status | Priority | What's left / why it can close |
| --- | ---: | --- | --- | --- | --- |
| B06 | 112 | Recovery-key custody and PAT revocation | Needs owner/device | High | Keep the backup recovery key off GitHub, and revoke the exposed GitHub token. |
| B07 | 113 | Coordinated database-password rotation | Needs owner/device | High | Rotate the database password, then update every app and backup that uses it, including Preview. |

## Phase 4 — Database decisions and activation

The SQL is prepared and tested; each item needs your decision or Supabase access before anything is applied live. **Who:** You decide; I prepare, rehearse and apply after approval.

| ID | TODO line | Item | Status | Priority | What's left / why it can close |
| --- | ---: | --- | --- | --- | --- |
| B29 | 417 | Legacy public-table privacy | Needs owner/device | High | Approve read rules for the legacy public.circles, profiles and follows tables, then apply them. |
| B37 | 444 | Privacy/retention/history approvals | Needs owner/device | High | Approve the legacy privacy rules, session retention periods and live-history rules together. |
| B33 | 433 | Pin and live-history relationships | Needs owner/device | Medium | Decide delete and retention rules for seven live-stream relationships. |
| B30 | 418 | Dedicated app database login | Needs owner/device | High | Give the app its own database login and switch the connection over. |
| B35 | 442 | Separate app/admin/backup logins | Needs owner/device | High | The activation side of B30's login cutover; do them together. |
| B13 | 142 | Routine restrictions and API exposure | Needs owner/device | Medium | Share the Supabase Data API exposure settings; keep revoking execute rights on new private routines. |
| B36 | 443 | Gateway and future-function defaults | Needs owner/device | High | Same provider review as B13, plus a decision on default permissions for future functions. |
| B38 | 445 | Observe scheduled database health | Needs owner/device | Medium | Get one real scheduled health-run result after the 11 Nov changes. |
| B41 | 457 | Residual schema compatibility proof | Needs owner/device | Medium | Confirm that one index (review_handoffs assignee) exists live. |

## Phase 5 — Infrastructure and providers

Services the app needs that don't exist yet. **Who:** You provision; I configure and verify.

| ID | TODO line | Item | Status | Priority | What's left / why it can close |
| --- | ---: | --- | --- | --- | --- |
| B08 | 115 | Deploy deferred coturn relay | Needs owner/device | Medium | Install a coturn relay on a public host with TLS, then test relayed live calls. |
| B02 | 18 | Relay, scalable live and shared OAuth | Needs owner/device | High | Same relay as B08, plus streaming for large broadcasts and a multi-server sign-in check. |
| B15 | 148 | Feed/composer fixes and upload cleanup | Needs owner/device | Medium | Choose a storage provider capability for deleting abandoned uploaded files. |
| B60 | 515 | Always-on hosting and recovery | Needs owner/device | Medium | An always-on host and process supervisor for the API, outside this sandbox. |
| B18 | 264 | Live app/admin interoperability | Needs owner/device | Medium | Approve the admin panel deployment and feature opt-in, then prove admin changes reach the app. |
| B24 | 359 | App/admin deployment and native parity | Needs owner/device | Medium | Same admin and app check as B18, using real accounts on devices. |

## Phase 6 — Backups and recovery

Prove the backups work, not just that they're set up. **Who:** You (backup repo access); I can rehearse in isolation.

| ID | TODO line | Item | Status | Priority | What's left / why it can close |
| --- | ---: | --- | --- | --- | --- |
| B12 | 120 | Scheduled backups and real expiry deletion | Needs owner/device | Medium | Confirm scheduled backups run; watch the first real deletion of an old backup, due after 22 Nov 2026. |
| B64 | 558 | Backup/device/provider rollout gates | Needs owner/device | Medium | Confirm backups include the media upload ledger and restore cleanly in isolation. |
| B11 | 119 | Encrypted media/key recovery rehearsal | Needs owner/device | High | Back up encrypted media and keys, and rehearse recovery away from production. |

## Phase 7 — Physical device verification

Everything here is implemented and passes automated checks, but needs a real iPhone and Android phone running a development build. Design finding DS-26 from 11 Nov belongs here too. Running these as one device session covers all 23 items. **Who:** You, with devices (I can prepare a single test script).

| ID | TODO line | Item | Status | Priority | What's left / why it can close |
| --- | ---: | --- | --- | --- | --- |
| B01 | 17 | Physical camera/microphone E2E | Needs owner/device | High | **Journeys:** camera, microphone and the app end to end on iOS and Android. |
| B04 | 76 | Real-account/native/two-party E2E | Needs owner/device | High | **Journeys:** real-account login, revoked sessions, private access and two-party live. |
| B05 | 103 | Live reads and authenticated native E2E | Needs owner/device | High | **Journeys:** same as B04, against live data with authenticated native sessions. |
| B09 | 116 | Auth/private/live native acceptance | Needs owner/device | High | **Journeys:** full real-account run: moderation, DMs, attachments and live. |
| B19 | 290 | Five improvement batches on devices | Needs owner/device | Medium | **Journeys:** the five October improvement batches. |
| B22 | 346 | Six conditional A26 acceptances | Needs owner/device | Medium | **Journeys:** six conditional timing and layout fixes. |
| B27 | 397 | Recording/preview/publish acceptance | Needs owner/device | Medium | **Journeys:** record, preview and publish a video with real storage. |
| B43 | 466 | Native video/account-switch/uploads | Needs owner/device | High | **Journeys:** video recording, playback, account switching and uploads. |
| B16 | 218 | Header wrapping and safe areas | Needs owner/device | Medium | **Layout:** the header wraps without shrinking actions, at large text and around the notch. |
| B17 | 225 | Header native accessibility acceptance | Needs owner/device | Medium | **Layout:** the header in large text and landscape, with screen readers. |
| B45 | 491 | Discover Live thumbnail framing | Needs owner/device | Medium | **Layout:** Discover Live thumbnail framing at phone, tablet and wide sizes. |
| B46 | 492 | Narrow People-row identity/actions | Needs owner/device | Medium | **Layout:** People rows stack correctly at 320pt and 2× text. |
| B47 | 493 | Reachable post-options actions | Needs owner/device | Medium | **Layout:** post options dialog stays reachable on short screens. |
| B48 | 494 | Scrollable email guard/error screens | Needs owner/device | Medium | **Layout:** account email screens scroll with large text. |
| B49 | 495 | Chat guard/keyboard reachability | Needs owner/device | Medium | **Layout:** Chat sign-in and error actions stay reachable. |
| B50 | 496 | Narrow Circle privacy choices | Needs owner/device | Medium | **Layout:** Circle privacy choices fit at narrow widths. |
| B51 | 497 | Compact live status/viewer badge | Needs owner/device | Medium | **Layout:** live viewer badge fits compact screens. |
| B52 | 498 | Host dialog native IME dismissal | Needs owner/device | Medium | **Layout:** host leave dialog dismisses the keyboard and keeps the draft. |
| B53 | 499 | Compact post actions and counts | Needs owner/device | Medium | **Layout:** post actions with large text and multi-digit counts. |
| B54 | 500 | Unread-badge clipping at 2× text | Needs owner/device | Medium | **Layout:** unread activity badge does not clip at 2× text. |
| B55 | 501 | Compact enlarged-text navigation | Needs owner/device | Medium | **Layout:** tab bar at 320pt and 2× text. |
| B56 | 503 | Aggregate conditional native layouts | Needs owner/device | Medium | **Full matrix:** all 11 conditional layout repairs on both platforms. |
| B57 | 504 | Cross-screen native keyboard behavior | Needs owner/device | Medium | **Full matrix:** native keyboard behaviour in email, chat, comments and live. |

## Phase 8 — Release

Last, after Phases 3–7 and your explicit release approval. **Who:** You (signing and store accounts); I can run the builds.

| ID | TODO line | Item | Status | Priority | What's left / why it can close |
| --- | ---: | --- | --- | --- | --- |
| B10 | 117 | Production API and signed-build release | Needs owner/device | Medium | Production API hosting with HTTPS, signed builds and an approved release. |
| B03 | 19 | Signed releases and store submissions | Needs owner/device | Medium | Signed iOS and Android builds, submitted to both app stores. |

## Not in this list

Three open items from this session (11 Nov) are tracked separately:

- **TODO line 601 (audit fixes):** it still says hosted CI was not yet observed. CI has since passed on `390ac0f`, so it can be closed.
- **TODO line 630 (email sign-in):** real email delivery and device sign-in journeys. These need Supabase redirect URLs and custom SMTP; it fits with Phases 5 and 7.
- **TODO line 684 (DS-26):** recorder preview margins on native only; it goes with Phase 7.

Older PRs #2–#6 are not needed by any item above; the review recommends closing them after checking #3 for features you still want.

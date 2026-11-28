# Circles: review of 68 older unchecked tasks

**For Matt · Reviewed 12 November 2026 · Read-only consolidation**

This report consolidates the supplied item reviews against the shared review context. Current reviewed source is `390ac0f` on `the previous platform/design-fixes-2026-11-11` in open PR #7; GitHub `main` remains `98587dd`. “Done” refers to the particular task’s outcome in the reviewed source and/or recorded live evidence, not to a production release. No repository, GitHub, database, provider setting or running service was changed during this consolidation.

## 1. Summary

| Status | Count | Meaning for this review |
| --- | ---: | --- |
| `done` | 19 | The specific outcome is evidenced and the old task can be closed. |
| `superseded` | 1 | Later work replaced the original task. |
| `partly_done` | 3 | Concrete implementation work remains that an agent can tackle in the sandbox. |
| `needs_owner_or_device` | 45 | Approval, credentials, provider access, infrastructure or physical-device evidence is still needed. |
| `still_needed` | 0 | No item was classified as wholly unstarted. |
| `unclear` | 0 | No supplied review failed or required an unclear status. |
| **Total** | **68** | **20 closure candidates; 48 still-open entries.** |

Much of this old backlog is repeated acceptance and rollout work rather than missing application code: 20 entries can be closed, while the other 48 should be consolidated into the themes below instead of treated as 48 separate development jobs. Only three entries have clear remaining sandbox work, and two of those describe the same dependency-security cleanup. Most remaining work needs your decisions or access, real email and media services, a persistent host, signing, or physical iOS and Android devices. The November schema/readiness results and successful exact-source CI remove several old blockers, but they do not prove real-account journeys, native behavior, recovery, production operation or store submission. PR #7 is still unmerged and nothing has been published, so validated current-source work should not be described as released.

There are **16 high-priority and 32 medium-priority open entries**, before deduplication. The grouping below uses the highest supplied priority in each theme; the full table preserves every item’s original priority.

## 2. Still relevant, grouped by theme

An ID can appear in more than one row where an old task bundled several independent gates. Such cross-references do not create extra work or change the status counts. “Agent in sandbox” means suitable for a separately authorized implementation task; this review itself made no fixes.

### Sandbox work first

| Theme | What actually remains | Who can finish | Priority | Item IDs covered |
| --- | --- | --- | --- | --- |
| **Dependency advisories and unsupported tooling** | Refresh the advisory inventory and inspect compatible parent releases for transitive Zod, node-forge, http-cache-semantics and decode-uri-component. Also review the deprecated Drizzle loader and unsupported ESLint chain. Test actual installed consumers and the frozen graph; retain explicit no-patch blockers rather than force incompatible overrides, suppress findings or silently upgrade the native framework. Direct Zod and some tooling were already updated. | Agent in sandbox. | High | **B14, B25** |
| **Retry-safe upload lifecycle** | Make discard idempotent, add repeated-discard and attached-content safety regressions, and implement a bounded, actionable expiry/reconciliation path rather than merely listing candidates. Reservations currently remain charged after metadata discard. Provider deletion and quota refunds require the separate authorization and capability below; do not refund capacity merely because metadata vanished. | Agent in sandbox for code and isolated tests; owner/provider access for physical reclamation. | Medium | **B61**; overlaps B15’s cleanup remainder. |

### Owner, provider and physical-device gates

| Theme | What actually remains | Who can finish | Priority | Item IDs covered |
| --- | --- | --- | --- | --- |
| **Real-account and native end-to-end acceptance** | Provide approved accounts, controlled private-circle/DM/moderator/host-viewer contexts and exact-source native builds. Observe login, logout and revoked-session rejection, SecureStore/deep links, private access, moderation, media permissions, two-party negotiation, reconnect, reload/generation changes and teardown on iOS and Android. Keep observed journeys separate from mocks, guest reads, schema checks and JavaScript bundles. | Owner supplies access and contexts; physical devices are required. | High | **B01, B04, B05, B09, B19, B22**; B64 repeats the overall gate. |
| **Native recording, playback and publication** | Verify actual camera/microphone capture, front/back recording, encoding/playback, interruptions, low storage, unsupported formats, account switching and upload/network-loss/retry behavior against the real encrypted storage provider. Recording and publication source already exists; the missing evidence is on real builds, devices and provider transfers. | Owner plus physical iOS/Android devices and provider access. | High | **B27, B43** |
| **One consolidated native layout, accessibility and keyboard pass** | Run one exact-build matrix for shared headers, the five improvement batches and the conditional D28 layouts. Cover compact portrait, short landscape/asymmetric insets, normal and 2× text, VoiceOver/TalkBack, touch targets, focus/IME behavior and safe Cancel paths. Preserve the individual cases listed below rather than letting a generic device smoke test close them all. | Physical devices; owner supplies builds and approved account/host contexts where needed. | Medium | **B16, B17, B45–B57**; overlaps B19 and B22. |
| **Email setup and real delivery** | Review the current Supabase redirect allowlist and custom SMTP settings, complete private sender setup, and observe confirmation/resend, forgot/reset password and subsequent real-account/native sign-in. Email/password v1 is implemented and enabled in Preview, but delivery and native journeys are not evidenced. Use current deployment URLs, not historical localhost instructions. Deferred Google sign-in is not a prerequisite. | Owner through the provider dashboard; then approved accounts and physical devices. | High as an authentication acceptance prerequisite | **B04, B09, B24, B64**, plus the explicit November context; **B20 stays closed** because installing the identity map is a different outcome. |
| **TURN relay and scalable live distribution** | Keep the owner’s coturn deferral in force until approved. Provision a persistent public host, DNS/TLS/renewal, firewall and protected shared-secret configuration; then prove forced-relay traffic and credential renewal across networks. For large broadcasts, select and implement an SFU/media-distribution solution: the current direct P2P limit is not scalable broadcasting. Shared OAuth persistence already exists; real deployed multi-instance validation still does not. Keep production live fail-closed meanwhile. | Owner for approval/infrastructure; physical devices and approved host/viewer accounts for proof; agent can implement a selected distribution design later. | High | **B02, B08**; prerequisites recur in B01, B04, B05, B09 and B64. |
| **Backup key custody and exposed GitHub token** | Confirm that you have securely retained the private recovery identity outside GitHub. Revoke only the exposed temporary PAT through token settings and record a value-free confirmation, checking that the working integration still functions. A successful backup decryption does not prove your retained key custody. | Owner. | High | **B06** |
| **Coordinated database-password rotation** | Inventory all dependent app/admin/backup consumers, prepare protected secret updates, rotate the exposed shared password, and update every consumer. Verify connectivity/readiness, a real backup and rejection of the old credential without exposing either password. Restored database connectivity is not rotation. | Owner with provider and secret-write access. | High | **B07**; B65’s connectivity repair is already complete. |
| **Dedicated application database login** | Review the staged, detached `circles_app_login` role; provision a unique app credential, enable only approved login/membership, distribute the secret and canary the restricted connection. Confirm that the initial login cannot administer or back up the database. Do not use shared-password rotation as a substitute for separating app and operational credentials. | Owner/authorized operator; agent can assist with an approved rollout. | High | **B30, B35** |
| **Encrypted database/media recovery and backup scope** | Confirm the private media ledger is included in encrypted backups and verify an isolated restore. Separately obtain authorized all-user media export access, retain the existing signing/media recovery material and offline age identity, complete the reviewed importer, and rehearse object coverage/checksums and recoverability outside production. Explicitly exclude unavailable provider-managed material; database readiness alone does not prove byte/key continuity. | Owner for authorization and key custody; agent can complete importer/rehearsal work once access and scope are approved. | High | **B11, B64** |
| **Real scheduled backups and retention deletion** | Obtain a successful private `Circles-backups` scheduled-run receipt showing export and encrypted delivery. After **22 November 2026 at 07:59:36 UTC at the earliest**, observe deletion of genuinely eligible releases and preservation of newer/unrelated releases. Manual runs, synthetic boundary tests and zero deleted releases do not establish real age-based cleanup. | Owner with private backup-repository evidence/access. | Medium | **B12** |
| **Provider-backed abandoned-object reclamation** | Approve a supported storage inventory/deletion capability, then implement and verify safe orphan deletion, retries and quota release without deleting attached media. Feed/composer validation, pending controls, pagination and exact-asset reuse are already implemented. Metadata discard and the ready upload ledger do not delete stored objects. | Owner/provider approval first; agent can implement against the approved capability. | Medium | **B15**; shares the lifecycle work in B61. |
| **Legacy privacy, session retention and live-history decisions** | Approve the exact legacy `public.circles`/`profiles`/`follows` read predicates after a consumer inventory; approve session/OAuth retention horizons and holds; and decide the seven remaining live-history deletion/tombstone relationships. Then rehearse and authorize the precise SQL and metadata verification. The same-Circle pin constraint is already validated; do not replay it. Production purges or irreversible cascades require separate approval. | Owner makes the policy decisions; authorized operator activates reviewed changes. | High | **B29, B33, B37**; B32’s tooling is already complete. |
| **Provider gateway exposure and future-function defaults** | Supply reviewed current Data API exposed-schema and automatic-exposure settings, verify with the prepared checker, and decide any future-function default-ACL change under the correct provider/object-owner authority. Continue exact per-routine EXECUTE/search-path/authorization review. Preserve unrelated global provider defaults. Restricted catalog ACLs do not establish dashboard gateway settings. | Owner/provider-authorized operator. | High | **B13, B36** |
| **App/admin operational interoperability** | Approve the deployments, trusted origin, linked operator and feature opt-in, then demonstrate admin changes and shared permissions reaching authorized app users on iOS/Android. Document bounded in-flight media revocation. The restricted feature reader and email identity map are installed; their installation is not the remaining task. | Owner plus approved real accounts and physical devices. | Medium | **B18, B24** |
| **Observed scheduled database health** | Obtain a sanitized successful scheduled health result after the November changes and confirm recorded history. Preserve the existing job identity, 03:15 UTC schedule and provider enablement. Installed helpers and correct bodies establish readiness, not a completed scheduled run. | Owner/authorized operator with operational evidence. | Medium | **B38** |
| **Residual schema compatibility evidence** | Obtain approved metadata evidence for `review_handoffs_assignee_operator_id_fk_idx`, which is outside the supplied catalog coverage. Keep recovery, secret access, policy approvals and publication as separate gates; do not infer this index is absent merely because the snapshots omit it. | Owner/authorized operator. | Medium | **B41** |
| **Persistent hosting and recovery** | Select and authorize an always-on host with protected configuration. Install an appropriate supervisor and verify recovery after supervisor failure and host reboot, independently of sandbox availability. The existing foreground Preview supervisor and service template do not establish persistent hosting. | Owner/authorized persistent-host operator. | Medium | **B60**; production API hosting also appears in B10. |
| **Signed builds, production deployment and store submission** | Select stable HTTPS production API hosting, provide Apple/Android enrollment and signing access, and explicitly approve release. Create and verify signed internal/store binaries, satisfy device/provider/relay gates, and record actual App Store/Play Store submission receipts. Build profiles, deployment scaffolding and successful unsigned bundle/container CI are preparation, not deployment or release. | Owner for accounts, credentials and approval; physical devices for acceptance. | Medium | **B03, B10** |

**Keep the individual layout cases visible.** B16/B17 cover shared header wrapping, safe areas, spoken labels and focus order. B45 covers Discover Live framing; B46 People identity/action stacking; B47 post-options reachability; B48 email guard/error scrolling; B49 Chat guards and composer/keyboard separation; B50 Circle privacy choices; B51 live status/count wrapping; B52 the host leave dialog’s actual IME dismissal and safe Cancel; B53 compact post actions and exact accessible counts; B54 unread-badge clipping; and B55 compact navigation tabs. B56 is the aggregate physical-layout protocol and B57 is the cross-screen keyboard protocol, not extra implementations. Where valid rendered acceptance is also missing, native testing must not be replaced by the previously rejected hand-translated browser fixtures. Use approved existing or controlled contexts; do not create production content, follow users, report/remove posts, mark activity read or end streams merely to obtain screenshots.

**Suggested sequence.** Start with the two consolidated sandbox tracks—dependency security and retry-safe upload lifecycle—while you resolve credentials/key custody and provider access. Next approve the policy, infrastructure, email and recovery prerequisites, then run the consolidated exact-build device matrix. Production deployment and store submission come after those gates and explicit release approval, not merely after another green CI run.

## 3. Older pull requests #2–#6

These are **backlog-scoped recommendations based on the supplied item evidence**, not a complete code or product-value review of each PR. No reviewed item establishes a dependency on code that exists only in an older unmerged PR. That is not proof that every line in those PRs is duplicated, safe, or unwanted; preserve any deliberately retained unique candidate before closing. No PR was changed in this review.

| PR | Does a still-relevant reviewed item depend on its unmerged code? | Recommendation and evidence boundary |
| --- | --- | --- |
| **#2 — “Remediate the reviewed database audit findings”** | **No dependency established.** Database remediation support and validation already exist in main/current history (B29–B34, B39, B40). The remaining privacy/login/retention/history work is gated by owner decisions and activation, not by merging this old branch. | **Close as superseded for this reviewed backlog**, after checking whether any intentionally unique candidate should be retained. Re-apply only a separately reviewed, approved delta if a later policy decision needs it; do not merge an old audit branch to bypass activation gates. |
| **#3 — “Add email reset, private media, push, prompts, and TURN”** | **No dependency established.** B02 explicitly places shared OAuth persistence in current source, and B08 places TURN credential/provisioning support there too. November email v1 is also current source. The remaining relay, SMTP, native and media-recovery work is not evidenced as solved by this PR. | **Close as an obsolete vehicle for these reviewed tasks.** Push/prompts and any other unique features are not adjudicated by these 68 reviews; if still wanted, review and rebase/re-apply them as a fresh, scoped change rather than merge this broad branch on the strength of the old backlog. |
| **#4 — “Name invalid sign-up addresses and force app row security”** | **No dependency established.** B20 evidences the installed private identity mapping; B31 evidences the current runtime-role/server-authorization hardening. Actor-scoped SQL isolation is a separate architecture decision, not an unmet requirement proven to need this PR. These facts do not establish equivalence of every PR detail. | **Close for purposes of this backlog.** If you still want a particular signup-message or RLS behavior, state its current acceptance/security contract first and re-apply only the reviewed delta against current source. Do not blindly force an older RLS change. |
| **#5 — “Remove unused starter hooks and components”** | **No reviewed item identifies a dependency.** The supplied reviews contain no remaining cleanup outcome tied to this branch. That absence does not prove that all its cleanup has already landed. | **Close as unneeded for this backlog.** If maintenance cleanup remains desirable, compare it with current usage and re-apply a fresh minimal change; there is no evidence here to justify keeping it open as a launch blocker. |
| **#6 — “Database remediation: guarded security, actor and lifecycle candidates”** | **No dependency established.** B34, B40 and B42 explicitly place the relevant database/security history and its integration in main/current ancestry, rather than exclusively in #6. Current exact-source CI and container runs pass. Remaining activation and recovery decisions are separately tracked. | **Close as superseded after preserving any intentionally unique, still-approved candidate.** Do not merge the 235-file branch wholesale. If a future owner decision requires an absent candidate, rebase/re-apply that narrow change with current schema guards and isolated proof. |

The active source-integration question is PR #7, not reopening #2–#6. Exact-current-source CI run **43180056284** and container run **43180056301** succeeded on `390ac0f`; neither merges #7 nor proves deployment, signing or physical-device acceptance.

## 4. Can be closed

These 20 entries can be closed as task outcomes. This does not close neighboring owner/device gates, authorize a merge or claim a release. The supplied `still_relevant: true` flags on B20, B59 and B65 describe still-useful capabilities, not unfinished work; their supplied status is `done` and they belong here.

| ID | TODO line | Short title | One-line reason |
| --- | ---: | --- | --- |
| B20 | 301 | Install private email identity mapping | Installed-map evidence, November identity readiness and isolated role/race/session checks establish the mapping outcome; SMTP/native acceptance is separate. |
| B21 | 329 | Validate and save 31 design fixes | Fixes, independent review, successful CI/container receipts and later canonical saving are evidenced. |
| B23 | 358 | Verify and preserve parity regressions | Authority/identity regressions, exact-source CI/container success and a checkpoint are recorded. |
| B26 | 387 | Integrate and verify security fixes | Reviewed security changes and their integrated gates are recorded; advisories and owner gates remain separately open. |
| B28 | 413 | Recover stale Metro directory/details | **Superseded:** November Preview/rendering evidence replaces the October stale running bundle; the original restart receipt is not invented. |
| B31 | 419 | Harden trusted-server authorization | Runtime-pool/session-control guards and PG17/API authority evidence exist; end-user SQL isolation was not claimed. |
| B32 | 432 | Add bounded security-state cleanup tooling | OAuth cleanup is bounded and guarded retention tooling/tests exist; policy approval and live purge activation are separate. |
| B34 | 434 | Verify and save database remediation | Guarded PG17 checks, independent review, saved history, hosted CI/container success and checkpoint evidence exist. |
| B39 | 446 | Save activation evidence and report status | Issue outcomes and remaining boundaries are documented with saved current source and passing exact-source CI. |
| B40 | 456 | Reconcile schema histories and pass CI | The merged histories and integration drills are retained; hosted CI passes. |
| B42 | 464 | Recover managed Git and preserve histories | Both histories, accepted canonical push and later checkpoint evidence are recorded. |
| B44 | 485 | Validate and save 13 D28 repairs | Repairs, ID preservation, focused/integrated checks, review and hosted CI are recorded. |
| B58 | 505 | Validate and save conditional D28 repairs | Source checks, saved IDs/aliases and CI/checkpoint evidence exist; invalid rendering evidence and native gaps remain explicitly excluded. |
| B59 | 514 | Verify People ranking and Preview recovery | HTTP/PG17 and supervisor subprocess proof, foreground activation and later Preview reads establish this sandbox-scoped outcome. |
| B62 | 541 | Accept approved policy-health variants | The intended multi-policy health outcome is already live and fail-closed fixture coverage passed; applying 0023 again is unnecessary. |
| B63 | 553 | Complete integrated audit validation | Integrated gates, isolated PG17 suites, review and current core/media-ledger readiness are evidenced. |
| B65 | 562 | Restore database readiness and People reads | November restricted-role readiness and guest People reads supersede the historical authentication failure; no rotation is implied. |
| B66 | 579 | Synchronize source histories to main | Combined-source merge and successful main workflow receipts are recorded. |
| B67 | 580 | Confirm combined-source hosted CI | CI and container validation succeeded on exact current `390ac0f`. |
| B68 | 588 | Save and verify CI portability fixes | Portable runners and container contracts are saved; exact-source CI/container success replaces the older failure as the current result. |

## 5. Unclear

**There are no items classified `unclear`, and no failed/unreviewed item reviews.** The decisions and missing evidence below are known blockers within otherwise classified open tasks, not reasons to turn completed work back into unknown work.

| Decision or evidence gap | Items | What Matt needs to supply or decide |
| --- | --- | --- |
| Approved credentials and custody plan | B06, B07, B30, B35 | Confirm recovery-key retention, revoke the exposed temporary PAT, coordinate shared-password rotation, and approve the distinct dedicated-app-login cutover. These are separate actions. |
| Storage and recoverability contract | B11, B15, B61, B64 | Authorize recovery/export access, identify supported inventory/deletion APIs, define safe expiry/accounting rules, and establish backup object/key/ledger coverage and isolated restore proof. |
| Exact privacy/retention/deletion policy | B29, B33, B37 | Approve legacy consumer-compatible predicates, retention horizons/holds and the seven outstanding live-history relationships. Tooling does not choose these policies. |
| Provider visibility and authority | B13, B36; email prerequisites in B04/B09/B24/B64 | Supply reviewed current gateway settings and default-ACL authority; complete current redirect/SMTP setup and real-delivery evidence. |
| Operational receipts | B12, B38 | Supply real scheduled backup and post-November health-run results. Actual age-based backup deletion cannot be verified before the stated November 22 eligibility point. |
| Catalog coverage, not presumed schema failure | B41 | Supply metadata for `review_handoffs_assignee_operator_id_fk_idx`; the available snapshots do not settle that part of the original compatibility scope. |
| Infrastructure and release scope | B02, B03, B08, B10, B18, B24, B60 | Decide persistent hosting, relay and large-broadcast architecture, app/admin deployment/opt-in, signing and release authorization. No approval is inferred. |
| Original PR-specific product intent | PRs #2–#6 | Decide whether any unique unreviewed feature/candidate still has value before archival. The item evidence establishes no exclusive backlog dependency, not a full branch-equivalence audit. |

### Five bounded spot-checks and status decisions

Only five potentially confusing items were spot-checked, using read-only file reads. No application, test suite, browser, database client, live provider query or GitHub mutation was run. **No supplied status was changed.**

| Item | File read | Finding and decision |
| --- | --- | --- |
| B20 | `docs/email-password-sign-in.md` | The local-activation section records verified installed mapping/grants, while SMTP/account proof remains unverified. Later paragraphs retain older “prepared/unapplied” source-save language; the supplied November identity-readiness evidence resolves that chronology. Keep **done** for the mapping, not for delivery. |
| B28 | `docs/pending-scope-preview-crash-20261028.md` | The October report establishes a correct source export but stale served bundle and explicitly says source saving alone did not restart it. Keep **superseded**, relying on the supplied later November Preview/rendering evidence rather than claiming the original `--clear`/export-inspection receipt exists. |
| B32 | `docs/database-remediation/DB-16.md` | The document distinguishes the bounded OAuth path and prepared dry-run-default helper from unapproved retention policy and unactivated live deletion. Keep **done** for adding tooling; B37 retains the policy/activation gate. |
| B61 | `docs/cba06-media-lifecycle.md` | The storage adapter has GET/PUT only; reconciliation is dry-run and never frees capacity. Keep **partly_done** for retry-safe/actionable lifecycle work, with physical deletion/refunds still owner/provider-gated. The old document’s prepared-0025 wording is superseded by supplied November exact-ledger readiness. |
| B62 | `docs/database-parity-20261111.md` | November evidence records the preserved health body plus only the approved inbox extensions, exact policy matching and unchanged Cron identity/schedule. Alongside the supplied 0023 already-conforming clause and PG17 policy fixtures, this supports **done** for the policy-health outcome; B38 still requires a real scheduled-run result. |

## 6. Full item table

Statuses and priorities below are unchanged from the supplied reviews. “Owner + device” means owner-provided authorization/accounts/builds plus physical-device testing; it does not imply the owner must personally operate every test. “Physical device” retains the supplied classification, although approved contexts/builds may still be prerequisites. “Nobody needed” means no further work for that particular task outcome.

| ID | TODO line | Short title | Status | Priority | Who can finish |
| --- | ---: | --- | --- | --- | --- |
| B01 | 17 | Physical camera/microphone E2E | needs_owner_or_device | High | Owner + device |
| B02 | 18 | Relay, scalable live and shared OAuth | needs_owner_or_device | High | Owner + device |
| B03 | 19 | Signed releases and store submissions | needs_owner_or_device | Medium | Owner |
| B04 | 76 | Real-account/native/two-party E2E | needs_owner_or_device | High | Owner + device |
| B05 | 103 | Live reads and authenticated native E2E | needs_owner_or_device | High | Owner + device |
| B06 | 112 | Recovery-key custody and PAT revocation | needs_owner_or_device | High | Owner |
| B07 | 113 | Coordinated database-password rotation | needs_owner_or_device | High | Owner |
| B08 | 115 | Deploy deferred coturn relay | needs_owner_or_device | Medium | Owner + device |
| B09 | 116 | Auth/private/live native acceptance | needs_owner_or_device | High | Owner + device |
| B10 | 117 | Production API and signed-build release | needs_owner_or_device | Medium | Owner + device |
| B11 | 119 | Encrypted media/key recovery rehearsal | needs_owner_or_device | High | Owner |
| B12 | 120 | Scheduled backups and real expiry deletion | needs_owner_or_device | Medium | Owner |
| B13 | 142 | Routine restrictions and API exposure | needs_owner_or_device | Medium | Owner |
| B14 | 146 | Resolve dependency advisories safely | partly_done | High | Agent in sandbox |
| B15 | 148 | Feed/composer fixes and upload cleanup | needs_owner_or_device | Medium | Owner |
| B16 | 218 | Header wrapping and safe areas | needs_owner_or_device | Medium | Physical device |
| B17 | 225 | Header native accessibility acceptance | needs_owner_or_device | Medium | Owner + device |
| B18 | 264 | Live app/admin interoperability | needs_owner_or_device | Medium | Owner + device |
| B19 | 290 | Five improvement batches on devices | needs_owner_or_device | Medium | Owner + device |
| B20 | 301 | Install private email identity map | done | None | Nobody needed |
| B21 | 329 | Validate/save 31 design repairs | done | None | Nobody needed |
| B22 | 346 | Six conditional A26 acceptances | needs_owner_or_device | Medium | Owner + device |
| B23 | 358 | Preserve parity regressions and CI | done | None | Nobody needed |
| B24 | 359 | App/admin deployment and native parity | needs_owner_or_device | Medium | Owner + device |
| B25 | 379 | Advisories and unsupported packages | partly_done | High | Agent in sandbox |
| B26 | 387 | Integrate/review security fixes | done | None | Nobody needed |
| B27 | 397 | Recording/preview/publish acceptance | needs_owner_or_device | Medium | Owner + device |
| B28 | 413 | Recover stale Metro directory/details | superseded | None | Nobody needed |
| B29 | 417 | Legacy public-table privacy | needs_owner_or_device | High | Owner |
| B30 | 418 | Dedicated app database login | needs_owner_or_device | High | Owner |
| B31 | 419 | Trusted-server authorization hardening | done | None | Nobody needed |
| B32 | 432 | Bounded OAuth/session-retention tooling | done | None | Nobody needed |
| B33 | 433 | Pin and live-history relationships | needs_owner_or_device | Medium | Owner |
| B34 | 434 | Verify/save database remediation | done | None | Nobody needed |
| B35 | 442 | Separate app/admin/backup logins | needs_owner_or_device | High | Owner |
| B36 | 443 | Gateway and future-function defaults | needs_owner_or_device | High | Owner |
| B37 | 444 | Privacy/retention/history approvals | needs_owner_or_device | High | Owner |
| B38 | 445 | Observe scheduled database health | needs_owner_or_device | Medium | Owner |
| B39 | 446 | Save activation evidence and CI | done | None | Nobody needed |
| B40 | 456 | Reconcile schema histories and CI | done | None | Nobody needed |
| B41 | 457 | Residual schema compatibility proof | needs_owner_or_device | Medium | Owner |
| B42 | 464 | Recover managed Git/checkpoint | done | None | Nobody needed |
| B43 | 466 | Native video/account-switch/uploads | needs_owner_or_device | High | Owner + device |
| B44 | 485 | Validate/save 13 D28 repairs | done | None | Nobody needed |
| B45 | 491 | Discover Live thumbnail framing | needs_owner_or_device | Medium | Physical device |
| B46 | 492 | Narrow People-row identity/actions | needs_owner_or_device | Medium | Physical device |
| B47 | 493 | Reachable post-options actions | needs_owner_or_device | Medium | Physical device |
| B48 | 494 | Scrollable email guard/error screens | needs_owner_or_device | Medium | Physical device |
| B49 | 495 | Chat guard/keyboard reachability | needs_owner_or_device | Medium | Physical device |
| B50 | 496 | Narrow Circle privacy choices | needs_owner_or_device | Medium | Physical device |
| B51 | 497 | Compact live status/viewer badge | needs_owner_or_device | Medium | Physical device |
| B52 | 498 | Host dialog native IME dismissal | needs_owner_or_device | Medium | Physical device |
| B53 | 499 | Compact post actions and counts | needs_owner_or_device | Medium | Physical device |
| B54 | 500 | Unread-badge clipping at 2× text | needs_owner_or_device | Medium | Physical device |
| B55 | 501 | Compact enlarged-text navigation | needs_owner_or_device | Medium | Physical device |
| B56 | 503 | Aggregate conditional native layouts | needs_owner_or_device | Medium | Owner + device |
| B57 | 504 | Cross-screen native keyboard behavior | needs_owner_or_device | Medium | Owner + device |
| B58 | 505 | Validate/save conditional D28 source | done | None | Nobody needed |
| B59 | 514 | People ranking and Preview recovery | done | None | Nobody needed |
| B60 | 515 | Always-on hosting and recovery | needs_owner_or_device | Medium | Owner |
| B61 | 535 | Safe orphan-upload lifecycle | partly_done | Medium | Agent in sandbox |
| B62 | 541 | Approved multi-policy health variants | done | None | Nobody needed |
| B63 | 553 | Integrated audit and contract checks | done | None | Nobody needed |
| B64 | 558 | Backup/device/provider rollout gates | needs_owner_or_device | Medium | Owner + device |
| B65 | 562 | Restore database/People readiness | done | None | Nobody needed |
| B66 | 579 | Synchronize histories to main | done | None | Nobody needed |
| B67 | 580 | Confirm combined-source hosted CI | done | None | Nobody needed |
| B68 | 588 | Verify saved CI portability fixes | done | None | Nobody needed |

### Evidence guide

The per-item reviews supplied for this consolidation are the source of the item-specific commit, run and snapshot references above. The shared review context was a working file and is not committed. Key November source reports are `docs/audit-fixes-20261111.md`, `docs/database-parity-20261111.md` and `docs/email-auth-v1.md`; the recorded live evidence (kept outside the repository) is the 11 Nov parity capture, particularly `live-readonly-verification.json`, `live-security-catalog.json`, `live-boundary-catalog.json`, `live-catalog-after.json` and `migration-applied.json`.

Only migrations **0026/0027** were applied during the November 11 activation. Some older intended outcomes already exist live, so an old “prepared migration” label is not permission or a reason to replay 0023–0025. Exact-current-source CI/container success is established by the supplied receipts; signing, publication, provider setup, recovery and real native acceptance are not inferred from those receipts.

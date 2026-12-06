# Circles audit — API, data integrity and performance architecture

**Reviewer:** `data` · **Date:** 6 December 2026\
**Frozen source:** `73be3283f19ed7d612faba5b982976bc9b42c1ce` (`2dc48225d1b2bfaa06f3c1691c2070e3eedea3eb`)\
**Scope:** Express/tRPC context and routes, DTO boundaries, private Drizzle/SQL integrity, transaction/lock/retry semantics, query bounds/indexes, realtime consistency and likely scale bottlenecks.

## Summary

The baseline is substantially hardened: identity comes from authenticated context, private-circle projections recheck membership at parent locks, mutations use durable payload-bound receipts, and realtime is a metadata hint layered over authorized reads. I found **one reproduced query-side-effect defect** and **two conditional scale risks**. None is evidence of a production compromise or a measured capacity failure. The most useful near-term correction is to separate message-history reads from write-time governance repair. After that, reduce per-card hydration work and replace full conversation-roster materialization with bounded aggregate read-receipt queries.

This was a focused, read-only source review plus three stripped synthetic service checks. No provider/MCP/browser/production request, real account session, full suite, schema application, source edit or Git mutation was performed. The retained 5 December validation is historical evidence, not a fresh result of this review. Known missing original admin/provider/cron material and historical pre-step CI failures are not counted as new code defects. Recovery/operations tooling is outside this unit.

## Reviewed implementation and representative tests

The review traced these paths rather than relying on documentation alone:

- **Ingress/context:** `server/_core/index.ts`, `context.ts`, `trpc.ts`; `server/routers.ts`, `api-error.ts`, `require-db.ts`, `db.ts`, `runtime-role-pool.ts`, `_core/postgres-config.mjs`.
- **Contracts and social reads/writes:** `shared/social.ts`, `circle-home.ts`; `server/social-router.ts`, `social-router-inputs.ts`, `social-router-people.ts`, `social-router-posts.ts`, `social-router-messages.ts`; `social-core.ts`, `social-feed.ts`, `social-profiles.ts`, `social-circles-core.ts`, `social-circles-home.ts`, `social-circles-membership.ts`, `social-posts.ts`, `social-write-receipts.ts`, `social-messages-access.ts`, `social-messages-inbox.ts`, `social-messages-thread.ts`, `social-message-recipients.ts`, `social-message-rules.ts`, `circle-governance.ts`, `age-space.ts`.
- **Additional representative surfaces:** `server/circle-home-router.ts`, `activity-router.ts`, `activity-service.ts`, `moderation-service.ts`, `scheduled-streams.ts`, `stories-service.ts` publication section; `live-service-signals.ts`, `live-handlers-chat.ts`, `realtime-bus.ts`, `_core/realtime.ts`; account export section in `account-service.ts`.
- **Storage/integrity:** `drizzle/schema.ts`, `activity-schema.ts`; migrations `0004_circles_app_integrity.sql`, `0055_circles_fk_covering_indexes.sql`, `0057_circles_hot_path_indexes.sql`, `0064_circles_write_receipts.sql`. These are source contracts, not evidence that any live migration is installed.
- **Consumers used to complete traces:** `components/circle-home-panel.tsx`, `hooks/server/use-circle-home-editor-data.ts`, `hooks/chat-screen/use-chat-data.ts`, `lib/live-chat-refresh.ts`, `lib/realtime-client.ts`. The current realtime client supports native incremental XHR as well as web fetch; older comments describing native as polling-only must not be treated as current implementation.
- **Tests read, not freshly run:** `tests/backend-contract.test.ts:83–117`, `social-pagination.test.ts`, `social-pagination-pages.test.ts`, `private-reads-social.test.ts`, `circle-home-backend.test.ts`, `social-message-idempotency.test.ts`, `writes-real-postgres.test.ts`, `inbox-snapshot.test.ts`, `phase1-age-spaces.test.ts:618–643`, `hot-path-indexes-real-postgres.test.ts`, `circle-invites-real-postgres.test.ts:180–360`, `live-realtime-bus.test.ts:1–235`. Fixture connection/auth/provider seams in these tests are not production validation.

## Existing strengths worth preserving

1. **Bounded ingress before expensive parsing.** URI/header/body limits, separate upload and stream admission pools, bounded remembered identities and maximum tRPC batch size are explicit (`server/_core/index.ts:43–68, 103–107, 324–379, 554–612, 633–640`). These are deliberately process-local protections, not a distributed throughput guarantee.
2. **Fail-closed identity and safe API errors.** Context distinguishes invalid sessions from authentication infrastructure failure; protected procedures return unavailable rather than silently signing people out. Synthetic cron actors do not gain ordinary protected/admin authority (`server/_core/context.ts:19–43`; `_core/trpc.ts:10–24, 33–51, 57–108`).
3. **Private database authority is centralized.** All application Drizzle tables are in `circles_app`; checkout verifies the restricted runtime role, release runs bounded cleanup, and session-control misuse is rejected (`drizzle/schema.ts:20–24`; `server/runtime-role-pool.ts:388–407, 519–545, 592–628, 666–679`). The runtime role is server authority, not an individual viewer: receipt RLS policies allow the runtime role, so application actor/resource checks remain essential (`operations/migrations/0064_circles_write_receipts.sql:50–60`).
4. **Write retries settle without re-exposing private content.** Actor/kind/operation serialization precedes parent locks; changed payloads conflict; receipt tombstones survive content/parent deletion and disappear with actor erasure. New authority is separate from receipt reconciliation (`server/social-write-receipts.ts:74–98, 122–163, 196–289`; `social-messages-thread.ts:180–285`; migration `0064:16–61`). Representative HTTP/PostgreSQL tests cover concurrent duplicate writes, lost audience, provider/projection failures, deletion tombstones and immutable receipt grants (`tests/writes-real-postgres.test.ts:163–263, 323–358, 505–537`).
5. **Pagination is not merely a UI truncation.** Public pages have explicit limits, ID tie-breakers and six-digit timestamp companions; message history uses immutable IDs. Inbox continuation binds account/filter criteria and insertion-XID snapshot eligibility, with bounded projection concurrency (`server/social-router-inputs.ts:26–49, 82–125`; `social-feed.ts:318–356`; `social-messages-inbox.ts:95–242`; tests `social-pagination-pages.test.ts:24–117`, `inbox-snapshot.test.ts:17–68`). Social/member/comment projections and private home reads account for revocation races instead of trusting initial candidate selection.
6. **Realtime does not become content authority.** Messages persist before fanout, notifications contain routing metadata, clients refetch authorized sources, and polling remains the fallback. Live audience notifications resolve only connected subscribers and shed excess resolution work; SSE rechecks the exact credential plus age/suspension on heartbeat and cleans up stream slots (`server/social-messages-thread.ts:287–317`; `realtime-bus.ts:6–11, 45–50, 220–249, 399–442`; `_core/realtime.ts:141–247`). Existing live chat/signal caps, generation checks, hot-path indexes and FK-covering indexes must not be reported as missing (`live-service-signals.ts:71–125, 229–339`; `0055:31–66`; `0057:42–49`).

## Material findings

### DATA-01 — Message-history query invokes write-time governance repair

**Severity:** Medium · **Classification:** `reproduced_defect` · **Confidence:** High for the source/control-flow behavior; isolated synthetic reproduction, not live PostgreSQL or HTTP proof.

**Trigger:** A current approved member reads `social.messages` for a circle whose owner is no longer eligible for its age space (for example, the owner has aged out or is suspended). If an eligible successor exists, that read performs ownership/membership writes. If no eligible unblocked successor exists, it refuses message history with the new-publication restriction, even though the caller is an approved member in the circle's space.

**Trace/evidence:** `social.messages` is explicitly a query (`server/social-router-messages.ts:62–70`). `listMessages` calls `assertConversationAccess` with `lockCircleForProtectedMutation: true` (`social-messages-thread.ts:75–87`). That option routes to `lockCircleAccessForProtectedMutation` (`social-messages-access.ts:191–207`), which invokes `repairCircleGovernance(..., { freezeWrites: true })` for approved members (`social-core.ts:293–304`). Repair can update two membership roles and the circle owner (`circle-governance.ts:35–68`) or throw the “before anything new can be posted” restriction (`circle-governance.ts:36–43`).

**Impact:** Opening/polling history can unexpectedly change community governance; an otherwise permitted reader can lose access to existing history because a _write_ admission rule is applied to a _read_. The query also unnecessarily takes the exclusive parent lock. This is not a cross-age content bypass, and automatic age-safe ownership handoff itself is an intentional feature—not the defect.

**Countermeasures/tests traced:** The parent lock and fresh membership check correctly protect revocation. `tests/backend-contract.test.ts:108–117` asserts the established parent-lock path but does not assert read-only behavior. `tests/phase1-age-spaces.test.ts:618–643` proves intentional handoff by explicitly calling repair, not through a history query. The alternative read helper already takes `FOR SHARE`, checks current age/membership and does not call repair (`social-core.ts:307–315`; `social-messages-access.ts:199–207`); exact conversation previews already use it (`social-messages-access.ts:326–336`).

**Fresh check:** The three synthetic real-service cases passed: ineligible owner with successor caused exactly the two membership-role writes and one owner write; ineligible owner without successor rejected history; eligible owner caused no governance writes. Only the database seam was synthetic; `listMessages`, conversation authorization, age-space and governance functions were the actual frozen implementation. See the command/evidence boundary below.

**Recommendation:** Use the protected-read option for `listMessages`, preserving parent SHARE locking and membership/age rechecks. Keep repair/freeze policy on new-message/typing/live writes and the separately authorized governance lifecycle. Add regressions asserting no `INSERT`/`UPDATE`/`DELETE` from history queries and successful permitted history reads when new writes are frozen, plus removal-wins tests for the new read path.

### DATA-02 — Bounded feed pages still perform association-wide reads and per-card hydration

**Severity:** Medium · **Classification:** `conditional_risk` · **Confidence:** High for query shape; capacity/user latency impact is unmeasured.

**Trigger:** A person accumulates many follows, approved circle memberships or saved posts, and/or many cards need hydration while database RTT/load grows.

**Evidence:** Feed filters first load the person's entire follow/membership/bookmark relation and expand it into `IN (...)` (`server/social-feed.ts:267–315`). Page mapping then awaits one authorized per-post transaction at a time (`social-feed.ts:47–65, 188–201, 354–355`). Every post DTO reselects the post/circle and hydrates profile, reaction/comment counts and viewer state (`social-core.ts:490–567`); each profile projection independently recounts follows (`social-core.ts:646–679`). Current follow/save write paths do not add a total-relation cardinality cap (`social-profiles.ts:284–334`; `social-posts.ts:653–678`).

**Impact:** The number of returned cards is bounded, but precursor relation size and total hydration round trips are not bounded by page size. Large personal collections can allocate large arrays/parameter lists, while repeated author/count lookups extend page latency and hold protected-read transactions longer. This is a likely growth bottleneck, not a demonstrated outage or missing-rate-limit/quota defect.

**Countermeasures traced:** The router admits at most 50 cards (`social-router-people.ts:32–41`; `social-router-inputs.ts:49`); visibility is filtered in SQL and rechecked under protected locks; driver/statement/lock timeouts and a 10-connection pool are finite (`_core/postgres-config.mjs:16–19, 184–190`). Existing relevant relational indexes and live/message hot-path fixes are present. None of those removes association-wide materialization or repeated card hydration.

**Recommendation:** Express following/circles/saved eligibility with indexed correlated `EXISTS` or joins instead of preloading relation IDs. Hydrate admitted cards in bounded batches, deduplicate authors within the request, and aggregate counts by admitted post IDs. Preserve the final current-authority check; never introduce cross-account/shared caching of private DTOs. Validate query count, plan shape, allocation and response latency using explicit synthetic cardinality/RTT fixtures before selecting an SLO or cache architecture.

### DATA-03 — Conversation read receipts depend on materializing the whole retained roster

**Severity:** Medium · **Classification:** `conditional_risk` · **Confidence:** High for implementation; no production cardinality or timeout frequency established.

**Trigger:** A long-lived circle conversation accumulates many participant rows, including departed/pending users, or database work becomes slow enough to exceed roster-resolution deadlines.

**Evidence:** Every `listMessages` request resolves `conversationReadParticipants` before reading its bounded message page (`server/social-messages-thread.ts:92–120`). The resolver reads batches of 200 but appends all rows to a growing array, marking current approval with an `EXISTS` predicate; the 1,500 ms deadline is checked between queries (`social-message-recipients.ts:6–48`). Read semantics for an authored group message only need to know whether _any_ other currently approved participant has read through its ID (`social-message-rules.ts:45–77`). Notification recipient selection reuses the full roster, filters it in batches, and message fanout then publishes per recipient (`social-message-recipients.ts:50–90`; `social-messages-thread.ts:297–315`).

**Impact:** A small message-history page can fail with “Conversation receipts are temporarily unavailable” solely because of auxiliary roster work. Page-by-page queries avoid one large SQL result but do not bound the final materialized roster. Per-recipient notification work also grows with that roster. Fallback polling while realtime is unavailable increases repetition (`hooks/chat-screen/use-chat-data.ts:36–49`; `lib/live-chat-refresh.ts:16–17, 46–51`).

**Countermeasures traced:** The deadline intentionally fails rather than silently truncating receipts; current approval/visibility/age/suspension/mute filtering prevents inappropriate notifications. Fanout runs after durable commit inside best-effort handling, so a notification failure is not a failed message write (`social-messages-thread.ts:287–317`; regression `tests/writes-real-postgres.test.ts:227–263`). This finding does **not** allege a first-1000 cap, omitted existing approval checks or corrupt write receipts.

**Recommendation:** Query receipt state for admitted message IDs with current-membership `EXISTS` or an authorized maximum read watermark, without materializing the roster. Separate this from paged recipient delivery. Consider extending the existing audience-scoped realtime pattern to circle-message hints, with current membership/block checks, bounded connected-candidate resolution and polling fallback; keep push delivery separately bounded. Test large historical rosters, departures and blocked/suspended members. Do not prune durable participant/read history blindly merely to improve performance.

## Specific enhancement opportunities

These are new deltas, not claims that existing pins, prompts, activity inbox, saved posts, retry receipts or realtime are missing. Effort is engineering judgment, not a delivery promise. Metrics below are proposed acceptance measures, not observed product metrics.

### 1. Conflict-aware community-home editing — M

**User benefit:** Owners/moderators can collaborate on guidance without silently overwriting another manager's recent changes.

**Current baseline:** Text and pin writes are independent desired-state operations with fresh role checks; active account-scoped drafts survive refetch. The text save nevertheless sends the full welcome/rules draft, with no expected revision (`shared/circle-home.ts:23–44`; `server/circle-home-router.ts:47–74`; `social-circles-home.ts:99–130`; `components/circle-home-panel.tsx:222–252, 298–327`). Last-writer-wins editing is a product limitation, not a demonstrated concurrency incident.

**Exact new delta:** Add an explicit home-text revision, an expected-revision conditional save, and a conflict response that preserves the local draft while offering an authorized latest-version comparison. Keep pin revision/state independent so pinning does not cause irrelevant text conflicts. Start with home text rather than a general collaborative editor.

**Dependencies:** Additive private migration/DTO/router change, transactional revision comparison, editor conflict UI/localization, concurrency tests and schema/export/deletion contract updates where applicable.

**Privacy/account/age safeguards:** Compare only after current manager/age/account checks; never expose manager drafts or another circle's version; destroy comparison/draft state on account/route authority loss. Do not use a client-supplied actor or `updatedAt` display precision as version authority.

**Proposed success metric:** Zero silent stale overwrites in concurrent-save acceptance tests; a stale save must preserve both the latest committed server content and the editor's unsaved draft. Measure successful conflict resolution in an explicitly scoped usability test without recording draft text.

### 2. Moderator-curated circle resource library — M

**User benefit:** Members can find durable how-tos, FAQs and useful community posts without repeatedly scrolling the feed or asking the same question.

**Current baseline:** Circle Home has a welcome, rules and one pinned post; personal saved posts are not a shared curated library (`shared/circle-home.ts:23–31`; `social-circles-home.ts:35–83, 134–175`; `social-posts.ts:653–678`).

**Exact new delta:** Add a bounded, searchable, paginated per-circle resource collection linking **existing same-circle posts**, with a short curator-supplied title/tag and explicit ordering. Start with post references, not arbitrary files/external-link ingestion or automatic extraction. A library is distinct from the existing single pin and weekly prompt.

**Dependencies:** Private resource/link table, parent-scoped linking/FK or constraint design, bounded search and cursor DTOs/indexes, manager desired-state operations, moderation/deletion behavior, localized accessible list/editor and account export/deletion/schema tests.

**Privacy/account/age safeguards:** Only current managers curate; readers must pass ordinary circle/age/block/takedown checks. Recheck each target under the parent boundary; deleting/removing a post hides or clears the resource without retaining its text in duplicate metadata. Do not expose private titles/tags through discovery, invite previews or shared caches.

**Proposed success metric:** In a defined find-a-resource task, compare time/steps to the chronological-feed baseline; require complete bounded pagination and zero private/foreign/removed-target disclosures in acceptance tests.

### 3. Explicit “catch up in this circle” checkpoint — M

**User benefit:** Returning members can locate new community posts and deliberately mark the circle caught up, rather than scrolling until a familiar item appears.

**Current baseline:** Feed pages are chronological and circle-filterable; message read watermarks and recipient Activity read state already exist, but neither is a per-member circle-feed checkpoint (`social-router-people.ts:32–73`; `social-feed.ts:249–356`; `drizzle/schema.ts:401–429`; `drizzle/activity-schema.ts:25–37`; `activity-router.ts:47–74`).

**Exact new delta:** Add a private per-member/per-circle checkpoint, an authorized “since my checkpoint” feed with bounded continuation, and an explicit mark-caught-up mutation tied to a server-issued delivered-page/snapshot boundary. Reading alone must not write the checkpoint. Keep this separate from message read receipts and Activity dismissal.

**Dependencies:** Private checkpoint schema/indexes, bounded insertion/snapshot semantics using the existing inbox eligibility lessons (`social-messages-inbox.ts:133–204`), idempotent monotonic acknowledgement, member UI/localization, lifecycle/export/deletion and insert/revocation race tests.

**Privacy/account/age safeguards:** A checkpoint belongs only to its actor; leave/removal/age transition invalidates access and must not auto-join or surface prior-space content. Never expose others' reading habits or add streaks, pressure notifications or inferred engagement ranking.

**Proposed success metric:** Concurrent insertion, deletion, revocation and account-switch acceptance cases must preserve the declared snapshot eligibility and never acknowledge unseen/newer-than-boundary content. Compare the steps needed to locate unseen posts against the current chronological feed in a scoped usability test.

## Actual checks and evidence boundaries

1. **Source inspection:** `functions.read`, plus read-only `find`, `wc` and `rg` inventories/traces. A guessed `server/social-pagination.ts` and `vitest.config.ts` did not exist; the actual helper locations and `vitest.config.mts` were then reviewed. These lookup misses are not app findings.
2. **Owned isolation initialization:** Direct execution of `run-isolated-check.sh` initially failed with permission denied and created no cache. It was then invoked unchanged through `/bin/bash`; initialization succeeded. A read-only dependency symlink was created only in `checks/data`.
3. **Fresh stripped synthetic check, successful:**

   ```sh
   /bin/bash <audit-workspace>/run-isolated-check.sh data \
     node <pinned-pnpm-cli> exec vitest run \
     --config <audit-workspace>/checks/data/narrow.config.mts
   ```

   Result: **1 test file, 3 tests passed**, no failed/skipped cases reported. The owned test `checks/data/query-governance.test.ts` imports the actual `listMessages` and actual authorization/governance/age functions, replacing only database acquisition with a minimal synthetic Drizzle-shaped fixture. It proves the query control-flow/writes, not SQL locking behavior, native behavior or authenticated HTTP. No HTTP listener, PostgreSQL cluster, provider connection or persistent resource was created; the finite runner exited.

4. **Fresh baseline/source cleanliness check:**

   ```sh
   /bin/bash <audit-workspace>/run-isolated-check.sh data \
     /bin/bash -c 'export GIT_OPTIONAL_LOCKS=0; printf "COMMIT\n"; git rev-parse HEAD; printf "STATUS\n"; git status --porcelain'
   ```

   Result: exact `73be3283f19ed7d612faba5b982976bc9b42c1ce`; empty status output. No source/dependency mutation.

No external factual claim required outside research; **external citations: none**. All evidence above is repository-relative frozen-source evidence or explicitly scoped fresh synthetic execution. Query plans, real traffic/cardinalities, installed schema/grants, multi-instance deployment behavior and actual device/provider acceptance remain unvalidated by this unit.

# Messaging, requests and offline continuity

**Audit date:** 6 December 2026. **Frozen baseline:** `73be3283f19ed7d612faba5b982976bc9b42c1ce`, tree `2dc48225d1b2bfaa06f3c1691c2070e3eedea3eb`. Source references below are repository-relative at that commit; for example, [the inbox projection](https://github.com/mattwms76/Circles/blob/73be3283f19ed7d612faba5b982976bc9b42c1ce/server/social-messages-access.ts#L231-L249).

## Summary

The core messaging reliability and privacy design is strong. New messages are durably committed before realtime/push work; receipt-first producers preserve an immutable operation and payload through uncertainty; current conversation authority is separate from receipt settlement; and the explicit text outbox is account/credential-fenced and durably acknowledged. Native realtime **is implemented using incremental XHR**, despite obsolete comments that still describe native as polling-only. One low-severity inbox-preview ordering defect was reproduced in a stripped local PostgreSQL fixture. No message-loss, duplicate-send, unauthorized-content or quota-bypass defect was established in this review. Native storage/network/provider behavior remains a validation gap, not a newly discovered code failure.

The most useful next additions are authorized message-content search, contextual replies, and an explicit missed-message catch-up flow. These are new deltas, not re-proposals of the existing conversation-name search, typing indicators, multiline composer, queue/retry/discard controls, sender-profile inspection or New messages / Jump to latest affordance.

## Scope and method

This was a read-only, single-domain source review. I read implementation and regression tests, ran four narrow synthetic client test modules and one stripped socket-only PostgreSQL ordering check, and checked that the frozen worktree remained clean. No source edits, Git mutations, browser/MCP/provider/production calls, whole-suite rerun or persistent service were used. No external research was necessary; all claims and recommendations below derive from the repository. External citations: none.

### Reviewed paths

- Inbox and consent: `app/(tabs)/messages.tsx`; `components/message-requests.tsx`; `hooks/server/use-messages-screen-data.ts`; `hooks/server/use-message-requests-data.ts`; `server/social-router-messages.ts`; `server/social-router-safety.ts`; `server/social-messages-inbox.ts`; `server/dm-safety-service.ts`.
- Thread authority, delivery and upload: `app/chat/[id].tsx`; `hooks/chat-screen/use-chat-{base,data,authority,delivery,effects,actions,screen}.ts`; `components/chat-screen/chat-{screen-view,thread,composer-area}.tsx`; `server/social-messages-{access,thread}.ts`; `server/social-message-{rules,recipients}.ts`; `server/social-router-uploads.ts`; relevant `server/social-core.ts:593–643` and `server/social-posts.ts:225–244`; `lib/media.ts`.
- Realtime, read continuity and actor caches: `shared/message-pagination.ts`; `lib/live-chat-realtime-apply.ts`; `lib/read-receipt-coordinator.ts`; `lib/realtime-client.ts`; `lib/live-chat-refresh.ts`; `hooks/circles-provider/use-circles-{live,actor-boundary}.ts`; `lib/actor-boundary.ts`; `lib/offline-query-cache.ts`.
- Retry-safe writes and native outbox: `server/social-router-writes.ts`; `server/social-write-receipts.ts`; `operations/migrations/0064_circles_write_receipts.sql`; `lib/receipt-write-client.ts`; `lib/text-outbox.ts`; `lib/text-outbox-storage{,-core,.native}.ts`; `hooks/text-outbox-context.tsx`; `components/text-outbox-controls.tsx`; relevant message/participant schema in `drizzle/schema.ts` and `shared/social.ts`.
- Tests read: `tests/message-pagination.msg001.test.ts`; `tests/social-message-idempotency.test.ts`; `tests/live-chat-realtime-apply.test.ts`; `tests/read-receipt-coordinator.test.ts`; `tests/text-outbox{,-integration}.test.ts`; `tests/text-outbox-ui.render.test.tsx`; `tests/text-outbox-composers.render.test.tsx`; `tests/receipt-write-client.test.ts`; `tests/writes-state.test.ts`; relevant `tests/writes-real-postgres.test.ts:323–439`. The latter HTTP/PostgreSQL and mounted/native-double tests were inspected, not rerun. Test configuration and fixture helpers were also inspected.

## Existing strengths and end-to-end behavior

### 1. Inbox eligibility and pagination are explicit, bounded and account-aware

The inbox has server-side conversation-name search and All/Direct/Circles filters. Page scope contains the actor, filter and normalized search (`app/(tabs)/messages.tsx:38–55`; `hooks/server/use-messages-screen-data.ts:22–39`). The server binds cursors to the same actor/criteria and uses an insertion-XID snapshot plus immutable message/conversation ceilings, so pending transactions at page one cannot later enter a supposedly stable page boundary (`server/social-messages-inbox.ts:112–204`). Each selected item is freshly authorized before its DTO is returned; revoked or deleted candidates are consumed without disclosing their content, while operational errors are not swallowed (`:206–241`). Exact-thread reads cannot accidentally masquerade as the inbox (`:51–68`).

### 2. First contact is consent-based and carries no message text

`openDirect` checks current visibility/age/block rules and records a request rather than opening unrestricted contact when consent is absent (`server/social-messages-inbox.ts:245–264`). Consent can come from mutual follow, accepted request or a qualifying prior reply; durable decline/block cutoffs prevent old replies restoring consent after a block (`server/dm-safety-service.ts:245–343`). Request admission is sender-serialized before the count and insert (`:350–408`); no quota defect is inferred. Incoming requests are currently visible, pending-only, name-only metadata (`:429–456`). Acceptance is recipient/pending-row scoped and rejects an invisible sender (`:460–495`). The UI independently offers View profile before Accept/Decline and suppresses stale operation completions (`components/message-requests.tsx:17–61, 90–114`).

### 3. Message allocation, receipts and media claims commit together

The production send path is receipt-first: actor/kind/operation serialization and a payload-bound existing receipt are checked **before** fresh age/platform/conversation/media admission. A changed nonce payload is rejected before a new attachment claim (`server/social-messages-thread.ts:180–237`). New writes then recheck authority, acquire the conversation lock, check consent and rate admission, insert the row, claim the upload, update recency and insert the receipt in one transaction (`:238–285`). The upload lookup is caller-owned and row-locked, rejects pending deletion and requires the canonical recorded URL (`server/social-core.ts:600–643`); ownership claim occurs only after insertion (`server/social-posts.ts:225–244`). The idempotency tests explicitly assert changed-payload refusal and insert → claim → recency → receipt ordering (`tests/social-message-idempotency.test.ts:161–198`).

Realtime notification work starts only after transaction completion and is best effort (`server/social-messages-thread.ts:286–317`). Message hints contain routing IDs, not text. Current approved retained participants are selected, with age/block/suspension/mute filtering (`server/social-message-recipients.ts:9–90`). The sender’s commit/receipt is therefore not contingent on the notification provider succeeding. This is not a guarantee that every device receives an immediate push.

### 4. Denied chats retain receipt settlement, never fresh-send authority

Operation endpoints derive identity from the validated session, with viewer scope only as an affinity check (`server/social-router-writes.ts:33–67`). Reconciliation returns a payload/actor-bound committed, removed or absent receipt without projecting current conversation content (`server/social-write-receipts.ts:196–279`). Parent deletion preserves the receipt tombstone; content deletion clears its pointer, and actor deletion erases its receipts (`operations/migrations/0064_circles_write_receipts.sql:1–3, 32–44`).

The client retains the original operation through timeout/lost response and has a separate `reconcileOnly` path that never calls send, even on absence (`lib/receipt-write-client.ts:54–129, 133–155`; `tests/receipt-write-client.test.ts:177–196`). A denial latches editing off until both newer authorized query generations are available (`hooks/chat-screen/use-chat-data.ts:64–93`; `use-chat-authority.ts:48–107`). The denied screen removes transcript/composer and offers only Back to inbox plus Check submitted message when needed (`components/chat-screen/chat-screen-view.tsx:155–174`). That action uses reconciliation only and does not refetch protected content (`hooks/chat-screen/use-chat-actions.ts:253–294`). **These receipt-only fences must remain intact in every recommendation.**

### 5. Read watermarks are ID-based and hold across unseen rollover gaps

The thread fetches IDs descending then returns each page ascending; merge and cursor helpers use IDs rather than wall-clock time (`server/social-messages-thread.ts:108–123`; `shared/message-pagination.ts:8–69`). `markRead` validates a visible, non-removed message belonging to the same conversation and advances monotonically under the conversation lock (`server/social-messages-thread.ts:385–454`). Receipt coordination handles a newer delivered target arriving while an acknowledgement is in flight (`lib/read-receipt-coordinator.ts:55–121`). The account/conversation-owned contiguous-window coordinator refuses advancement across disjoint full-page rollover until ID-cursor history bridges the gap (`lib/live-chat-realtime-apply.ts:16–119`). Mounted regression assertions exercise this behavior (`tests/text-outbox-ui.render.test.tsx:487–521`); inspected HTTP tests cover reverse timestamps and foreign/removed targets (`tests/writes-real-postgres.test.ts:393–438`).

### 6. Typing and reconnect are scoped, ephemeral and backed by polling

Typing sends only actor/conversation/expiry metadata, never draft text. Client production requires a fresh authorized foreground/focused transcript and admitted credential, debounces input, refuses offline typing and detaches timers/indicators on loss of visibility (`hooks/chat-screen/use-chat-delivery.ts:48–154`). Server typing uses new-write authority, conversation/consent locks and current eligible recipients (`server/social-messages-thread.ts:558–604`).

The actual realtime implementation uses readable fetch bodies on web and incremental XHR on React Native, with bearer tokens in headers, fresh-token reconnect, capped jitter and cancellation (`lib/realtime-client.ts:32–183, 187–351`). Native XHR is renewed after 30 minutes to bound accumulated response text. The SSE server revalidates the exact request credential and age/suspension authority on heartbeat and releases stream slots on disconnect (`server/_core/realtime.ts:104–250`). App-level actor/generation checks fence callbacks (`hooks/circles-provider/use-circles-live.ts:65–124`). Thread polling is 2 seconds when unhealthy and 30 seconds when healthy (`lib/live-chat-refresh.ts:16–17, 46–51`). Comments in `lib/live-chat-refresh.ts:11–13` and `hooks/chat-screen/use-chat-data.ts:44–46` are stale; they are not evidence that native streaming is absent.

### 7. Native text continuity has a real durable boundary, not a memory fallback

Only explicit text queueing is replayed; normal composer drafts and typing are not auto-posted (`hooks/text-outbox-context.tsx:43–44, 165–188`). The queue supports 25 items, 5,000 UTF-16 units per text and a bounded serialized payload, serializes work per actor, and never passes an unresolved FIFO head (`lib/text-outbox.ts:8–29, 129–167, 350–476`). Replay reconciles the original receipt first, sends only the identical operation after absence, and removes it only after durable metadata write. Permanent admission errors require explicit retry; ambiguous outcomes keep the original ID (`:412–460`).

Native storage uses SecureStore, `WHEN_UNLOCKED_THIS_DEVICE_ONLY`, bounded UTF-8 chunks and inactive-slot writes before the manifest switch (`lib/text-outbox-storage.native.ts:5–20`; `lib/text-outbox-storage-core.ts:19–115`). Failure is visible rather than silently acknowledged in memory. Logout cleanup synchronously fences callbacks, clears cold/unloaded queues too and exposes clearing failures for retry (`lib/text-outbox.ts:55–126, 478–495`; inspected `tests/text-outbox-integration.test.ts:155–209`). Account/route keying remounts the composer, while generation fences reject late A→B→A results (`app/chat/[id].tsx:36–45`; `hooks/chat-screen/use-chat-actions.ts:161–178`; `tests/text-outbox-ui.render.test.tsx:334–396`). Persisted browse-cache allowlisting excludes messages/conversations entirely (`lib/offline-query-cache.ts:8–14, 37–46`).

## Material findings

### MSG-A01 — Inbox preview can disagree with the actual latest delivered message

**Classification:** reproduced defect, using a stripped PostgreSQL fixture rather than the full authenticated app. **Severity:** low. **Confidence:** high for the ordering inconsistency; production frequency unmeasured.

**Trigger:** Two sends to one conversation have transaction-start timestamps in a different order from their later serialized inserts/commits. An earlier-started transaction can spend time in receipt/age/pre-lock database work while another transaction acquires the conversation lock and commits first. A source-compatible recovery/import with nonmonotonic timestamps can also expose the mismatch.

**Evidence:** `drizzle/schema.ts:53–54, 432–440` gives message `createdAt` a transaction-time `defaultNow()` and the send insert does not override it (`server/social-messages-thread.ts:251–259`). The conversation lock establishes insertion order (`server/social-messages-access.ts:69–92`), and the transcript and inbox activity ordering correctly use message IDs (`server/social-messages-thread.ts:114–123`; `server/social-messages-inbox.ts:191–204`). But the inbox preview selects `ORDER BY createdAt DESC, id DESC` (`server/social-messages-access.ts:237–249`). The client renders that preview directly (`app/(tabs)/messages.tsx:266–272`).

**Reproduction:** In a fresh socket-only PG17 table with the same identity/default-time shape, begin transaction A, begin and commit B’s locked insert, then commit A’s locked insert. The bounded transcript query returned `1:first committed, 2:second committed`; the preview query returned `1:first committed`, even though the latest transcript ID was 2. This deliberately strips authorization and unrelated schema; it reproduces the SQL-order mismatch, not a production incident.

**Countermeasures checked:** The immutable ID ordering, conversation serialization and monotonic watermark behavior are correct and remain intact. Existing reverse-timestamp tests cover thread pagination/read acknowledgement, not the inbox preview (`tests/writes-real-postgres.test.ts:393–438`; `tests/writes-state.test.ts:38–44`). No send loss or read-watermark failure follows from this finding.

**Impact and recommendation:** A user can see a stale preview on a recently updated conversation and miss the content cue for its newest message. Order the authorized preview by message ID descending, retaining the same visibility/takedown filters. Add a narrow reverse-timestamp/concurrent-send regression that compares the preview to the newest authorized thread row. Do not change receipt ordering, historical IDs or watermark semantics; inspect the query plan for the new ordering before adding an index.

### MSG-A02 — Native storage/network continuity is not demonstrated by current evidence

**Classification:** validation gap, not a source defect. **Severity:** medium as a release-confidence boundary. **Confidence:** high that these outcomes remain unverified; no observed native failure is alleged.

**Trigger:** Shipping or relying on the continuity guarantees on real signed iOS/Android builds during device lock, interruption, process restart, network switching or provider outage.

**Evidence:** Native durability has a clear implemented contract (`lib/text-outbox-storage.native.ts:5–20`), but its own chunked-storage documentation expressly disclaims atomic power-loss, guaranteed secure deletion and backup/uninstall survival (`lib/text-outbox-storage-core.ts:57–61`). Mounted tests identify themselves as native storage/transport doubles, not native/PG proof (`tests/text-outbox-ui.render.test.tsx:273`). `docs/phases-1-9-device-acceptance.md:3, 11, 25, 29` states the signed-device plan is unexecuted and calls out storage lock/quota/chunk interruption, restart/reconnect, account replacement and permissions. The retained design outcome also leaves native/provider/release acceptance open; its historical 3,896-case suite is not a device result.

**Impact and recommendation:** Source and mock evidence cannot establish real SecureStore durability, XHR timing through sleep/network changes, picker format behavior or push delivery. Execute a narrowly authorized signed-device matrix on both platforms, binding observations to exact artifact/source hashes: commit/lost acknowledgement → restart → same-ID reconcile; lock/interrupted manifest write; A→B while pending; foreground/background/Wi-Fi-to-cellular; denied chat receipt-only check; logout cleanup retry. Keep results separate from local unit checks. Do not claim production failure or weaken these safety gates to make the matrix pass.

## Intentional limits and tradeoffs, not newly confirmed bugs

- The offline queue is text-only and has a shorter text bound than the online composer. The composer is multiline with a bounded height and 10,000-character online maximum; queueing requires text ≤5,000 and no attachment (`components/chat-screen/chat-composer-area.tsx:15–18, 79–88, 160–171`; `hooks/chat-screen/use-chat-actions.ts:296–322`). Media preparation is online and must retain server ownership/format checks. This is not missing offline-media delivery presented as a defect.
- Messages and conversations are not persisted in the general offline query cache. Persisted explicit outbox text is different from storing received private transcript history. Web outbox storage is browser/origin localStorage, not encrypted native storage (`lib/text-outbox-storage.ts:7–15`).
- A failed latest-thread query replaces the transcript/composer with the unavailable guard, whereas an older-page failure has an in-thread retry (`hooks/chat-screen/use-chat-effects.ts:46`; `components/chat-screen/chat-screen-view.tsx:179–191`; `components/chat-screen/chat-thread.tsx:197–224`). The mounted hook/controller retains the local draft while normal recovery is possible; navigating away can discard an ordinary, unqueued draft. Treat this as a conservative current recovery UX, not evidence of data deletion. A future in-place transient recovery action should not reuse protected cached content after a structured denial or enable new sends in the denied shell.
- Circle “Seen” means at least one other currently approved participant has read through the message, not every member and not device delivery (`server/social-message-rules.ts:59–77`; `components/chat-screen/chat-thread.tsx:491–504`). This is the present product meaning; do not report it as an all-member delivery guarantee.
- Four reaction kinds are implemented for **posts**, not message bubbles (`shared/social.ts:25–42, 64–72`; `drizzle/schema.ts:293–315`). Direct/circle message reactions, replies, voice notes and message-body search are absent from the reviewed message DTO/schema/router/render path. Realtime typing and post reactions must not be proposed as new messaging implementations.
- The absent original private admin/provider/cron installation lineage and historical pre-step CI failures are known cross-domain boundaries. They are not new messaging code bugs and were not investigated or reclassified here.

## Recommended enhancements

Effort is an engineering judgment (S/M/L), not a delivery promise. Metrics are proposed acceptance/product measures, not existing Circles measurements.

### 1. Authorized search inside a conversation — M

**User benefit:** Retrieve an address, decision, link or shared instruction without repeatedly loading and scanning history.

**Current baseline:** Inbox search matches circle/other-person names (`server/social-messages-inbox.ts:155–168`; `app/(tabs)/messages.tsx:98–103`). Message input supports conversation/cursor/limit, not text search (`server/social-router-messages.ts:62–71`); message rendering has no content-search control.

**Exact new delta:** Add an actor-scoped, bounded `searchMessages` query for one currently authorized conversation; indexed text matching, stable result cursor, a search sheet and a Jump to result flow that loads authorized surrounding context. Keep conversation-name search unchanged. Search responses must not automatically advance read watermarks.

**Dependencies:** Shared bounded search/result/context DTOs; server access/visibility/takedown predicates; private-schema index migration and health/recovery contract updates; transcript anchoring; actor-affinity query keys; server workload measurements and HTTP/UI regressions.

**Privacy, age and account safeguards:** Require current age-space, membership/consent-access policy and block checks; return indistinguishable unavailable responses for missing/foreign conversations; filter removed/hidden authors; do not persist search text/results or send them to an external index/analytics service. Clear results on denial/account replacement. Jumping must not grant fresh-send authority.

**Proposed success metric:** In an opt-in seeded retrieval study, at least 90% of specified-message tasks complete without manual history paging; 100% of unauthorized, revoked, blocked and removed-result fixtures remain undisclosed. Establish and measure a server latency budget from representative synthetic workloads before rollout.

**Source references:** `server/social-messages-inbox.ts:155–168`; `server/social-router-messages.ts:62–71`; `server/social-messages-thread.ts:75–155`; `components/chat-screen/chat-thread.tsx:172–265`.

### 2. Contextual replies without fragmenting the main conversation — M

**User benefit:** Make it clear which question or instruction a response addresses in busy circle chats, reducing ambiguity without creating an additional channel.

**Current baseline:** `Message` contains ID, parent conversation, author, text/media, time and read boolean, with no reply relation (`shared/social.ts:64–72`; `drizzle/schema.ts:432–446`). Bubbles have Report/Delete affordances but no Reply or reply preview (`components/chat-screen/chat-thread.tsx:304–523`).

**Exact new delta:** Add one optional same-conversation `replyToMessageId`, a compact authorized target preview above the reply, a Reply composer target with cancel, and Jump to original. Keep a single chronological transcript rather than nested threads. Include the reply reference in immutable operation hashing and queued-message payloads; do not change an unsettled operation’s target.

**Dependencies:** Additive private-schema relation and shared DTO/input changes; same-parent authorization; receipt hash version/compatibility design preserving existing receipts; text-outbox serialization/version compatibility; tombstone/delete handling; account export/recovery/health inventory updates; focused HTTP/React regressions and anchor behavior.

**Privacy, age and account safeguards:** Never accept a reply target in another conversation or reveal its existence. Project target text only if the current viewer may still read it; do not keep copied quote text after takedown/revocation. Use an unavailable/removed target state and safe pointer clearing on deletion. Preserve original-operation receipts and denied-chat receipt-only behavior across account/age/authority changes.

**Proposed success metric:** 100% of same-parent, foreign-target, deletion, takedown and lost-acknowledgement fixtures pass; measure clarification-only follow-up messages per completed seeded group task against a pre-launch baseline in an opt-in pilot, aiming for a reduction rather than assuming an existing rate.

**Source references:** `shared/social.ts:64–72`; `drizzle/schema.ts:432–474`; `server/social-write-receipts.ts:51–68`; `lib/text-outbox.ts:12–20, 179–202`; `components/chat-screen/chat-thread.tsx:304–523`.

### 3. Explicit missed-message catch-up across reconnect gaps — M

**User benefit:** Know when a reconnect has skipped a visible interval, recover that interval deliberately and resume reading from the last delivered point.

**Current baseline:** A disjoint full-page rollover correctly holds the read watermark, but its gap is internal coordinator/cache state (`lib/live-chat-realtime-apply.ts:16–119`). The visible thread offers Load earlier messages and an existing New messages / Jump to latest control, not a gap-specific catch-up flow (`components/chat-screen/chat-thread.tsx:172–224, 268–297`).

**Exact new delta:** Expose a scoped catch-up state and banner such as “Messages arrived while you were away — catch up.” On explicit action, load bounded exclusive-ID pages toward the previously delivered window, show progress/cancel/retry, then anchor at the first recovered unread boundary. Count only from authorized server data, or use nonnumeric copy until a count is known. Never mark across the gap merely because the user tapped Jump to latest.

**Dependencies:** Shared gap/catch-up UI state; existing contiguous read coordinator and transcript anchor; bounded page orchestration with cancellation; current-actor/current-conversation fencing; focused reconnection tests; accessibility announcements and signed-device validation.

**Privacy, age and account safeguards:** Reauthorize each history page, stop and hide protected data on structured denial, suppress stale completions after account replacement, and preserve receipt-only denied-shell behavior. Do not auto-join a circle, persist received transcripts or replay ordinary drafts. Catch-up action is a read request, not a send/read-all operation.

**Proposed success metric:** In synthetic gaps spanning multiple full pages, recover every currently authorized missed ID exactly once with zero acknowledgement across an unbridged interval; in a usability exercise, at least 90% of participants can resume from the last delivered boundary without manual page hunting. These are proposed criteria, not measured outcomes.

**Source references:** `lib/live-chat-realtime-apply.ts:16–119, 183–242`; `hooks/chat-screen/use-chat-delivery.ts:158–189`; `components/chat-screen/chat-thread.tsx:172–224, 268–297`; `tests/text-outbox-ui.render.test.tsx:487–521`.

## Actual checks and outcomes

All execution used the owned `messaging` HOME/TMP/cache through `bash <audit-workspace>/run-isolated-check.sh messaging …`, except read-only source inventory/status commands. Shared dependencies were not modified.

1. **Narrow synthetic client check — PASS:** `node node_modules/vitest/vitest.mjs run --config "$TMPDIR/messaging.vitest.mjs" --configLoader runner --no-cache --fsModuleCachePath "$VITEST_FS_MODULE_CACHE_PATH"`. The temporary configuration had the frozen repository root, owned Vite cache, `RATE_LIMIT_STORE=memory`, one worker, no file parallelism, no whole-suite/global database setup, and exactly four modules: `tests/read-receipt-coordinator.test.ts`, `tests/live-chat-realtime-apply.test.ts`, `tests/text-outbox.test.ts`, `tests/text-outbox-integration.test.ts`. **4 files / 28 tests passed; 0 failures.** Vitest 5.1.2 reported a deprecated `runner` loader warning. The temporary configuration was deleted by its exit trap. This checks pure logic/storage/transport doubles, not HTTP/device/production behavior.
2. **Stripped PG17 ordering check — REPRODUCED:** `bash <audit-workspace>/run-isolated-check.sh messaging node <audit-workspace>/checks/messaging/tmp/messaging-order.cjs`. Fresh tool-owned socket-only PostgreSQL cluster; no DSN, production data, fixtures or original-admin material; two synthetic tables; three clients; statement/lock deadlines; bounded selects; explicit `finally` client closure, postmaster stop and directory removal. Output: `{"strippedFixture":true,"transcript":[{"id":1,"text":"first committed"},{"id":2,"text":"second committed"}],"preview":{"id":1,"text":"first committed"},"latestTranscriptId":2,"previewMismatch":true}` followed by **Owned socket cluster removed**. The script remains only in the owned check cache, not source or a requested deliverable.
3. **Execution preparation failures, not application failures:** Directly executing the non-executable wrapper returned permission denied (126); invoking it with `bash` corrected that. An initial Vitest command with unsupported `--minWorkers=1` was rejected before tests ran; the supported one-worker temporary configuration corrected that. An initial inline PG reproduction had a shell/heredoc quoting failure before its Node queries ran; its trap stopped and removed the owned cluster. The saved-script reproduction above subsequently passed. None is counted as a Circles regression.
4. **Source identity/cleanliness — PASS:** Read-only `git rev-parse HEAD` returned the requested SHA; `git status --short` returned no changes after the checks. No full suite, signing/device run or remote action was performed.

**Retained prior evidence, not fresh execution:** The 5 December design outcome records 492 files / 3,896 strict cases and integrated validation, plus synthetic RN Web/unsigned-export evidence. This review neither reran nor upgrades those results to native/provider acceptance. Its fresh count is only the 28 targeted client cases and the stripped ordering fixture above.

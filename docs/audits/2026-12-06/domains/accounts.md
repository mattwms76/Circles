# Accounts, authentication and onboarding

**Reviewer:** accounts · **Audit date:** 6 December 2026\
**Frozen source:** `73be3283f19ed7d612faba5b982976bc9b42c1ce` · tree `2dc48225d1b2bfaa06f3c1691c2070e3eedea3eb`

## Executive assessment

The current baseline is materially stronger than a simple email/OAuth login implementation. Google sign-in and explicit linking, durable application sessions, account-wide logout, password recovery, account-affinity fences, optional persisted onboarding, and truthful post-deletion provider receipts already exist. They are **not new-feature recommendations**.

Two source-confirmed seams merit correction: email linking does not recheck the initiating session inside the mapping transaction, and ordinary native logout waits for push unregistration before closing credential admission. A separate conditional reliability risk concerns deletion responses lost after the irreversible local commit. No production exposure, provider activation, native-device behavior, signing readiness, or newly discovered CI/recovery defect is asserted.

## Scope and method

Read-only source review traced account allocation → provider verification → immutable local mapping → durable session issuance → client confirmation/cache admission, plus onboarding persistence and destructive account-deletion/receipt continuation. Reviewed the countermeasures and relevant tests before forming findings. Age-business-policy judgments belong to the safety reviewer: this report records existing age admission/affinity gates without assessing the policy or proposing ways around them.

### Reviewed implementation paths

- Admission and server authority: `server/db.ts:58–185`; `server/_core/context.ts`; `server/_core/trpc.ts`; `server/routers.ts:35–136`.
- Sessions and cookies: `server/_core/sdk.ts`; `server/_core/application-sessions.ts`; `server/_core/security-order.ts`; `server/_core/cookies.ts`; `server/_core/oauth.ts:80–270,382–579`.
- Email and Google: `server/_core/email-auth.ts`; `email-auth-input.ts`; `email-auth-provider.ts`; `email-identity.ts`; `google-auth.ts`; `google-identity.ts`; `google-provider.ts`.
- Client continuity: `lib/_core/auth.ts`; `lib/credential-admission.ts`; `lib/email-auth-client.ts`; `lib/google-auth-client.ts`; `lib/google-auth-fence.ts`; `hooks/native-login-transition.ts`; `hooks/use-email-auth-recovery.ts`; `hooks/circles-provider/use-circles-{session,actor-boundary,auth-gate,logout,account-actions}.ts`; `components/circles-provider/circles-provider-view.tsx`; `components/email-auth-form.tsx`.
- Account UI and deletion: `app/account/{email,confirmed,reset,security,erasure}.tsx`; `components/account-data-controls.tsx`; `components/account-deletion-continuation.tsx`; `lib/erasure-receipt-handoff.ts`; `lib/profile-session-storage.ts`; `server/account-router.ts`; `server/account-service.ts`; `server/account-live-deletion.ts`; `server/provider-erasure.ts`; `drizzle/auth-lifecycle-schema.ts`. Followed `server/live-stream-ending.ts` to confirm deletion post-commit cleanup countermeasures; checked `components/profile-screen.tsx:531–563` for sign-out UI behavior. Export internals were read as account context, not a whole export/media audit.
- Onboarding: `app/onboarding.tsx` (wizard operations, current-account screen gate and navigation/control references); `server/onboarding-router.ts`; `server/onboarding-service.ts`; `hooks/server/use-onboarding-wizard-data.ts`; `components/onboarding-entry.tsx`; `components/onboarding-navigation.tsx`.

### Reviewed test evidence

Read test bodies in `tests/email-auth-actor-binding.test.ts`, `tests/email-identity-link.test.ts:350–540`, `tests/client-session-transition.test.ts`, `tests/onboarding-backend.test.ts:191–422`, `tests/onboarding-target-authority.test.ts`, `tests/auth-lifecycle-pg.test.ts:185–365`, `tests/ui-profile-account.render.test.tsx:233–365`, and `tests/push-unregister.test.ts`. Also inspected test inventories for Google proof/client fencing, OAuth/native handoffs, onboarding navigation, and email recovery; inventory inspection is not fresh test execution.

## Existing strengths

1. **Provider proof is not local account authority by itself.** Password grants are followed by a confirmed `/user` identity check (`server/_core/email-auth-provider.ts:259–323`); email subject bindings are immutable and conflicting same-email accounts require explicit connection rather than automatic merging (`server/_core/email-identity.ts:259–345,354–403`). The existing continuity test connects an original numeric actor, logs out, and signs back in as that same actor (`tests/email-identity-link.test.ts:376–425`).
2. **Admission is centralized and preserves returning users.** Account creation is serialized by email/openId locks and checks registrations before first insertion; existing identities remain able to sign in when registration closes (`server/db.ts:118–163`). Provider metadata does not supply a role to the email/Google creation paths (`server/_core/email-identity.ts:299–304`; `server/_core/google-identity.ts:87–92`). Existing age-refusal carry-forward occurs at allocation; its business policy is outside this review.
3. **Sessions are durably revocable and fail closed.** Random session identifiers are fingerprinted, rows exist before a token is returned, JWT algorithm/app identity and optional numeric actor bindings are checked, and a missing/erroring store cannot restore stateless admission (`server/_core/sdk.ts:343–505,618–650`). Database-ordered security generations reject late pre-revocation issuance even with wall-clock skew (`server/_core/application-sessions.ts:56–126,148–176`; reviewed test `tests/auth-lifecycle-pg.test.ts:189–229`). Infrastructure failure remains distinct from a guest state (`server/_core/context.ts:19–43`; `server/routers.ts:52–58`).
4. **Google already has substantial protocol and account safeguards.** S256 PKCE, nonce, issuer/audience/expiry/verified-email checks, exact same-origin HTTPS callback configuration, one-time server state, browser binding, and native device-bound tickets are implemented. Linking/deletion rechecks the initiating application session under transaction locks (`server/_core/google-provider.ts:24–154`; `server/_core/google-auth.ts:214–245,279–398`; `server/_core/google-identity.ts:20–73`). Native/client pending state and returned credentials are scoped to actor and credential generation (`lib/google-auth-client.ts:97–103,141–207,242–345`).
5. **Password updates use a durable security intent before irreversible provider I/O.** Pending intent denies existing/new sessions; the password operation revokes local sessions and push authority and reports success only after required durable steps (`server/_core/email-auth.ts:202–221,543–683`; `server/_core/security-order.ts:37–85`). The reviewed PG fixture test covers successful provider PUT followed by durable revocation failure, then safe reconciliation (`tests/auth-lifecycle-pg.test.ts:231–293`). This is retained test-source evidence, not a fresh PG execution.
6. **Client account replacement is fenced beyond the auth token.** Actor replacement detaches query/mutation state and waits for private-image cleanup before admission; keyed descendants cannot carry A's UI into B (`hooks/circles-provider/use-circles-actor-boundary.ts:46–109`; `components/circles-provider/circles-provider-view.tsx:98–104`). Logout recovery can preserve a logout-only proof rather than an application-capable JWT, with a durable admission barrier and truthful cleanup status (`lib/_core/auth.ts:50–158`; `lib/credential-admission.ts:78–82,258–320,406–419`).
7. **Onboarding is optional, private and non-publishing.** Saved interests and steps belong to the authenticated actor; recommendation reads do not materialize profiles, infer behavior, inspect private circles, auto-join, or post. Save/finish use a locked current row, preserve the first completion timestamp, and provide explicit reopen semantics (`server/onboarding-service.ts:71–193,252–358`). The wizard fences completions by actor/generation, checks current circle eligibility before opening an editable introduction, and preserves deep links instead of redirecting every route (`app/onboarding.tsx:431–681`; `components/onboarding-navigation.tsx:8–42`).
8. **Deletion distinguishes local erasure from upstream completion.** Provider subjects are captured before cascade; fresh Google deletion proof is checked against immutable subjects; jobs/receipts survive local-user deletion and return no subject/email in public progress (`server/account-service.ts:685–708,741–830`; `server/provider-erasure.ts:25–131`). Client continuation accepts only A or A's expected guest, retains a received receipt when storage/share fails, and must not purge B (`components/account-deletion-continuation.tsx:78–160`; `tests/ui-profile-account.render.test.tsx:242–362`).

## Material findings

### ACC-01 — Email connection can install a credential after its initiating session is revoked

**Severity:** High · **Classification:** source-confirmed defect · **Confidence:** High in source sequencing; stripped synthetic confirmation, not a real provider/HTTP/PostgreSQL exploit reproduction.

**Trigger:** A valid session begins `/api/auth/email/connect` for a verified, currently unlinked email/password identity. While the provider verification is in flight, that initiating session is revoked, or the account acknowledges logout-all. The original connection request remains connected and later completes provider verification. For the security-impact scenario, someone holding a stolen valid session controls the new provider credential and races the account owner's revocation; no anonymous or email-only linking is implied.

**Evidence and countermeasures traced:**

- The route authenticates the actor only once, before the provider request (`server/_core/email-auth.ts:436–462`). It then calls `linkToExistingUser(identity, actor.id)` before issuing the replacement session (`:460–473`).
- The mapping transaction serializes subject/user conflicts and locks the numeric actor, but receives no initiating-session fingerprint or captured security generation and checks neither active session nor security authority (`server/_core/email-identity.ts:354–403,413–427`). It commits independently of subsequent session issuance.
- The same actor/openId response guard (`server/_core/email-auth.ts:465–467`) prevents incorrect actor mapping, not revoked-session authority. Session creation rejects a pre-logout-all authentication order (`server/_core/application-sessions.ts:69–86`), but that happens **after the mapping has committed**. A later fresh password sign-in resolves the new durable binding (`server/_core/email-identity.ts:274–279`; `server/_core/email-auth.ts:341–360`).
- Google already implements the missing comparison: `assertGoogleActorProof` requires original unrevoked/unexpired session and current security authority under transaction locks (`server/_core/google-identity.ts:20–38,55–73`). Existing email conflict/idempotency/replaced-actor tests (`tests/email-identity-link.test.ts:450–520`) do not cover revocation during provider verification.
- Owned stripped-source check confirmed one initiating authentication call, provider completion after synthetic logout-all, a committed link, then rejection of the new session as superseded. The identity-store/network/security-generation adapters were synthetic; the real store's independent commit is established by the source above.

**Impact:** Revocation blocks old sessions and the immediate late token, but can still leave a newly installed login method that permits a later fresh authentication as the same account. This is a credential-lifecycle issue, not a claim that logout retrospectively cancels every in-flight ordinary write.

**Recommendation:** Carry the initiating durable session binding into email linking and revalidate it, along with account security authority, inside the same transaction immediately before inserting or accepting the binding. Preserve established lock order and immutable conflict behavior; reuse the Google proof pattern. Add a narrow real-PG regression for both single-session revocation and logout-all while provider proof is delayed, asserting **no mapping insertion**, not merely rejected token issuance.

### ACC-02 — Ordinary native sign-out yields before closing the admission barrier

**Severity:** Medium · **Classification:** source-confirmed defect · **Confidence:** High in callback ordering; no native-device reproduction.

**Trigger:** Ordinary iOS/Android sign-out (`serverAlreadyRevoked=false`) encounters delayed notification/installation lookup or push unregistration. During that wait, the account remains admitted and global logout-pending state has not started.

**Evidence and countermeasures traced:**

- `runLogout` invalidates text outboxes synchronously but awaits `unregisterForPushNotifications` **before** `beginIncompleteLogoutCredentialAdmission`, hiding login, or setting logout-pending (`hooks/circles-provider/use-circles-logout.ts:50–68`). Its comment claiming the admission barrier is the first logout operation is not the actual order.
- Push removal is deliberately bounded to 4,000 ms and returns false on failure; the caller discards that boolean (`lib/push-registration.ts:103–134`; `use-circles-logout.ts:59–63`). This bounds the ordinary delay but does not close admission while waiting. The underlying attempt is not cancelled by `Promise.race`.
- The global visible-user/auth-action fence depends on pending/admission/recovery state (`hooks/circles-provider/use-circles-session.ts:36–45`; `use-circles-auth-gate.ts:25–47`); those logout states have not yet changed. The profile sign-out button has no pending/disabled/single-flight gate of its own (`components/profile-screen.tsx:551–563`).
- The actual admission controller synchronously closes memory admission when invoked and removes credentials at final dispatch (`lib/_core/auth.ts:50–57`; `lib/credential-admission.ts:258–283,406–419`). Already-revoked deletion/password paths skip push removal and reach that barrier without this wait.
- Owned stripped check of the actual callback observed only `outboxes,push_wait` before resolving a deferred push attempt: no barrier or pending event. After settlement, both started and the callback completed. Existing push tests prove a timeout, not the surrounding hook's immediate fence (`tests/push-unregister.test.ts:64–77`).

**Impact:** A bounded period after a sign-out tap still permits ordinary authenticated work and repeated taps; on a handed-over/shared device it delays the expected private-data fence. This does not establish indefinite logout failure or actual private-content leakage.

**Recommendation:** Initiate a synchronous, single-flight logout fence before any await. Capture/prepare only the exact bounded push-unregister cleanup authority before the fence, or add a scoped cleanup-only path that does not reopen general authentication. Preserve best-effort push cleanup, native logout-only recovery proof, and truthful remote/local failures. Add a hook-level deferred-push test that checks guest/private-media/admission state immediately and prevents duplicate sign-out operations.

### ACC-03 — Lost deletion acknowledgement can strand the person's receipt

**Severity:** Medium · **Classification:** conditional risk · **Confidence:** High in source capability lifecycle; transport/process-loss scenario not reproduced.

**Trigger:** Local deletion commits, but the deletion response containing the receipt is lost or the client closes before receiving it. This differs from the already-covered storage/share failure **after a response is received**.

**Evidence and countermeasures traced:** `enqueueProviderErasure` generates the raw random receipt during the deletion transaction and stores only its fingerprint (`server/provider-erasure.ts:73–86`). The response exposes the receipt after deleting sessions/user state (`server/account-service.ts:704–708,741–775,792–830`). Client receipt capture/retention begins only after `await request()` resolves (`components/account-deletion-continuation.tsx:101–119`); an unacknowledged result propagates as a request error (`:144–145`). After account deletion, status/retry requires the raw receipt (`server/account-router.ts:22–34`), while delete itself still requires a live account (`:56–84`). The reviewed response/storage-failure tests (`tests/ui-profile-account.render.test.tsx:260–362`) establish received-response recovery, not a lost acknowledgement.

**Impact:** Durable upstream jobs are not lost and local deletion need not be repeated, but the person can be unable to independently check/save/retry the erasure receipt and may see an ambiguous request error. No resurrected-account, full-erasure false claim, or production incident is asserted.

**Recommendation:** Add a pre-commit, account-scoped prepared deletion capability that the client durably retains before executing the destructive mutation, with idempotent status reconciliation after lost acknowledgement. Keep raw capability out of logs/URLs/analytics, return minimal progress, and distinguish prepared/uncommitted from locally deleted. Existing receipt retention and actor-to-guest fencing should remain, not be weakened.

## Intentional limits and validation boundaries

- Native email reset/confirmation is currently a browser flow (`app/account/reset.tsx:94–100`; `hooks/use-email-auth-recovery.ts:42–53`). That is an intentional UX limit, not a broken existing native feature.
- Google upstream account deletion is explicitly represented as unavailable; Supabase erasure is leased, issuer/immutable-subject bound, and credential/configuration dependent (`server/provider-erasure.ts:83–85,150–191`). A Google account is not a Circles-owned credential record. Do not turn honest unavailable status or absent original private admin/provider/cron material into a new code defect.
- Existing logout revokes request-presented sessions; logout-all is a separate implemented action. Neither is advertised here as retroactive cancellation of all in-flight requests.
- Fresh checks did not use a real provider, PostgreSQL cluster, MCP/browser, production API/DB, credentials, native SecureStore, device, or signing/hosting environment. Actual provider delivery/redirect behavior, app-switch/cold-start recovery, multi-device and multi-instance operation remain external validation boundaries. Historical 5 December strict-suite/export/RN-Web outcomes are retained prior evidence supplied in audit context, **not rerun or claimed fresh**. Historical pre-step CI failures and known recovery gates are not new account bugs.

## Specific enhancement recommendations

### 1. Recognize and selectively end my sessions

**Current baseline:** Durable bounded sessions and current-session/account-wide sign-out exist; the security page does not present a session inventory or per-other-session revoke action (`server/_core/application-sessions.ts:89–176`; `server/routers.ts:108–131`; `app/account/security.tsx:148–208`).

**New delta / user benefit:** Add an own-account, paginated session list with current-session marker, issued/expiry timestamps and optional user-assigned device label, plus revoke-one-other-session. This lets a person remove a lost/shared device without disrupting every trusted device. Do not label an inferred user-agent/IP as a verified device.

**Effort:** M engineering judgment. **Dependencies:** additive minimal session metadata/DTO, actor-bound list/revoke routes, current-session identification, transactional session authorization, native/web UI and revocation tests.

**Privacy/account/age safeguards:** Never return token/session fingerprints or another account's sessions. Avoid precise location/IP retention. Bind actions to fresh own-account authority, confirm destructive actions, and preserve access for pre-onboarding/refused accounts without granting age-space access.

**Proposed success metric:** In synthetic and controlled multi-device acceptance tests, every selected session is denied on its next protected request while unselected sessions remain valid; zero cross-account inventory/revocation results. Separately measure user task completion for locating and removing a test lost-device session; establish a baseline before setting a product target.

### 2. Receipt-safe deletion with resumable acknowledgement

**Current baseline:** Fresh deletion proof, transactional local erasure, durable provider jobs, a minimal status capability, one-time actor-to-guest handoff and post-response fallback already exist (`server/account-service.ts:545–830`; `server/provider-erasure.ts:73–131`; `components/account-deletion-continuation.tsx:78–160`).

**New delta / user benefit:** Prepare and durably save an account-bound deletion transaction capability before the final destructive request; execute idempotently and let the same capability reconcile whether local deletion committed after interruption. This closes ACC-03 without making people repeat an irreversible action or sign in again just to track it. A receipt download alone is not the new feature—it already exists.

**Effort:** M. **Dependencies:** additive prepared-operation state/expiry, transaction-safe execute/status contract, secure/tab-scoped client persistence, existing proof/receipt UI, transport-loss and process-restart drills.

**Privacy/account/age safeguards:** Capability cannot itself authenticate, export data, alter DOB, bypass review/retention holds, or erase an unproved account. Apply fresh account/proof checks at final execution; disclose only minimal status after deletion. Do not place bearer capabilities in navigation URLs, telemetry, email-address lookup, or replacement-account UI. Expire abandoned preparations and minimize retained identifiers.

**Proposed success metric:** For a defined interruption matrix before/after commit and before/after response delivery, 100% of committed synthetic deletions reconcile to the same receipt and 0 uncommitted preparations report local deletion; retries never produce a second destructive operation or leak A's receipt to B.

### 3. Native-friendly email recovery return

**Current baseline:** Native users can request recovery, but reset links are completed in the browser; confirmation never adopts a provider fragment as a Circles session (`app/account/reset.tsx:94–100`; `app/account/confirmed.tsx:23–30`; `hooks/use-email-auth-recovery.ts:42–53`). Google already has a secure device-bound browser/native handoff pattern (`server/_core/google-auth.ts:250–398`; `lib/google-auth-client.ts:242–313`).

**New delta / user benefit:** After browser confirmation/reset completion, offer an explicit “Return to Circles” continuation that carries only a short-lived, one-time, device/flow-bound non-authenticating result; show the correct success/new-password sign-in state in the initiating app. Where verified app links are available, use them, with a truthful browser fallback. Do not put a provider reset token or reusable application credential in a custom-scheme URL.

**Effort:** L. **Dependencies:** configured provider redirect origins, verified app/universal links, server continuation store and exact callback validation, native pending-flow storage/cancellation, browser/native cold-start and real-provider validation.

**Privacy/account/age safeguards:** Explicit opt-in return, actor/generation checks, no automatic account replacement/linking, no auto-login from confirmation, no age-gate bypass. Continue revoking sessions on password updates; retain only non-secret result state after secure purge. A's old recovery completion must not purge or navigate B.

**Proposed success metric:** Across a documented warm/cold-start, expired/replayed-link and A-to-B replacement matrix, all valid initiating returns reach the intended non-secret result state, all expired/replayed/mismatched returns are denied, and 0 raw credentials appear in URLs/logs. Measure browser-to-app recovery task completion in an authorized usability study, without assuming a current conversion rate.

## Fresh executed checks and outcomes

1. Read-only inventory/search commands (`git ls-files`, `wc -l`, targeted `rg`) identified entrypoints/tests and missing competing countermeasures. These are source inspection, not test-suite passes.
2. Initial direct execution of `<audit-workspace>/run-isolated-check.sh accounts node …` failed with **exit 126, permission denied** before running the check. The wrapper was not chmodded or changed.
3. Successfully ran:

   ```text
   bash <audit-workspace>/run-isolated-check.sh accounts env NODE_PATH=<repository>/node_modules node <audit-workspace>/checks/accounts/narrow-seams.cjs
   ```

   **Exit 0.** The script extracts/transpiles the actual named source functions and substitutes finite in-memory provider/store/hook adapters. Email check: one actor authentication; simulated logout-all before provider completion; link committed before superseded session rejection. Logout check: admission barrier and pending state both absent while push is deferred; both start after release and callback finishes. Parser/origin/provider/session-store/React adapters are stripped/synthetic, so this is narrow sequencing evidence, not full integration or device validation. No HTTP listeners, DB clusters or network/provider calls were created.

4. Final `git status --porcelain; git rev-parse HEAD` returned a clean source and the exact frozen SHA. Owned process check found no running narrow-check process. Only the owned `checks/accounts` script/cache was written besides this report; shared source/node_modules were unchanged. No whole suite, build, CI dispatch, source edits, commits, pushes or provider operations ran.

## Citations

All substantive claims above are tied to repository-relative file/line evidence at the frozen commit. No outside information was needed, so no external search or citation was added. Proposed success metrics are acceptance criteria to establish, not observed product metrics or timelines.

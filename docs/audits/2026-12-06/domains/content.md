# Publishing, Stories and media audit

**Reviewer ID:** `content`\
**Reviewed source:** `73be3283f19ed7d612faba5b982976bc9b42c1ce`, frozen `<repository>`\
**Review date:** 6 December 2026\
**Method:** read-only implementation/test tracing, two successful narrowly scoped credential-stripped checks. No source changes, provider/browser/MCP calls, authenticated sessions, production access, migrations, full-suite rerun or native-device exercise.

## Summary

Publishing and media have a substantial defensive baseline: immutable retry identities, transaction-bound membership and attachment checks, full raster normalization, bounded MP4 inspection, encrypted storage, current-reference authorization at response release, and reference-aware deletion. Stories are separate from Moments, have server-owned expiry and account-private watched status, and deliberately distinguish circulation expiry from physical erasure.

This review identified **one low-severity source-confirmed defect** (the profile API can attach an owned MP4 as an avatar), **two medium-severity conditional risks** (sensitive auxiliary metadata retained on original-video fallback; a played feed video remaining active while its card stays mounted offscreen), and **one low-severity validation gap** (an optional Stories HTTP test asserts that expiry removes physical references, contrary to current code). None is evidence of a production compromise or a fresh CI failure. The most useful new deltas are recoverable media drafts, authored media accessibility with reader-controlled Story progression, and an audience-impact review that explains the different rules for posts, Stories and discovery images.

## Reviewed scope and paths

The following are the principal paths actually inspected; references below are repository-relative and refer to the frozen commit.

- **Composer and publication:** `app/create.tsx` was located as the entry route; behavior was traced through `hooks/create/use-create-lifecycle.ts`, `use-create-focus.ts`, `use-create-guards.ts`, `use-create-media.ts`, `use-create-submit.ts`, `use-create-text-queue.ts`; `components/composer-pill.tsx`, `components/create/create-publish-actions.tsx`; `lib/post-publish-attempt.ts`/Story attempt behavior through its consumers and tests; `server/social-router-inputs.ts`, `social-router-posts.ts`, `social-posts.ts`, `social-write-receipts.ts`.
- **Posts, comments and reactions:** `server/social-comments.ts`, `server/social-core.ts`; `hooks/post-card/use-post-card-base.ts`, `use-post-card-comment-access.ts`, `use-post-card-interactions.ts`; `components/post-card.tsx`, `components/post-card/post-card-view.tsx`, `post-card-media.tsx`; `shared/social.ts`.
- **Stories:** `shared/stories.ts`, `server/stories-router.ts`, `stories-service.ts`, `story-media-references.ts`; `components/stories-viewer.tsx`, `stories-viewer-playback.tsx`, `stories-viewer-video.tsx`; `hooks/server/use-stories-viewer-data.ts`; original `operations/migrations/0033_circles_stories.sql` as historical base, not an assertion that its old URL prefix is the current successor contract.
- **Upload, encryption, transport and cleanup:** `shared/media.ts`, `server/social-router-uploads.ts`, `social-router-inputs.ts`, `video-validation.ts`, `social-core.ts`, `_core/storageProxy.ts`, `storage.ts`, `private-media-store.ts`, `media-upload-budget.ts`, `media-upload-attachments.ts`, `media-upload-reclamation.ts`, `media-deletion.ts`, `maintenance-scheduler.ts`, `post-video-posters.ts`; `lib/media.ts`, `media-cache.ts`, `video-compression.native.ts`, `recorded-video-files.native.ts`; `components/media-image.tsx`, `post-video.tsx`, `recorded-video-preview.tsx`.
- **Avatar, cover and audience changes:** `components/profile/profile-edit-modal.tsx`, `components/user-avatar.tsx`, `components/circles-ui.tsx`; `server/social-router-people.ts`, `social-profiles.ts`, `social-circles-membership.ts`, `social-circles-home.ts`, `social-circles-settings.ts`; `components/circle-screen/circle-owner-settings.tsx`, `circle-feed-tab.tsx`; `components/virtual-list.tsx`.
- **Tests read, not all freshly executed:** `tests/media-security.test.ts`, `media-context-boundary.test.ts`, `shared-media-deletion.test.ts`, `ui-profile-avatar.render.test.tsx`, `post-video.render.test.tsx`, `video-posters.test.ts`, `stories-media-references.test.ts`, `stories-composer-lifecycle.test.ts`, `stories-viewer.test.ts`; relevant ownership/cleanup cases in `tests/post-video-posters-real-postgres.test.ts` and audience/expiry/receipt cases in `e2e/stories.e2e.ts`. Assertion inventories for upload-claim/budget and publication-idempotency suites were inspected, not treated as executed proof.

## Existing strengths and end-to-end behavior

### 1. New publication and recovery are different operations

Posts bind the normalized text, media type, audience and optional poster into a publication hash; actor/kind/operation serialization precedes the publication transaction (`server/social-write-receipts.ts:30–49,74–98`). A new post rechecks age/platform permission, locks its circle parent, requires approved membership, validates owned media and claims uploads in the same transaction (`server/social-posts.ts:408–454,513–551`). A settled retry can return its receipt without rebuilding private content from the old payload; optional content projection rechecks current authority (`server/social-posts.ts:584–601`). Comments use the equivalent receipt/parent authorization model (`server/social-comments.ts:138–208,221–273`). This is stronger than a UI-only double-click prevention mechanism.

The composer freezes submitted attempts and blocks edits while uncertainty remains. Its post path reconciles before sending; success effects are fenced by initiating scope and credential generation (`hooks/create/use-create-submit.ts:90–128,173–220,274–300,329–353`). Changing audience/mode invalidates upload reuse and recording authority without silently transferring draft ownership (`hooks/create/use-create-media.ts:91–110,158–164`). Story tests explicitly exercise blur/refocus and stale completion fences (`tests/stories-composer-lifecycle.test.ts:49–256`).

### 2. Existing offline support is **text**, not a proposed new feature

The durable outbox already models post/comment/message text, rejects undeclared payload properties, and declares its storage boundary rather than pretending memory is durable (`lib/text-outbox.ts:8–38,143–166`). The composer queues only an owned text Moment, rejects selected media, and clears the composer only after storage acknowledgement (`hooks/create/use-create-text-queue.ts:35–77`). Messaging outbox behavior belongs to the messaging reviewer; this review only checked the publishing baseline needed to avoid recommending it again.

### 3. Validated content is encrypted before storage admission

Upload MIME declarations are allowlisted. Raster bytes are fully decoded, constrained, rotated and freshly re-encoded without source metadata; MP4s are inspected by a detached, resource/time-bounded parser worker rather than accepted on a file signature (`server/social-router-inputs.ts:127–153,220–323`; `server/video-validation.ts:230–295,308–410`). Explicit recorder uploads additionally enforce the selected 30/60-second contract (`server/social-router-uploads.ts:72–96`). Posters have a separate raster-only, bounded-JPEG validator (`server/social-router-inputs.ts:349–374`).

AES-256-GCM frames have randomized IVs and authenticated tags; a dedicated media key is supported, with legacy session-key-derived decryption compatibility (`server/social-core.ts:87–183`). This is server-side encrypted storage, **not end-to-end encryption**: the API decrypts authorized responses. The upload reserves durable encrypted-object capacity before PUT, retains uncertain charges, then records metadata (`server/social-router-uploads.ts:110–169`; `server/media-upload-budget.ts:66–184`). No speculative quota defect is asserted here.

### 4. Media authorization is reference-aware, not URL possession

Only canonical server-shaped upload paths or explicit starter assets are attachable (`shared/media.ts:6–45,69–77`). Managed attachment authority locks the caller's upload row and refuses queued/completed deletion (`server/social-core.ts:600–643`). Raster-only cover and poster checks exist independently (`server/social-circles-home.ts:178–203`; `server/social-posts.ts:293–329`).

The media proxy refuses signed-out requests, checks uploader visibility and age space, discovers current exact references, and rechecks authorization immediately before enqueuing decrypted bytes (`server/_core/storageProxy.ts:414–499,538–665`). Private-circle paths hold compatible parent SHARE locks through that synchronous enqueue, not across provider I/O. Responses are `private, no-store` and `nosniff` (`server/_core/storageProxy.ts:71–79`). Native media token state is account/URI-scoped, and cache purge failure remains visible to the logout fence (`components/media-image.tsx:40–80`; `lib/media-cache.ts:9–52`).

### 5. Audience behavior and cleanup preserve the actual reference model

Post access follows the circle's **current** privacy; owner changes are serialized on the circle parent (`server/social-core.ts:243–246`; `server/social-circles-settings.ts:101–136`). A private-to-public change therefore widens access to its existing posts and their media, while circle Stories still require current approved membership even in public circles (`server/stories-service.ts:86–98,204–231`). A cover/avatar is a discovery reference for eligible signed-in viewers, not a private-circle content reference (`server/_core/storageProxy.ts:322–346,420–435`). A media object may have several independently authorizing surfaces; removing one cannot invalidate a remaining authorized reference.

Last-reference post deletion locks and removes claim authority before enqueueing physical deletion; it checks avatars/covers, circles, posts, messages, streams, Stories and posters (`server/social-posts.ts:773–809`; `server/media-upload-attachments.ts:8–47`). The deletion drain rechecks attachments and retires upload metadata before operator I/O (`server/media-deletion.ts:141–158,197–235`). Reclamation separately preserves sticky claims and only releases capacity after confirmed absence plus final reference checks (`server/media-upload-reclamation.ts:78–193`). Tests cover shared posters, last-reference cleanup and legacy queued jobs (`tests/shared-media-deletion.test.ts:109–179`; `tests/post-video-posters-real-postgres.test.ts:167–290`).

**Current source includes maintenance runners:** deletion and abandoned-upload reclamation are registered jobs (`server/maintenance-scheduler.ts:127–158`). Earlier `docs/cba06-media-lifecycle.md` language saying there is no schedule is historical, not a current missing-feature finding. A real provider delete implementation plus separate operator capability is still an intentional gate (`server/storage.ts:26–71`), not permission for this audit to call a provider. Safety-retention durations, purge policy and operational/admin material are owned by other reviewers.

### 6. Stories count loaded, visible time rather than fetches

Story reads filter active, visible items and lock candidate circle parents; guests do not receive Story identities/content through the service (`server/stories-service.ts:277–392`). Publication retries preserve original identity/expiry, including tombstones and membership-loss races (`server/stories-service.ts:481–637`). Watch insertion checks active visibility again at its write boundary and is first-write/idempotent (`server/stories-service.ts:640–693`).

Viewer account/author/generation keys, current-data checks, blur unmount, and background-resume authorization prevent stale content becoming authority (`components/stories-viewer.tsx:124–171,206–273`). Readiness plus layout and qualified foreground time gate watching (`components/stories-viewer-playback.tsx:125–213`). Story video has explicit focus/background/pause and release behavior; photo/video caching is disabled (`components/stories-viewer-video.tsx:65–107`; `components/stories-viewer-playback.tsx:491–540`). Captions are scrollable, and manual previous/next/pause controls already exist (`components/stories-viewer-playback.tsx:612–615,674–711`); those must not be proposed as new.

## Material findings

### CONTENT-01 — Profile API does not enforce raster-only avatars

**Classification:** source defect. **Severity:** low. **Confidence:** high on accepted code path; no live request or decoder reproduction.

**Trigger:** an eligible account calls `social.updateProfile` directly with the canonical URL of its own valid MP4 upload, instead of using the shipped photo picker.

**Evidence:** `server/social-router-people.ts:147–168` accepts the general `optionalMediaUrl`. `server/social-profiles.ts:259–273` calls only `assertMediaOwnership`, writes the avatar and claims the returned upload. That common ownership helper returns the upload MIME but does not restrict it (`server/social-core.ts:600–643`). The actual avatar renders through the raster Image component (`components/circles-ui.tsx:233–241`). In contrast, circle covers enforce JPEG/PNG/WebP server-side (`server/social-circles-home.ts:178–203`).

**Countermeasures considered:** the current editor uses an image-only picker and explicitly rejects `video/mp4` (`components/profile/profile-edit-modal.tsx:100–117`); ownership, canonical URL and deletion checks remain intact. This is not another person's upload access, a normal-picker failure, or an arbitrary URL injection.

**Impact:** API-created avatar state incompatible with the intended renderer, typically producing initials/fallback rather than a usable photo, across surfaces using that profile. It also gives a video upload an avatar reference despite the product's photo-only contract.

**Recommendation:** add a reusable server-side raster avatar ownership assertion and apply it inside the profile transaction before update/claim. Add a direct service/route regression rejecting an owned MP4, accepting an owned normalized image, and preserving the previous avatar on rejection. Do not weaken the existing ownership/deletion checks.

### CONTENT-02 — Original-video fallback preserves sensitive auxiliary bytes if present

**Classification:** conditional risk. **Severity:** medium. **Confidence:** high on byte preservation; input metadata presence and real-device behavior unverified.

**Trigger:** a picked MP4 contains sensitive auxiliary metadata (for example location), and publication uses the original-file path: web, Expo Go, unavailable encoder, failed compression or an encode not selected for size savings.

**Evidence:** the native encoder requests `preserveMetadata: false`, but every unavailable/error path returns `null` (`lib/video-compression.native.ts:18–29,48–100`); the composer then reads/uploads the original (`hooks/create/use-create-media.ts:282–321`). MP4 validation returns the original buffer unchanged (`server/social-router-inputs.ts:257–260`), and decrypting the stored frame serves that same plaintext (`server/_core/storageProxy.ts:630–657`). `tests/video-posters.test.ts:122–133` confirms that fallback is intentional. Raster normalization is a countermeasure for **photos**, not original MP4s.

**Fresh check:** an otherwise valid synthetic MP4 with a `free` box containing a harmless marker passed validation; encryption/decryption preserved all bytes and the marker. This is not a real geolocation fixture and does not establish that ordinary device recordings contain location metadata.

**Impact:** authorized recipients who obtain the full media bytes can receive any sensitive ancillary data present in the original. Encryption at rest and circle membership do not remove it. No unauthorized download was reproduced.

**Recommendation:** define and test an upload metadata policy for MP4s, ideally authoritative bounded remux/sanitization that retains necessary orientation/audio/video metadata but removes location/device/user annotations. If that cannot safely run, give an explicit original-upload warning/choice rather than implying every video is sanitized. Test actual native/web export fixtures with synthetic metadata only; do not log real locations or raw user media.

### CONTENT-03 — Played feed videos have no visibility/focus pause policy

**Classification:** conditional risk. **Severity:** medium. **Confidence:** high on missing app-level pause policy; native/browser offscreen playback not reproduced.

**Trigger:** the member presses Play, then scrolls the card offscreen while it remains mounted, or leaves a retained screen without unmounting its card.

**Evidence:** `components/post-video.tsx:30–51,99–112` changes to a persistent player, enables looping and calls play; its only effect listens for errors, not focus, app state or visibility. `components/post-card/post-card-media.tsx:13–19` supplies no active/visible signal, and `components/post-card/post-card-view.tsx:127–130` always mounts that media. The circle feed maps all loaded posts (`components/circle-screen/circle-feed-tab.tsx:77–79`); Home's shared FlatList can retain nearby cells and exposes no viewability callback (`components/virtual-list.tsx:7–17,55–75`).

**Countermeasures considered:** videos are correctly lazy until a deliberate play, have native controls and one explicit error retry; the hook releases players on unmount. Installed `expo-video/src/VideoPlayer.tsx:48–82` handles source updates, so an initially absent native token is **not** reported as a stuck-source bug. Story video and recorded preview already explicitly pause on blur/background (`components/stories-viewer-video.tsx:88–107`; `components/recorded-video-preview.tsx:36–43`). Those policies are not wired to feed clips.

**Impact:** a retained offscreen feed player can keep looping/audio-playing and consuming decoder resources after the member has moved on; actual battery/network consumption is not measured. This is a lifecycle consistency risk, not proof of unauthorized continued media access or of background OS behavior.

**Recommendation:** carry a viewport/focus activity signal to feed players, pause on inactivity and preserve position without automatically resuming audio. Prefer one deliberately playing feed clip at a time. Add mounted tests for offscreen/focus transitions and then observed iOS/Android/browser checks; preserve lazy initial download and never equate clipping a view with releasing a player.

### CONTENT-04 — Optional Stories HTTP test retains an obsolete expiry/reference expectation

**Classification:** validation gap. **Severity:** low. **Confidence:** high on source contradiction; optional HTTP suite not freshly run.

**Trigger:** the `e2e/stories.e2e.ts` expiry case reaches its physical-reference assertion after changing only Story timestamps.

**Evidence:** `e2e/stories.e2e.ts:137–142` merely updates creation/expiry times, leaving the row and `media` intact; `e2e/stories.e2e.ts:455` expects `hasStoryMediaAttachment` to be false. Current implementation deliberately searches retained rows regardless of expiry/deletion (`server/story-media-references.ts:48–74`). The current narrow unit test expects physical reference evidence to remain even when serving readiness is unavailable (`tests/stories-media-references.test.ts:63–78`), and those selected cases passed freshly.

**Impact:** the older optional test can reject the intended retention-safe implementation or encourage an unsafe fix equating circulation expiry with physical deletion. This does not establish a fresh hosted-CI failure, invalidate the retained 5 December strict-suite evidence, or indicate a production cleanup failure.

**Recommendation:** align the optional test with the current contract: expired retained row still blocks physical deletion; serving authorization expires; only a separately authorized purge removing the last physical reference permits deletion. Add an explicit transition assertion without changing safety retention policy. Engineering should include this test-alignment work in its scoped validation plan.

## Recommended new enhancements

These are proposed deltas, not implemented features, promised delivery dates or observed product metrics. S/M/L estimates are engineering judgments.

### 1. Recoverable **media** draft handoff — L

**User benefit:** recover a photo/video Moment or Story after an app restart or interrupted preparation without losing the caption/audience or accidentally publishing twice.

**Current baseline:** text Moments/comments already have a durable outbox. Media, reusable URLs and publication trackers live in composer state (`hooks/create/use-create-lifecycle.ts:64–82`); selected media cannot enter the text queue (`hooks/create/use-create-text-queue.ts:35–49`). Current in-screen ambiguous retries are already exact and must be preserved.

**Exact new delta:** an explicit Save media draft action copies only user-selected files into an account-owned protected draft store, persists caption/audience and operation state, restores after restart, and offers review/retry/discard. Persist managed upload identity after an acknowledged upload so a restored retry reconciles the same publication rather than uploading again. Start with restart recovery and whole-file retry, not a claim of chunk-resumable uploads or unattended background publishing. Story expiry starts only after publication, not when a draft is saved.

**Dependencies:** protected native file storage/key lifecycle and account-scoped browser storage strategy; durable draft manifest with crash-safe writes; existing publication receipts; authoritative upload-status/reuse checks if needed; coordinated retention/reclamation rules for unclaimed draft uploads; native release/device validation. Do not reuse SecureStore as a bulk-video store or write media into the text outbox.

**Privacy/age/account safeguards:** opt-in local retention, explicit expiry/discard, cleanup acknowledgement on logout/erasure, no A→B restoration, no private thumbnails on a signed-out screen, fresh age/membership checks before new publication, and receipt-only recovery after revocation. Persist no provider URLs/tokens. Never silently widen an unavailable circle to a global audience.

**Proposed measurable success:** in a predefined restart/network-loss test matrix, every acknowledged draft restores only to its owner, every committed publication is recovered with at most one post/Story identity, and every confirmed discard removes owned local files. For an optional privacy-preserving pilot, measure the proportion of interrupted media attempts successfully completed after explicit recovery, without collecting captions/media.

**Source refs:** `hooks/create/use-create-lifecycle.ts:64–82`; `hooks/create/use-create-text-queue.ts:35–77`; `hooks/create/use-create-submit.ts:90–128,230–272`; `lib/text-outbox.ts:23–38,143–166`; `server/media-upload-reclamation.ts:104–170`.

### 2. Authored media descriptions, timed captions and reader-controlled Story mode — L

**User benefit:** understand photos/videos without vision or sound, and read long Story text/captions at a comfortable pace.

**Current baseline:** media labels identify the author, photo Story labels may reuse the caption, captions scroll, and pause/previous/next already exist. Post/Story DTOs have one general text field but no separate image description or timed caption track (`shared/social.ts:27–45`; `shared/stories.ts:17–27`). Still Stories auto-progress after five seconds (`shared/stories.ts:7–9`).

**Exact new delta:** author-entered image description distinct from visible caption; author-uploaded/edited bounded timed caption cues for video; a persistent reader preference for manual Story advancement or longer reading duration. Rendering should expose a transcript and keyboard/screen-reader controls without duplicating decorative bylines. Do not describe existing static caption text or Pause as newly added functionality. Stage these as one accessible-media capability, with authored descriptions/manual progression first and timed video cues second.

**Dependencies:** additive shared DTO/private schema and exact recovery updates; caption-cue size/time/Unicode validation; playback rendering for feed and Stories; account-scoped preferences and localization; author/editor UX and moderation/export integration. Automated transcription would require a separately chosen provider/consent design; it is not necessary for the initial authored version.

**Privacy/age/account safeguards:** descriptions/cues inherit precisely the parent content audience, age space, blocks and takedowns; no discovery indexing or cross-circle caption search; no provider transfer by default; accessibility preferences must not expose another account's viewing behavior. Longer display/manual progression must not extend server expiry or fabricate watch success.

**Proposed measurable success:** an agreed VoiceOver/TalkBack/keyboard task set can identify the image subject and understand a captioned video without audio; long Story text can be read without forced advancement; tests preserve the same 750 ms actual-visible watch and exact expiry boundaries. Measure accessibility task completion, not dwell time.

**Source refs:** `shared/social.ts:27–45`; `shared/stories.ts:7–9,17–27`; `hooks/post-card/use-post-card-comment-access.ts:128–131`; `components/stories-viewer-playback.tsx:491–540,612–615,674–711`; `tests/stories-viewer.test.ts:191–197,200–273`.

### 3. Audience-impact review before publication or visibility widening — M

**User benefit:** understand who can see the actual content and images, especially when a private circle becomes public or an image is reused as an avatar/cover.

**Current baseline:** composer audience changes preserve the local draft but reset upload reuse; the server independently checks membership. Circle owners can change privacy with Save; that setting is labelled “Who can join” and only transfer/delete currently have a separate confirmation (`components/circle-screen/circle-owner-settings.tsx:109–113,178–186,263–281`). Posts follow current circle privacy, Stories remain approved-member-only, and avatars/covers authorize discovery media for eligible signed-in viewers.

**Exact new delta:** a concise review card describes the exact publication audience and image surface. For private→public circle changes, require an explicit content-visibility confirmation explaining that existing posts/post media widen, but circle Stories do not become public; covers are not confidential member content. If introducing server review receipts, bind them to actor, circle and current privacy/version and reject stale confirmations. Do not change existing read authorization or remove legitimate independent media references.

**Dependencies:** shared audience semantics/copy; a bounded owner-authorized impact preflight or version contract if confirmation is enforced server-side; owner/composer UI changes; tests for stale privacy changes, membership loss and immutable publication retries. Coordinate owner-settings ownership with the community reviewer.

**Privacy/age/account safeguards:** do not expose counts/content previews to outsiders; keep private-circle and Teen/Adult eligibility unchanged; no automatic publish/join or fallback to global scope; reviews must not display A's draft after account switch. Make clear that already received bytes cannot be recalled.

**Proposed measurable success:** in scenario-based usability testing, participants correctly distinguish post, circle Story and cover visibility; all privacy-widening mutations in an isolated test matrix require the matched fresh confirmation; cancellation leaves privacy and existing publication payloads unchanged. Do not invent a current misunderstanding rate.

**Source refs:** `hooks/create/use-create-media.ts:91–99`; `server/social-circles-settings.ts:101–136`; `server/stories-service.ts:86–98`; `server/_core/storageProxy.ts:322–346,420–435`; `components/circle-screen/circle-owner-settings.tsx:178–186,263–281`.

## Fresh checks and outcomes

All successful executions used the provided wrapper with owned ID `content`, pinned Node/tooling, cleared credentials and no live storage/database calls. Read-only `rg`/file inspections were also used. `git rev-parse HEAD` returned the frozen SHA; `git status --short --untracked-files=no` returned no changes.

1. **Wrapper invocation boundary:** direct execution of `<audit-workspace>/run-isolated-check.sh content ...` exited **126, permission denied** because the supplied wrapper is not executable. It was then invoked with `bash` without changing permissions. This is an audit-tool invocation issue, not an app defect.

2. **Auxiliary MP4 bytes through actual validation/crypto:** the following command completed exit 0 and returned `verifiedMime: video/mp4`, `validationPreservesAllBytes: true`, `encryptionRoundTripPreservesAuxiliaryMarker: true`, `realLocationData: false`, `providerCalls: 0`.

```sh
bash <audit-workspace>/run-isolated-check.sh content \
  node node_modules/tsx/dist/cli.mjs -e 'import { readFileSync } from "node:fs"; import { validateMediaUpload } from "./server/social-router-inputs.ts"; import { encryptSocialMedia, decryptSocialMedia } from "./server/social-core.ts"; (async () => { const original = readFileSync("tests/fixtures/sec27-valid-h264-aac.mp4"); const marker = Buffer.from("synthetic-private-location-marker"); const free = Buffer.alloc(8 + marker.length); free.writeUInt32BE(free.length); free.write("free", 4, "ascii"); marker.copy(free, 8); const input = Buffer.concat([original, free]); const verified = await validateMediaUpload(input, "video/mp4"); const roundTrip = decryptSocialMedia(encryptSocialMedia(verified.bytes, "synthetic-content-check-key"), "synthetic-content-check-key"); if (!verified.bytes.equals(input) || !roundTrip.equals(input) || !roundTrip.includes(marker)) throw new Error("Marker changed"); console.log(JSON.stringify({verifiedMime: verified.mimeType, validationPreservesAllBytes: true, encryptionRoundTripPreservesAuxiliaryMarker: true, realLocationData: false, providerCalls: 0})); })();'
```

The parser worker terminated; no service/cluster, real geolocation data or provider object was created. This checks auxiliary byte preservation, not a real camera metadata schema or native playback.

3. **Selected existing countermeasure cases:**

```sh
bash <audit-workspace>/run-isolated-check.sh content \
  node <pinned-pnpm-cli> exec vitest run \
  tests/video-posters.test.ts tests/stories-media-references.test.ts --project unit \
  -t 'falls back to the original file|does not make objects reclaimable|retains attachment evidence' \
  --maxWorkers 1 --reporter default
```

Exit 0: **2 test files passed; 4 selected cases passed, 15 excluded by the name filter**. These are unit/source/transport-double cases, not fresh HTTP/PostgreSQL/provider/native results. No full suite was run.

## Validation boundaries and citations

Retained 5 December whole-source validation in the shared context is historical evidence, not this review's execution. The current source's media deletion/reclamation scheduler and generalized recovery must not be mistaken for missing earlier features. Original private admin/provider/cron materials and historical pre-step CI failures remain known wider-audit boundaries, not new domain code bugs.

Real native camera permission, encoding, HEVC/H.264 decoding, posters, cache purge, gesture/accessibility behavior, background/focus transitions and authenticated media under network changes remain unobserved here. The existing device acceptance plan explicitly keeps those pending (`docs/phases-1-9-device-acceptance.md:3,23–31`). Provider-key installation and physical-deletion receipts were not verified; the absence of authorization to inspect them is not a defect.

No external research was needed. Findings and proposed deltas are grounded in repository source and the synthetic check; **external citations: none**. Source permalink root: `https://github.com/mattwms76/Circles/blob/73be3283f19ed7d612faba5b982976bc9b42c1ce/`.

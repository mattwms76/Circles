# Circles: design, accessibility, navigation and localization

**6 December 2026 · Read-only review for Matt**

The combined D0–D7 source has a strong, coherent baseline: accessible shared action states, guarded draft exits, truthful recovery and completion copy, compact content previews, account-specific consequential actions, and complete English/Spanish catalogs. Three narrow implementation findings remain in this review: web page-language metadata does not follow the selected language, a few presentation paths bypass localization, and the crash fallback uses a lower-contrast action than the shared controls. These are not a finding that the overall design should change. The established light-only coral/porcelain/sage style should remain.

## Scope and evidence limits

Reviewed detached commit `73be3283f19ed7d612faba5b982976bc9b42c1ce`, tree `2dc48225d1b2bfaa06f3c1691c2070e3eedea3eb`, under `<repository>`. The baseline and final read-only `git status --short` were clean. No source changes, Git mutations, provider/production/MCP/browser calls, services, database fixtures or full-suite execution occurred.

The user-provided 5 December outcome and manifest are retained historical evidence, not fresh execution. Their 160-record web matrix and 20-record supplement used synthetic actor/query/router/media/storage/transport hosts; they cannot certify the full authenticated hierarchy, physical native layouts or assistive-technology behavior. The historical 492-file/3,896-case strict pass and unsigned exports are similarly attributed only to that prior run. Known original admin/provider/cron lineage and historical pre-step CI failures are not new experience bugs.

This was a focused source pass through shared primitives and their consumers, D1–D6 presentation and lifecycle seams, root/tab navigation, deep-link consent, safe-area/adaptive layout, locale storage/catalogs and relevant regression tests. D0/D7 integration/history were reconciled against the supplied baseline and outcome, rather than rerun.

## Existing strengths

**Functional controls preserve the visual language.** `components/circles-ui.tsx:255–365,368–487,560–628` gives buttons and icon controls meaningful names, minimum hit geometry, disabled/busy semantics and visible web focus, while inputs combine caller focus handlers with a functional boundary. Decorative glyphs and duplicate avatars are intentionally hidden (`:45–65,201–252`). Shared action colors remain distinct from decorative coral (`lib/ui-accessibility.ts:14–63`; `theme.config.js:6–26`). The fresh four-file check passed the existing input focus, button state and contrast assertions; it was not a browser measurement.

**Feedback is generally truthful and nonblocking.** `components/status-message.tsx:26–72` and `lib/status-announcement.ts:38–112` route web/Android live-region feedback separately from deduplicated iOS announcements, without moving accessibility focus. This is a sound implementation pattern for notifying users about status without taking focus, the intent of W3C SC 4.1.3 [2]; actual platform announcement behavior still needs observation. Home distinguishes initial loading/error/empty from retained page failures, supplies retry actions and does not falsely label normal content as examples (`app/(tabs)/index.tsx:62–76,200–329`). Updates uses a neutral end marker and only fresh matching zero-unread authority for “all caught up” (`app/updates/index.tsx:183–198,445–463`).

**Navigation has meaningful recovery and web destination semantics.** The shell has a first-stop skip link and named main/navigation landmarks (`components/app-shell.tsx:140–188,486–523,639–652`). Destination helpers preserve modifiers, non-primary clicks and canceled events (`lib/app-navigation-state.ts:1–39`); the fresh RN Web SSR test serialized actual href anchors. Narrow pushed screens own a single back control and route-specific fallback instead of being stranded by a hidden tab bar (`components/app-shell.tsx:209–218,298–308`; `lib/app-navigation-state.ts:106–142`). Messages is intentionally not a visible bottom tab; visible web tabs use current-page links and native tabs retain selected semantics (`app/(tabs)/_layout.tsx:20–30,99–148,167–174`).

**Composer draft protection is already implemented.** `lib/design-d2-draft-ownership.ts:16–98` compares mounted draft state with initial values, offers Keep editing/Discard, integrates the frozen Expo Router `usePreventRemove` API, and avoids deleting media owned by an unsettled publication. `hooks/create/use-create-focus.ts:52–105` revokes operation authority on blur/background, not the mounted draft. The actual confirmation is in `components/create/create-screen-view.tsx:315–361`; its native/browser-unload behavior remains an acceptance gap, not missing source. The installed RN Web Modal also provides Escape handling and a focus trap/return mechanism; absence of an app-specific trap is not itself a defect (`node_modules/react-native-web/dist/exports/Modal/ModalContent.js:26–42`, `ModalFocusTrap.js:62–122`).

**Conversation reading and editing are deliberately controlled.** `components/chat-screen/chat-thread.tsx:68–118,131–162,246–295` uses one anchor policy for arrivals, history and media/reflow growth, with an intentional New messages/Jump to latest control. The multiline editor uses newline submission behavior, bounded height and internal scrolling, while status text distinguishes preparation/sending from unconfirmed delivery (`components/chat-screen/chat-composer-area.tsx:15–18,120–135,160–205`). Requests expose a named sender-profile action without accepting or exposing message text (`components/message-requests.tsx:17–20,82–114`).

**Content is compact without losing access.** Discover’s overview limit is four people, not a reduction of full People pagination (`lib/design-d4-content-preview.ts:4–7`; `app/(tabs)/discover.tsx` and `tests/design-d4-feed-discover.render.test.tsx` were inspected for the overview/full-collection distinction). Captions compare real clamped/unclamped geometry, hide measurement probes from accessibility, and expose a named reversible expanded state (`components/post-card/post-card-action-bar.tsx:259–335`). Circle Home refuses stale/error private content before showing welcome/rules/pins (`components/circle-home-panel.tsx:68–104`); compact prompt previews only derive from ordinary authorized same-circle posts (`lib/design-d4-content-preview.ts:27–41`). Private/pending/approved circle action names are distinct (`:17–24`).

**Account and age safeguards coexist with usable forms.** Direct birthdate entry preserves invalid/overlong paste rather than turning it into a different birthday, previews the calendar date in the active locale with UTC fixed, and announces validation (`lib/design-d5-birthdate-entry.ts:22–100`; `components/age-gate.tsx:158–241`). Profile settings are explicitly collapsed rather than a default wall of low-frequency controls (`components/profile-screen.tsx:446–565`). Deletion proof is selected from fresh account-specific capability, not guessed, and Cancel clears sensitive proof (`components/account-data-controls.tsx:53–76,125–147,200–244`). Approved-member removal names the target handle/ID and rechecks captured authority after confirmation; pending decline is a separate action (`hooks/circle-screen/use-circle-manage.ts:84–113,166–224`; `tests/design-d6-member-confirmation.render.test.tsx:123–205`). Appeal notes preserve over-limit Unicode drafts and use shared code-point counts (`components/moderation-workspace/moderation-decision-panel.tsx:69,113–178`; `tests/design-d6-appeal-activity.render.test.tsx:254–380`).

**Localization and adaptive foundations are substantially complete.** English and Spanish have structural and semantic completion gates; incomplete future languages cannot silently auto-select (`lib/i18n/locales.ts:17–29,58–97`). Locale changes rerender in place rather than remounting drafts/navigation (`app/_layout.tsx:61–65`; `lib/i18n/use-locale.ts:5–8`). Native writes/reset are serialized and late hydration is fenced; picker persistence failures are visible (`lib/i18n/index.ts:86–140`; `locale-storage.native.ts:14–26`; `components/profile/language-picker.tsx:24–40,79–84`). The fresh persistence/preference tests exercised these behaviors. Shell width is measured after side insets, compact tab captions account for font scale, and major editors are scrollable/keyboard avoiding (`lib/app-shell-layout.ts:13–33`; `app/(tabs)/_layout.tsx:21–30,116–146`; `components/profile/profile-edit-modal.tsx:186–220`). The decorative live pulse defaults to no motion until preference is known and reacts to reduced-motion changes (`components/live-avatar-ring.tsx:39–93`).

## Material findings

### EXP-01 — Web document language remains English when Spanish is selected

**Medium · source-confirmed defect · high confidence for the single-page source path.** Trigger: select or restore Spanish on a web build, including the configured single-document published build. Visible UI and titles change language, but the document’s programmatic default language does not.

`components/screen-metadata.tsx:4–9` writes only a title. The locale-aware root rerenders the hierarchy but never changes document language (`app/_layout.tsx:61–65`); the only authored document-element mutation is theme styling (`lib/theme-provider.tsx:9–22`). There is no tracked `app/+html` or `public/index.html`, and the `web` config has no language override (`app.config.ts:140–144`). The installed CLI uses `exp.web?.lang ?? 'en'` and substitutes that into the default template (`node_modules/@expo/cli/build/src/start/server/webTemplate.js:52–63,72–84`; `node_modules/@expo/cli/static/template/index.html:2`). The fresh credential-free template check returned `defaultDocumentLanguage: "en"`. It did not load a hosted app or screen reader.

W3C SC 3.1.1 requires the default human language of each page to be programmatically determinable, so assistive technology can apply the correct pronunciation rules [1]. The concrete risk is Spanish interface text being announced using an English default; an actual mispronunciation was not observed. No native pronunciation conclusion follows from this web finding.

**Recommendation:** add a locale-subscribed, web-only document-language owner using the formatting/shipped locale and an appropriate initial static HTML language. Test English→Spanish→English, saved choice and first hydration, including routes outside AppShell. Do not remount navigation or change actor/age authority. Keep development pseudo-locale formatting English. Validate the resulting document and speech on the actual web build before declaring conformance.

### EXP-02 — Residual presentation paths bypass the active locale

**Low · reproduced synthetic defect for Updates; source-confirmed invitation date seam · high confidence.** Trigger: open an unread Update in Spanish, particularly a circle comment; or use a manually chosen locale different from the browser/device default when viewing an invitation’s expiry.

`app/updates/index.tsx:49–65` translates the outer accessible label but inserts a literal `"unread"` at `:58`. `lib/activity-ui.ts:234–241` inserts literal `In ${item.circleName}` for circle comments. That detail is also visible in the row (`app/updates/index.tsx:164–167`). The actual Spanish catalog has translated outer labels and other circle-context copy (`lib/i18n/catalog/es/activity.ts:96–103,109–125`); it cannot translate these uncatalogued fragments. The existing English assertion explicitly expects both (`tests/activity.test.ts:141–161`), while the JSX copy guard only checks rendered literal expressions, not every helper-generated string (`tests/i18n-hardcoded-copy-guard.test.ts:9–29`).

A fresh source-extracted invocation of the actual label function, actual Spanish `t()` and actual `activityCopy()` with synthetic data produced:

> Abrir novedad: Ari comentó tu momento. — In Writers — hace 3 minutos — unread

`Writers` is intentionally user-authored and should remain unchanged; `In` and `unread` are product copy. The date paths similarly call `toLocaleString()` without `getFormattingLocale()` (`app/invite/[token].tsx:212–214`; `components/circle-screen/circle-invites-manager.tsx:198–202`), unlike scheduling (`lib/stream-schedule-options.ts:82,99,114`). This does not change expiry authority, but the chosen language is not consistently honored for its presentation.

**Recommendation:** catalog the two fixed Updates fragments and pass the existing formatting locale to both invitation expiry formatters. Add Spanish accessible-name and visible-detail assertions, bidirectional locale-change tests and an app-locale-versus-device-locale date test. Keep names, tokens, stored IDs and absolute expiry values untouched. This is a bounded consistency repair, not evidence that the Spanish catalog is generally incomplete.

### EXP-03 — Crash-recovery action bypasses accessible shared colors

**Medium · source-confirmed defect with deterministic color reproduction · high confidence for default-size web text.** Trigger: a render/lifecycle failure reaches the actual `DefaultFallback`, including the router’s root error boundary (`components/root-error-boundary.tsx:9–16`).

The fallback’s enabled Try again action is a raw Pressable, with `C.coral` background and `C.onInk` foreground at font size 15/weight 600 (`components/error-boundary.tsx:79–88,116–126`). The frozen token values are `#ED604A` and `#FFFFFF` (`theme.config.js:15,23`). A fresh call to the repository’s contrast function returned **3.295184568765779:1**, versus **6.610046624663527:1** for the existing shared `actionText`/`action` pairing. The ordinary shared Button already uses the latter (`lib/ui-accessibility.ts:48–51`). Existing root tests verify rendering and retry, not contrast (`tests/root-error-boundary.render.test.tsx:30–54`). No authored fallback override was found.

At default web text size, this enabled label is neither a logo nor large/inactive text. W3C SC 1.4.3 specifies 4.5:1 for normal text, with different requirements/exemptions for large, inactive or decorative content [3]. The source combination falls short and can make the sole recovery action harder to read for low-vision users. This is a calculation from actual tokens, not a fresh rendered-device contrast certification.

**Recommendation:** use the already-established `action`/`actionText` pair in the low-dependency raw fallback, preserving coral for branding/decorative uses and preserving light-only appearance. Add a targeted contrast assertion for this exceptional recovery surface and observe default, focused and pressed states on web. Avoid requiring the full heavy shared component graph to render the last-resort fallback.

### EXP-04 — Physical native and assistive acceptance remains unverified

**Medium · validation gap, not a newly discovered code defect.** Trigger: release or claim accessibility/native readiness based only on source, synthetic components or unsigned JS exports.

The source has relevant countermeasures, but this review cannot observe VoiceOver/TalkBack names, grouped message actions, actual modal focus/isolation, hardware back/gesture prevention, iOS/Android keyboard coverage, secure storage/media cleanup, safe areas or enlarged system text. The supplied outcome explicitly leaves these open (`<audit-environment>/upload/Circles-design-implementation-outcome.md:66–87`); the combined source retains that distinction (`TODO.md:897,917,926`). Synthetic mocks cannot certify native or assistive conformance.

**Recommendation:** retain these release acceptance gates and run a bounded real-account/device matrix covering age entry, login, composer keep/discard and pending publication, chat attachment/multiline editing, profile/circle editing and consequential dialogs. Include Spanish, maximum system text, screen-reader navigation, safe-area/keyboard geometry and actual back gestures. Record failures by device/route/account state rather than weakening account/age guards to obtain a pass.

## Specific enhancements beyond the current baseline

### 1. Author-provided photo descriptions

**Benefit:** members using screen readers can understand what a photo conveys, rather than only its media type and author.

**Current baseline:** feed photo/video names identify type and author (`hooks/post-card/use-post-card-comment-access.ts:128–131`), chat photos use a generic attachment label (`components/chat-screen/chat-thread.tsx:436–447`), and ordinary Post/Story DTOs have text/media fields but no separate alternative-description field (`shared/social.ts:27–44`; `shared/stories.ts:17–27,50–57`). Captions already exist; this recommendation is not to add captions again.

**Exact new delta:** start with an optional, bounded author-written photo-description field in the Moment/Story composer, editable before publication and exposed with the authorized image. Keep ordinary caption and alternative description separate. Supply guidance for meaningful descriptions and a clearly named “Add photo description” action; do not claim a generated description is authoritative.

**Effort:** M, an engineering judgment. Dependencies: additive private schema/DTO/service validation, existing publication receipt and draft ownership, image accessible-name integration, bilingual copy, moderation/export/deletion handling and native/web tests.

**Privacy/age/account safeguards:** descriptions have exactly the same visibility and lifetime as the associated media, never go into public discovery/push previews, and disappear when access is denied. Preserve teen/adult/private-circle controls. Do not send photos to an external description service; apply existing author/account affinity to editing and late completion.

**Proposed success metric:** scripted acceptance demonstrates correct full-description access for every described authorized photo and zero leakage for denied/foreign-account photos. In an opt-in usability study, measure successful photo-understanding tasks against the existing generic-label baseline; no current adoption or improvement percentage is asserted.

### 2. Remembered manual-paced Stories reading

**Benefit:** members who need more time for text, captions or assistive reading do not have to pause each new story quickly.

**Current baseline:** Previous/Pause/Next already exist (`components/stories-viewer-playback.tsx:674–695`). Playback starts unpaused and can auto-advance after its qualified duration (`:83,101–111,148–190,203`; `shared/stories.ts:7–9`). Reduced-motion handling already exists for the decorative live ring; this is a separate pacing preference, not a proposal to add Pause or reduce-motion support again.

**Exact new delta:** add a remembered “Advance stories manually” presentation preference. Under it, text/photo stories do not timer-advance; completed videos remain until explicit Next, expiry or an authority change. Keep the current explicit playback controls and truthful view acknowledgements. Do not treat mere focus or an unviewed story as watched.

**Effort:** M. Dependencies: a small serialized preference store, viewer/clock/expiry and foreground integration, bilingual accessible controls and source/device regressions.

**Privacy/age/account safeguards:** store only pacing preference, not viewed-story bodies or IDs. Clear content and bound viewer state on account/route replacement; preserve authoritative expiry and removal. Never extend a private story’s lifetime or bypass its audience. Respect paused/background visibility accounting rather than inflating watches.

**Proposed success metric:** zero automatic Next transitions in manual mode across timer, video-ended, background and resumed fixture cases; opt-in assistive-user tasks measure caption completion without forced return navigation. Those are proposed acceptance measures, not current product metrics.

### 3. Consistent unsaved-change review for profile and Circle Home editors

**Benefit:** members and hosts can leave low-frequency editors without accidentally losing substantial text or an uploaded avatar change.

**Current baseline:** the composer already has explicit dirty-draft Keep editing/Discard (`lib/design-d2-draft-ownership.ts:16–98`). Profile edits have account/session/revision ownership and guarded saves, but Close directly retires the editor (`components/profile-screen.tsx:567–595`; `lib/profile-editor-ownership.ts:7–36`). Circle Home preserves draft state across refresh but its Cancel directly calls the supplied close callback (`components/circle-home-panel.tsx:223–252,493–508`). Current Close/Cancel semantics are not classified here as a bug.

**Exact new delta:** extend a consistent mounted-draft leave confirmation and compact “Review changes” summary to profile name/handle/bio/avatar and Circle Home welcome/rules. Offer Keep editing and explicit Discard when changed; pristine close remains immediate. Do not silently autosave or reverse an already-confirmed independent pin operation.

**Effort:** M. Dependencies: existing profile revision/account ownership, circle editor authority/draft lifecycle, owned avatar reclamation, shared modal naming/focus behavior, localized comparison labels and pending/ambiguous-save tests.

**Privacy/age/account safeguards:** retain drafts only in the existing mounted account scope; do not persist passwords, deletion proof or private text across accounts. Authority loss must still close/clear protected drafts according to existing rules. Block ordinary discard while an immutable save/publication owns media; reclaim only unclaimed owned uploads. Do not offer unsafe restoration after role loss.

**Proposed success metric:** every supported dirty close/back/cancel path either preserves exact draft values under Keep editing or discards only after explicit confirmation; zero old-account draft adoption and zero extra writes on Cancel in the acceptance matrix. An opt-in usability task can measure accidental-loss incidents against current explicit-close behavior.

## Fresh checks and actual outcomes

Only the following executable checks were run. Read-only `read`, `rg`, `find`, `nl` and `git rev-parse/status` inspection supplied the file evidence above; failed probes of nonexistent dependency paths were corrected to the installed hoisted paths and are not app failures.

1. Direct invocation of `<audit-workspace>/run-isolated-check.sh experience ...` returned **126 / Permission denied** before any test execution. The wrapper was not modified.
2. The unchanged wrapper invoked through Bash passed **4 files / 31 tests**, no test failures or skips:

```sh
bash <audit-workspace>/run-isolated-check.sh experience \
  node <pinned-pnpm-cli> exec vitest run \
  tests/i18n-persistence.test.ts tests/i18n-preference.test.ts \
  tests/design-d1-navigation.test.tsx tests/design-d1-shared-state.render.test.tsx \
  --maxWorkers=1 --no-file-parallelism --cache=false --configLoader=native --reporter=default
```

It emitted the expected React test renderer deprecation notices. Its Node22/pnpm9 tooling, stripped environment and owned cache were supplied by the audit wrapper. RN Web SSR and host tests are not browser/device results.

3. The following inline `tsx` check extracted the actual activity label function from frozen source, used real `t()`/`activityCopy()`, a synthetic item and an explicitly synthetic relative-time formatter; it also generated only the installed CLI’s default HTML template with an explicit non-secret config. It exited 0 and returned the English fragments and document-language `en` shown above:

```sh
bash <audit-workspace>/run-isolated-check.sh experience \
  node <pinned-pnpm-cli> exec tsx -e '
const fs=require("node:fs"), ts=require("typescript");
const i18n=require("./lib/i18n"), {activityCopy}=require("./lib/activity-ui");
const source=fs.readFileSync("app/updates/index.tsx","utf8");
const start=source.indexOf("const ACTIVITY_LABEL_PART_MAX");
const end=source.indexOf("export function ActivityRow(");
const js=ts.transpileModule(source.slice(start,end).replace("export function activityRowLabels","function activityRowLabels"),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
i18n.setLocale("es");
const labels=new Function("t","ago","activityCopy",js+"; return activityRowLabels;")(i18n.t,()=>"hace 3 minutos",activityCopy)({id:55,kind:"comment_on_your_post",createdAt:"2026-10-26T12:00:00Z",readAt:null,available:true,actorName:"Ari",circleName:"Writers"});
console.log(JSON.stringify({synthetic:true,locale:i18n.getLocale(),labels,untranslatedSuffix:labels.open.endsWith("unread")},null,2));
const {createTemplateHtmlFromExpoConfigAsync}=require("./node_modules/@expo/cli/build/src/start/server/webTemplate.js");
createTemplateHtmlFromExpoConfigAsync(process.cwd(),{scripts:[],exp:{name:"Circles",slug:"circles",web:{output:"single"}}}).then(html=>console.log(JSON.stringify({synthetic:true,defaultDocumentLanguage:html.match(/<html[^>]*lang="([^\"]+)"/)[1]})));
'
```

4. The deterministic frozen-palette check exited 0 and produced the two ratios recorded in EXP-03:

```sh
bash <audit-workspace>/run-isolated-check.sh experience \
  node <pinned-pnpm-cli> exec tsx -e '
const {contrastRatio}=require("./lib/ui-accessibility");
const {CIRCLES_PALETTES}=require("./lib/circles-palette");
const p=CIRCLES_PALETTES.light;
console.log(JSON.stringify({synthetic:true,fallbackButton:contrastRatio(p.onInk,p.coral),commonButton:contrastRatio(p.actionText,p.action)},null,2));
'
```

Final `git status --short` returned no paths. All `experience` HOME/TMP/cache/Vitest cache subdirectories were removed. No owned services or PostgreSQL clusters were created, and no jobs remain to stop.

## Reviewed source and test paths

The concrete evidence paths above are the reviewed implementation inventory, supplemented by `components/action-menu.tsx`, `components/screen-metadata.tsx`, `components/root-error-boundary.tsx`, `components/error-boundary.tsx`, `components/create/create-screen-view.tsx`, `hooks/create/use-create-composer.ts`, `hooks/create/use-create-focus.ts`, `components/profile/profile-edit-modal.tsx`, `components/live/scheduled-streams-panel.tsx`, `components/circles-provider/circles-login-modal.tsx`, `components/search-shortcut.tsx`, `lib/search-shortcut.ts`, `lib/invite-intent.ts`, `app/+native-intent.tsx`, `app/invite/[token].tsx`, `server/_core/app-links.mjs`, `lib/i18n/locale-storage.ts`, `lib/i18n/locale-storage.native.ts`, `lib/i18n/locales.ts`, `lib/i18n/index.ts`, `lib/i18n/use-locale.ts`, `lib/i18n/catalog/es/activity.ts`, `shared/locale.ts`, `shared/social.ts`, `shared/stories.ts`, `docs/translations.md`, `app.config.ts` and `scripts/build-published-web.sh`.

Tests read, not freshly executed unless listed above: `tests/accessibility-coverage.test.ts`, `tests/design-d7-web-layout.render.test.tsx`, `tests/design-d6-member-confirmation.render.test.tsx`, `tests/design-d6-appeal-activity.render.test.tsx`, `tests/design-d7-catalog-integration.test.ts`, `tests/design-o7-account-onboarding-layout.test.ts`, `tests/i18n-hardcoded-copy-guard.test.ts`, `tests/activity.test.ts` and `tests/root-error-boundary.render.test.tsx`. Source inspection also traced the D2 route-prevention tests and D4 Discover/caption response coverage; these were not rerun.

Frozen source can be located by the [reviewed commit](https://github.com/mattwms76/Circles/commit/73be3283f19ed7d612faba5b982976bc9b42c1ce). Repository-relative line ranges above refer to that commit. Dependency references explicitly identify installed read-only framework code; they are countermeasure/template evidence, not newly authored app source.

## References

Official sources were searched and opened on 6 December 2026. [1] supports the programmatic page-language requirement and correct speech rules. [2] supports the status-without-focus pattern and the need to avoid excessively chatty feedback. [3] supports the minimum contrast threshold and its large/inactive/decorative exceptions. None of these citations is a certification that Circles meets WCAG or native assistive conformance.

[1]: https://www.w3.org/WAI/WCAG22/Understanding/language-of-page.html "W3C Understanding SC 3.1.1 Language of Page"
[2]: https://www.w3.org/WAI/WCAG22/Understanding/status-messages.html "W3C Understanding SC 4.1.3 Status Messages"
[3]: https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html "W3C Understanding SC 1.4.3 Contrast Minimum"

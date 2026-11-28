# Circles — visual design audit

**11 November 2026 · Read-only · Expo / React Native web evidence**

**Source:** the Preview workspace, commit `0c5a39e` (clean, confirmed with read-only Git inspection). The owner reports GitHub branch `the previous platform/email-auth-v1`, commit `0783db4`, has the same tree; this consolidation did not fetch or verify that mirror. No app source, service, production database, account or provider was changed. All findings are open recommendations, not approved repairs.

## 1. Executive summary

Circles has a recognizable, coherent warm-paper design with consistent system typography, rounded cards and generous action targets. Its main weaknesses are responsive composition and semantic token reuse, not a wholesale lack of styling. This consolidation reduces **89 reviewer observations to 45 canonical mechanisms: 4 P1, 27 P2 and 14 P3**. P1 means meaningful content or an action is lost; P2 means significant readability, density or responsive quality; P3 means nonblocking polish. One P2 includes a conditional native safe-area risk; two findings contain source-only native recorder subcases, clearly labelled below.

| Severity | Canonical findings | Meaning |
| --- | --- | --- |
| P1 | 4 | Fix before declaring responsive readiness. |
| P2 | 27 | Repair in the next design batch. |
| P3 | 14 | Polish after functional geometry and tokens. |

### The five problems to address first

1. **DS-01 — Short desktop windows lose the Share a moment action.** The left rail has no scrolling path, so scrolling the feed cannot recover it.
2. **DS-02 — Long PostCard author names are cut off.** The shared name item escapes its available column and the card hides the overflow.
3. **DS-03 — Chat loses the beginning or ending of long messages.** A constrained outer wrapper does not constrain the inner bubble.
4. **DS-04 — Send is partly offscreen at 320px.** The input retains its intrinsic minimum width instead of shrinking.
5. **DS-06 — App-wide dark preference has no visual effect.** Identical dark/light configuration and static C colors keep the interface light. Theme Lab’s explicitly local dark preview is a separate, working feature.

The metrics do not establish widespread accidental overlap. Most reported intersections are intentional avatar badges, image labels, inherited target children or horizontally scrollable strips. The compact live player has one confirmed surface collision, but its text remains readable and it is P2. Normal bottom captures generally retain content clearance; the short-wide unscrollable rail and compact chat composer are the important exceptions. No accidental editorial font-family mixing was confirmed.

## 2. App-wide typography and spacing

### Measurement basis and font families

The primary evidence contains **452 PNG entries from 190 primary route/state/viewport scenes**: 190 full-page images, 131 visible companions and 131 bottom companions, covering 22 route files. The tables below sum each primary metric JSON once, not its companions. Counts are **DOM element observations across repeated scenes**, including present offscreen content; they are not unique style declarations, unique components or user-frequency estimates. Source-literal counts are a separate lexical scan of 54 app/components TSX files, including unmounted/native branches; dynamic expressions, imported styles and classes are not counted as literals.

| Computed first-family | Primary DOM observations | Interpretation |
| --- | --- | --- |
| -apple-system | 5198 | Normal RN-web system stack; 5,198 observations. |
| ionicons | 2158 | Intentional icon font; exclude from body-copy size judgments. |
| monospace | 66 | Intentional Theme Lab hexadecimal token values. |
| ui-sans-serif | 3 | Three LiveMedia HTML status observations; a system-sans fallback, not a new brand font. |

Normal computed copy uses `-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif`. `global.css:1-16` adds no custom font; `tailwind.config.js:27-31` extends colors only. Theme Lab deliberately uses `Platform.select({ ios: "Menlo", default: "monospace" })` at `app/dev/theme-lab.tsx:411-413`. Computed stacks do not identify the actual operating-system glyph fallback or certify native font shaping. The three ui-sans-serif observations occur in the signed-in live-session HTML media status, not ordinary feed typography.

### Full computed font-size inventory

These histograms do not cross-tabulate every size with family. The 10px and 11px samples are conclusively icon glyphs from the saved flagged-family data; 7px samples are the raw LIVE label; 18.36px is a deliberately scaled avatar initial. The full mixed inventory is provided rather than pretending it is a copy-only census. **Off-scale** below means outside the proposed role scale, not automatically defective.

| Computed size (px) | DOM observations | On proposed role scale? | Notes |
| --- | --- | --- | --- |
| 7 | 51 | **Off-scale** | LIVE word-label; genuine microtype |
| 10 | 5 | **Off-scale** | Icon glyph only in flagged samples |
| 11 | 114 | **Off-scale** | Icon glyph only in flagged samples |
| 12 | 2657 | Yes | Mixed copy/icon observation; classify by component. |
| 13 | 377 | **Off-scale** | Mixed copy/icon observation; classify by component. |
| 14 | 1365 | Yes | Mixed copy/icon observation; classify by component. |
| 15 | 160 | **Off-scale** | Mixed copy/icon observation; classify by component. |
| 16 | 56 | Yes | Mixed copy/icon observation; classify by component. |
| 17 | 46 | **Off-scale** | Mixed copy/icon observation; classify by component. |
| 18 | 328 | Yes | Mixed copy/icon observation; classify by component. |
| 18.36 | 3 | **Off-scale** | Avatar initial =54×0.34; intentional fractional sizing |
| 19 | 111 | **Off-scale** | Legacy Empty/section title |
| 20 | 415 | Yes | Mixed copy/icon observation; classify by component. |
| 21 | 114 | **Off-scale** | Mixed copy/icon observation; classify by component. |
| 22 | 798 | **Off-scale** | Mixed copy/icon observation; classify by component. |
| 23 | 199 | **Off-scale** | Mixed copy/icon observation; classify by component. |
| 25 | 23 | **Off-scale** | Account title |
| 27 | 35 | **Off-scale** | Mixed copy/icon observation; classify by component. |
| 28 | 70 | Yes | Mixed copy/icon observation; classify by component. |
| 29 | 106 | **Off-scale** | s.title page/profile headline |
| 30 | 18 | **Off-scale** | Mixed copy/icon observation; classify by component. |
| 31 | 12 | **Off-scale** | Home-specific title |
| 32 | 178 | Yes | Mixed copy/icon observation; classify by component. |
| 34 | 178 | **Off-scale** | Wordmark period; decorative |
| 40 | 6 | **Off-scale** | Icon-size observation; inspect role before changing |

The saved flag cross-checks identify **51 observations at 7px**, **5 at 10px and 114 at 11px (icons)**, and **3 at 18.36px (initials)**. The shared T minimum means source declarations of 9–11px ordinary copy usually render at 12px. A 10px source callsite alone is therefore not evidence of 10px body copy.

### Source font-size literals, separately counted

The complete literal set is below. It is not additive to the rendered counts.

| Source literal px | TSX occurrences | Source literal px | TSX occurrences |
| --- | --- | --- | --- |
| 7 | 1 | 9 | 4 |
| 10 | 16 | 11 | 11 |
| 12 | 99 | 13 | 35 |
| 14 | 61 | 15 | 11 |
| 16 | 7 | 17 | 9 |
| 18 | 9 | 19 | 13 |
| 20 | 6 | 21 | 1 |
| 23 | 2 | 25 | 3 |
| 28 | 1 | 29 | 1 |
| 31 | 1 | 32 | 1 |
| 34 | 1 |  |  |

### Weights and line heights

| Computed weight | DOM observations | Intended role |
| --- | --- | --- |
| 400 | 4036 | Body/default and icon glyphs. |
| 500 | 384 | Unselected desktop navigation. |
| 600 | 641 | Pills and semibold controls. |
| 700 | 1566 | Names, section titles and actions. |
| 800 | 798 | Display/page titles and brand. |

| Computed line-height | DOM observations |
| --- | --- |
| normal | 2158 |
| 10px | 51 |
| 17px | 424 |
| 18px | 962 |
| 19px | 123 |
| 20px | 198 |
| 21px | 2559 |
| 22px | 133 |
| 23px | 36 |
| 25px | 40 |
| 26px | 74 |
| 27px | 144 |
| 28px | 6 |
| 29px | 3 |
| 32px | 3 |
| 34px | 29 |
| 38px | 8 |
| 40px | 106 |
| 42px | 12 |
| 44px | 178 |
| 46px | 178 |

The full source-literal line-height inventory is: 10px ×1, 14px ×1, 15px ×2, 16px ×5, 17px ×3, 18px ×40, 19px ×16, 20px ×27, 21px ×33, 22px ×13, 23px ×3, 24px ×1, 25px ×1, 26px ×1, 28px ×1, 34px ×1, 36px ×1, 40px ×1. Source literal font weights are 600 ×18, 700 ×102, 800 ×20; computed 400/500 also arise from defaults and dynamic selections.

`components/circles-ui.tsx:51-61` sets `fontSize = max(12, requested or14)` and `lineHeight = max(requested or21, ceil(size×1.35))`. As a result, the declared `s.title` 29/36 at lines544-548 renders **29/40**, the Wordmark’s 32/40 renders **32/44**, its 34px period renders at least46px, and a 12px label without explicit leading gets21px. This safety floor is useful, but a universal21px default is not a role scale. It makes sidebar title and metadata both12/21 and creates tall, weakly differentiated rows. Heading adds semantics only (`:66-72`); it does not establish visual size. The comment timestamp also inherits a name’s bold weight when nested. Keep accessibility floors while making roles explicit.

### Proposed concrete type scale

Use a shared `TYPE` role map exported beside Circles UI and make T/Heading accept a role. Preserve native font scaling. NativeWind consumers should map to the same values rather than inventing an unrelated second scale. The proposed names are **new tokens**, not claims that these roles already exist.

| Role | Size / weight / line-height | Existing mapping and migration |
| --- | --- | --- |
| Caption / timestamp | 12 /400 /18 | T metadata; text-xs with leading-[18px]. Explicitly replace9–11px ordinary copy callsites. |
| Eyebrow / field label | 12 /700 /18 | s.eyebrow and Input label; text-xs font-bold leading-[18px]. Keep tracking only for true uppercase labels. |
| Body / useful form helper | 14 /400 /21 | T default, feed/chat body, required password helper; text-sm leading-[21px]. |
| Action / tab label | 14 /700 (tab600) /21 | Button title; meaningful Mark read actions. Compact Pill may intentionally retain12/18, target44 remains unchanged. |
| Input / emphasized setting text | 16 /400 (label700) /24 | Input uses16/22 today; text-base leading-6. Setting labels16/22 remain an explicit compact exception if needed. |
| Card / subsection title | 18 /700 /25 | Heading role for Discover Live and compact section titles; text-lg leading-[25px]. |
| Section / dialog subheading | 20 /700 /28 | Current17/19/20px section headings consolidate where their role matches; text-xl leading-7. |
| Dialog / compact task title | 24 /800 /33 | Account25px and populated Messages task title; text-2xl leading-[33px]. |
| Page / profile headline | 28 /800 /38 | s.title29/40 and Home31/42 consolidate; text-[28px] leading-[38px]. Keep long names visible. |
| Brand only | 32 /800 /44; compact24/33 | Wordmark distinct from content scale. Decorative period may be26/36 compact; do not globally shrink text or targets. |
| Tiny live avatar status | No word below40px avatar; larger label10/800/12 | Intentional status exception, not body-copy tier; readable adjacent hero status preferred. |

Adopt a small weight vocabulary:400 body,600 compact selection labels,700 actions/sections,800 only display/brand. Do not mass-replace icon sizes, avatar initials or Theme Lab monospace values. Preserve 12px as the ordinary-copy floor and explicit line-height >=1.35× for shared T; change oversized whitespace through layout and roles, not reduced font scaling.

### Spacing, gutters, insets and component rhythm

`lib/app-shell-layout.ts:11-30` already owns the strongest layout contract: available width subtracts left/right insets; wide starts at900; main gutter is16 at<=360,20 on phones/tablets and30 wide; header gutter is32 wide; sidebar appears only above1130. The centered shell cap is1270 and main content cap760 (`components/app-shell.tsx:277-284,425-430`). Create uses620, account forms440/480, profile editor420 and Theme Lab960. These are intentional reading measures, not competing margin bugs.

| Existing source value | Role / location | Assessment |
| --- | --- | --- |
| 16 /20 /30; wide header32 | app-shell-layout.ts:18-24 | Keep as named responsive gutter tokens; wide30 is an explicit compatibility exception. |
| top /left /right insets | app-shell-layout.ts:26-30 | Shell applies actual safe-area values once; physical-device proof remains open. |
| max(32,bottom+16) | app-shell.tsx:427 | Main bottom clearance; retain rather than normalizing to a fixed32. |
| max(24,bottom+16) | app-shell.tsx:295 | Rail bottom inset exists, but rail still needs height recovery scrolling. |
| PostCard padding15; marginBottom20 | post-card.tsx:561-562 | Normalize inner padding to16; parent owns external gaps in embedded contexts. |
| CircleCard padding19 /gap10 /marginBottom18 | circle-card.tsx:136,188 | Prefer padding20, internal12 and list gap20 when touching this composition. |
| Circle Home block padding20 /gap16 | circle-home-panel.tsx:116-165 | Good semantic group and section rhythm to preserve. |
| Circle intro vertical24 /gap13 | circle/[id].tsx:697 | Compact variant16/12 is more task-focused; not a reason to clip content. |
| Messages hero gap19 /list top22 /row vertical19 | messages.tsx:73,137,238 | Populated task variant can use12/12/16; guest/empty welcome remains separate. |
| Moderation section16 /gap12 /queue gap10 | moderation-workspace.tsx:1082 and case styles | Section values are sound; embedded feed margin is the actual double-spacing defect. |
| Button horizontal18 /vertical13 /gap8 | circles-ui.tsx:243-248 | Keep>=48px minimum; standardize to horizontal20/vertical12 only with font/height validation. |
| Pill15/9, gap6; IconButton padding8 | circles-ui.tsx:307,358-368 | Keep44px minima and intrinsic label width; do not force tabs to fit by shrinking targets. |
| Input padding14 /label gap7 | circles-ui.tsx:425,443-451 | Map to16 /8 with budget tests; control border must be semantic, independent of decorative spacing. |
| Chat composer14 /gap8 /bubble13 /metadata gap5 | chat/[id].tsx:879,895-896,1016-1018 | Fix minWidth containment first; token migration cannot itself fix overflow. |
| Maintenance text18 /vertical10 | platform-maintenance-notice.tsx:25-26 | Unrelated gutter; align to16/20/32 and explicitly own insets. |

The complete literal **gap** inventory is: 2px ×5, 3px ×8, 4px ×5, 5px ×17, 6px ×15, 7px ×19, 8px ×44, 9px ×18, 10px ×45, 11px ×1, 12px ×51, 13px ×8, 14px ×9, 15px ×4, 16px ×17, 17px ×4, 18px ×12, 19px ×2, 20px ×2, 27px ×1. `rowGap:8` and `columnGap:16` each occur once as simple literals. The source **marginBottom** set is 5px ×1, 13px ×1, 15px ×3, 16px ×2, 17px ×1, 18px ×1, 19px ×2, 20px ×2, 21px ×1, 22px ×3. Full padding/inset histograms and references are in typography-spacing-metrics.json. DOM inset samples include column positions and horizontally scrolling rail extents; negative samples do not by themselves establish page overflow. Zero control padding samples often belong to inherited-pointer children, not actual touch targets.

| Proposed spacing token | Value | Current tokens / NativeWind mapping |
| --- | --- | --- |
| space.xs | 4 | Tiny icon/status separation; gap-1/p-1. |
| space.sm | 8 | Default inline gap and label separation; existing8; gap-2/p-2. |
| space.md | 12 | Copy/helper and compact group rhythm; existing12; gap-3/p-3. |
| space.lg | 16 | Compact gutters, standard card insets; existing shell16; gap-4/p-4. |
| space.xl | 20 | Normal phone gutters and external card gaps; existing shell20/PostCard20; gap-5/p-5. |
| space.2xl | 24 | Dialog breathing room; existing email/card24; gap-6/p-6. |
| space.3xl | 32 | Wide header and minimum bottom clearance; gap-8/p-8. |
| layout.wideGutter | 30 (retained) | Existing appShellLayout wide contract; named exception, not a new Tailwind default. |
| layout.microGap | 2 or6, only named variants | Badges, compact brand/actions; do not promote every legacy5/7/9px value into a token. |
| layout.safeBottom | max(base,inset+16) | Inset formula, not a scalar spacing token; one owner per surface. |

Root-cause repair is to centralize semantic roles and spacing ownership, then migrate a component only when its actual layout contract is understood. T’s floor and minHeight safeguards are not substitutes for a readable-width budget. Conversely, a clean token scale does not fix min-content overflow, absolute overlay collisions or an unscrollable rail. Preserve deliberate responsive gutter exceptions and media aspect ratios.

## 3. Prioritized canonical findings

Screen lists include all relevant shared-component consumers identified from source, not a claim that every listed state was re-rendered with the defect. The detailed evidence states distinguish direct screenshot confirmation from shared-source propagation.

| ID | Severity | Category | Title | Affected screens | Evidence |
| --- | --- | --- | --- | --- | --- |
| DS-01 | P1 | safe-area-fixed-chrome | Short-wide navigation rail hides Share a moment with no recovery scroll | Home, Discover, Circles, Messages, Own profile, Person profile, Circle Home, Chat, Live list, Live session, Moderation, Updates, Update detail, Update preferences, Account confirmation, Account email, Account reset, Account security, Onboarding | rendered-confirmed |
| DS-02 | P1 | truncation-wrapping | Unbroken PostCard author names escape their column and are clipped | Home, Discover, Circle Home, Own profile, Person profile, Moderation, Update detail | rendered-confirmed |
| DS-03 | P1 | truncation-wrapping | Unbroken message text escapes the bubble and loses its beginning or ending | Chat | rendered-confirmed |
| DS-04 | P1 | squashing | Compact chat input pushes Send beyond the viewport | Chat | rendered-confirmed |
| DS-05 | P2 | safe-area-fixed-chrome | Maintenance notice bypasses the shell frame and safe-area contract | Home, Discover, Circles, Messages, Own profile, Person profile, Circle Home, Chat, Create, Live list, Live session, Moderation, Updates, Update detail, Update preferences, Account confirmation, Account email, Account reset, Account security, Onboarding, OAuth callback, Theme Lab | rendered-confirmed spacing; conditional native safe-area risk |
| DS-06 | P2 | theme-consistency | The app resolves dark mode but still uses its light palette | Home, Discover, Circles, Messages, Own profile, Person profile, Circle Home, Chat, Create, Live list, Live session, Moderation, Updates, Update detail, Update preferences, Account confirmation, Account email, Account reset, Account security, Onboarding, OAuth callback | rendered-confirmed |
| DS-07 | P2 | safe-area-fixed-chrome | Compact signed-in masthead consumes two uneven rows | Home, Discover, Circles, Messages, Own profile, Person profile, Circle Home, Chat, Live list, Live session, Moderation, Updates, Update detail, Update preferences, Account confirmation, Account email, Account reset, Account security, Onboarding | rendered-confirmed |
| DS-08 | P2 | squashing | Copy/control rows lack a readable text-width budget | Home, Discover, Circles, Messages, Own profile, Person profile, Circle Home, Live list, Moderation, Updates, Update detail, Update preferences, Account confirmation, Live session, Account email, Onboarding | rendered-confirmed |
| DS-09 | P2 | other | Disabled primary buttons look stronger than enabled alternatives | Onboarding, Discover, Circles, Circle Home, Own profile, Person profile, Create, Live list, Live session, Moderation, Updates, Update detail, Update preferences, Account email, Account reset, Account security | rendered-confirmed |
| DS-10 | P2 | contrast | Decorative border token is also used for meaningful control boundaries | Create, Account email, Account reset, Account security, Onboarding, Discover, Circles, Messages, Chat, Own profile, Circle Home | rendered-confirmed |
| DS-11 | P2 | alignment | Long post author blocks vertically misalign the avatar and options control | Home, Discover, Circle Home, Own profile, Person profile, Moderation, Update detail | rendered-confirmed |
| DS-12 | P2 | text-size-hierarchy | Activity text and setting meaning are styled at caption scale | Updates, Update preferences, Circle Home | rendered-confirmed |
| DS-13 | P2 | responsive-wide | Full-width 16:9 covers dominate the wide directory | Circles, Discover | rendered-confirmed |
| DS-14 | P2 | truncation-wrapping | Long same-prefix circle names lose their distinguishing suffix | Circles, Discover | rendered-confirmed |
| DS-15 | P2 | margins-spacing | One processing/error state produces duplicate status panels | Live session, Create | rendered-confirmed live; source-confirmed native recorder subcase |
| DS-16 | P2 | margins-spacing | Embedded PostCard retains an external feed-list margin | Moderation, Circle Home | rendered-confirmed |
| DS-17 | P2 | squashing | A long first name expands a moment cell into a mostly empty half-screen | Home | rendered-confirmed |
| DS-18 | P2 | text-size-hierarchy | Mobile hero and intro push the actual Home content too far down | Circle Home | rendered-confirmed |
| DS-19 | P2 | responsive-wide | Circle section overflow hides destinations without a clear visual cue | Circle Home | rendered-confirmed |
| DS-20 | P2 | squashing | Long chat title turns fixed thread chrome into a large identity card | Chat | rendered-confirmed |
| DS-21 | P2 | margins-spacing | Large unread counts have no breathing room inside their badge | Messages | rendered-confirmed |
| DS-22 | P2 | text-size-hierarchy | Inbox hero spacing outweighs the actual conversation list on short phones | Messages | rendered-confirmed |
| DS-23 | P2 | alignment | Own-profile management stack displaces the avatar and identity | Own profile | rendered-confirmed |
| DS-24 | P2 | margins-spacing | Edit-profile dialog stretches almost full height with a large blank tail | Own profile | rendered-confirmed |
| DS-25 | P2 | responsive-wide | Desktop composer chrome ignores the form column gutters | Create | rendered-confirmed |
| DS-26 | P2 | margins-spacing | Native preview loses the recorder card's horizontal gutters | Create | source-confirmed |
| DS-27 | P2 | overlap | Compact player badge overlaps the centered status backplate | Live session | rendered-confirmed |
| DS-28 | P2 | squashing | Decision buttons become cramped two-line blocks on ordinary phones | Moderation | rendered-confirmed |
| DS-29 | P2 | responsive-wide | Desktop interest selection remains a tall phone-style list | Onboarding | rendered-confirmed |
| DS-30 | P2 | other | Account security loses the Profile rail selection used by email connection | Account security | rendered-confirmed |
| DS-31 | P2 | text-size-hierarchy | Live-card titles inherit body-size typography rather than card-title hierarchy | Discover | rendered-confirmed |
| DS-32 | P3 | contrast | Wide-rail copyright uses a faint legacy text color | Home, Discover, Circles, Messages, Own profile, Person profile, Circle Home, Chat, Live list, Live session, Moderation, Updates, Update detail, Update preferences, Account confirmation, Account email, Account reset, Account security, Onboarding | rendered-confirmed |
| DS-33 | P3 | text-size-hierarchy | LIVE avatar word-label is only 7px | Home, Discover, Circle Home, Messages, Chat, Own profile, Person profile, Live list, Live session, Moderation, Update detail | rendered-confirmed |
| DS-34 | P3 | font-family-weight | Comment timestamp inherits name weight and becomes an orphan line | Home, Discover, Circle Home, Own profile, Person profile, Moderation, Update detail | rendered-confirmed |
| DS-35 | P3 | text-size-hierarchy | Required password guidance is styled like fine-print disclosure | Account email, Account reset, Home | rendered-confirmed |
| DS-36 | P3 | alignment | Centered containers do not center their wrapped text | Home, Account email | rendered-confirmed |
| DS-37 | P3 | alignment | Member metadata sits at the top of the footer instead of beside the button label | Circles, Discover | rendered-confirmed |
| DS-38 | P3 | text-size-hierarchy | Web media guidance consumes space twice before the upload action | Create | rendered-confirmed |
| DS-39 | P3 | alignment | Received avatars align with timestamps rather than the bubble | Chat | rendered-confirmed |
| DS-40 | P3 | other | Unavailable video retains empty playback chrome | Live session | rendered-confirmed |
| DS-41 | P3 | text-size-hierarchy | The queue repeats the CIRCLE CARE eyebrow in two adjacent header levels | Moderation | rendered-confirmed |
| DS-42 | P3 | text-size-hierarchy | Large report counts lack grouping for fast queue scanning | Moderation | rendered-confirmed |
| DS-43 | P3 | text-size-hierarchy | Repeated category subtitles add a redundant second tier to interest rows | Onboarding | rendered-confirmed |
| DS-44 | P3 | text-size-hierarchy | Empty recommendations offer duplicate escape actions with competing emphasis | Onboarding | rendered-confirmed |
| DS-45 | P3 | responsive-wide | Normal confirmation unexpectedly switches to a three-column social layout | Account confirmation | rendered-confirmed |

## 4. Finding details

### DS-01 — Short-wide navigation rail hides Share a moment with no recovery scroll

**P1 · safe-area-fixed-chrome · rendered-confirmed · effort M**

**Affected screens:** Home, Discover, Circles, Messages, Own profile, Person profile, Circle Home, Chat, Live list, Live session, Moderation, Updates, Update detail, Update preferences, Account confirmation, Account email, Account reset, Account security, Onboarding. **Aliases:** `13-shared-chrome-type:SC-01`.

**What is wrong:** At both short-wide sizes, the rail ends visibly at Live now; Share a moment and the footer lie below the window. Scrolling the central feed/right sidebar to their bottoms does not recover the missing rail action. The rail itself has no scrolling path. At 1280x800 the action is visible, so this is height-dependent rather than a missing-button state.

**Expected:** Every primary rail destination and creation action remains reachable at wide but short browser/native windows.

**Where (source and values):**

- `components/app-shell.tsx:286-296` navigation rail is a View with width:226, paddingTop:30, paddingBottom:Math.max(24,insets.bottom+16), not a ScrollView
- `components/app-shell.tsx:301-397` seven navigation rows use gap:7 and paddingVertical:14
- `components/app-shell.tsx:399-405` Share a moment uses marginTop:29; footer uses marginTop:'auto', paddingTop:35
- `lib/app-shell-layout.ts:17` wide = availableWidth >= 900 (height is not considered)

**Sizes / states:** 900x568; 1280x568; other wide layouts with insufficient available height. fixture-signed-in normal; guest/signed-in AppShell routes at short wide heights. Shared propagation is source-backed; only the named screenshots establish rendered failure.

*(Screenshot not committed: Original evidence for DS-01: Short-wide navigation rail hides Share a moment with no recovery scroll)*

**Concrete fix:** Make the left rail a flex-constrained ScrollView (style width:226, flexShrink:0; contentContainerStyle retaining the inset-aware padding and flexGrow:1), or move its navigation/action content into an internal ScrollView with minHeight:0. Keep the footer in that recoverable scroll surface rather than forcing a non-scrollable minimum-height rail. Verify 900x568, 1280x568 and 1280x360.

**Acceptance:** Re-render the affected measured widths and long-data state; verify full text/control reachability, readable role typography and no new page/internal overflow. Keep target minima, account/async guards, safe-area ownership and accessible names. Do not mark native/source-only or production/provider gaps closed from web evidence.

### DS-02 — Unbroken PostCard author names escape their column and are clipped

**P1 · truncation-wrapping · rendered-confirmed · effort M**

**Affected screens:** Home, Discover, Circle Home, Own profile, Person profile, Moderation, Update detail. **Aliases:** `01-home-feed:HF-01`, `02-discover:DISC-03`, `04-circle-page:CIRCLE-01`.

**What is wrong:** At390px the unbroken stress author name remains about478 CSS px wide inside a roughly217px identity column and ends abruptly behind the card edge, with no ellipsis. Discovery Moments and Circle pinned/editor cards corroborate the same shared mechanism. Zero document overflow does not prevent lost content when an ancestor uses overflow:hidden. Spaced long names may wrap normally; that does not disprove the unbroken-token failure.

**Expected:** Primary copy and controls retain intentional, readable geometry; shared semantics stay consistent across all affected screens. An author identity must remain within its column, with deliberate wrapping or explicit, recognizable truncation rather than card-edge clipping.

**Where (source and values):**

- `components/post-card.tsx:561` card overflow:hidden and marginBottom20.
- `components/post-card.tsx:574-590` author Pressable flex1 without minWidth0; identity flex1/minWidth0; inner row flexWrap wrap; author T14/700 without item width/line bound.

**Sizes / states:** 390x844; 320x568 (source and stress path; initial card below viewport); 320x568. fixture-stress: long unbroken author name; fixture-stress; Moments; long unbroken author names; Stress Home with pinned post; Stress Home editor current/replacement PostCards. Shared propagation is source-backed; only the named screenshots establish rendered failure.

*(Screenshot not committed: Original evidence for DS-02: Unbroken PostCard author names escape their column and are clipped)*

**Concrete fix:** Constrain both the author Pressable and identity/name containers with minWidth: 0, maxWidth: '100%' and flexShrink: 1. Put the author on a full-width first line, with verification and time grouped below. Use two-line tail ellipsis only with a full accessible name; for web unbroken tokens use overflowWrap: 'anywhere'. Keep the options target 44px and test nested editor/moderation cards as well as feeds.

**Acceptance:** Re-render the affected measured widths and long-data state; verify full text/control reachability, readable role typography and no new page/internal overflow. Keep target minima, account/async guards, safe-area ownership and accessible names. Do not mark native/source-only or production/provider gaps closed from web evidence.

### DS-03 — Unbroken message text escapes the bubble and loses its beginning or ending

**P1 · truncation-wrapping · rendered-confirmed · effort M**

**Affected screens:** Chat. **Aliases:** `05-messages-chat:05-02`.

**What is wrong:** The incoming URL extends off the right edge; outgoing URLs expand leftwards outside the transcript and display only a tail. Mixed multiline copy is also cut off on the right. Metrics measure a received bubble at 1629.89 px wide despite its constrained outer wrapper; the 390 px document itself remains bounded because the internal ScrollView clips the overflow. This is real lost text, not intentional ellipsis.

**Expected:** All message text wraps inside its bubble's available width, including long URLs, without clipping or horizontal transcript scrolling.

**Where (source and values):**

- `app/chat/[id].tsx:874–880` bubble wrapper maxWidth: '80%', minWidth: 0
- `app/chat/[id].tsx:887–897` inner bubble padding: 13, gap: 9; no bounded width/flexShrink
- `app/chat/[id].tsx:932–938` message T fontSize: 14, lineHeight: 21, flexShrink: 1; no web overflowWrap policy

**Sizes / states:** 320×568; 390×844. fixture-stress unbroken URL; fixture-stress mixed multiline copy and URL; received and own messages. Shared propagation is source-backed; only the named screenshots establish rendered failure.

*(Screenshot not committed: Original evidence for DS-03: Unbroken message text escapes the bubble and loses its beginning or ending)*

**Concrete fix:** Bound the inner bubble to its parent with maxWidth: '100%' and flexShrink: 1, and give its Text a bounded width/maxWidth. On web apply overflowWrap: 'anywhere' (via a web-only style/class) so an unbroken URL contributes a shrinkable min-content size. Preserve natural native wrapping and verify native long-token behavior separately. Do not fix this by hiding overflow or truncating message text.

**Acceptance:** Re-render the affected measured widths and long-data state; verify full text/control reachability, readable role typography and no new page/internal overflow. Keep target minima, account/async guards, safe-area ownership and accessible names. Do not mark native/source-only or production/provider gaps closed from web evidence.

### DS-04 — Compact chat input pushes Send beyond the viewport

**P1 · squashing · rendered-confirmed · effort S**

**Affected screens:** Chat. **Aliases:** `05-messages-chat:05-01`.

**What is wrong:** The real 320 px visible capture cuts off the right side of Send. The focused fixture-only probe measures a 215 px input with computed minWidth: auto, followed by Send at x=289, right=333. Document scrollWidth is 333 at a 320 px viewport. This occurs even with an empty draft and an empty transcript, so it is not caused by message content.

**Expected:** Both 44 px buttons and the flexible input remain inside the viewport and the composer does not create horizontal page scrolling.

**Where (source and values):**

- `app/chat/[id].tsx:1016–1018` gap: 8, padding: 14
- `app/chat/[id].tsx:1042–1054` TextInput style: flex: 1, paddingHorizontal: 16, fontSize: 14, minHeight: 44; no minWidth: 0
- `app/chat/[id].tsx:1070–1071` send width: 44, height: 44
- `components/circles-ui.tsx:314` IconButton minWidth: 44, minHeight: 44

**Sizes / states:** 320×568. fixture-signed-in populated; fixture-stress long content; fixture-stress empty. Shared propagation is source-backed; only the named screenshots establish rendered failure.

*(Screenshot not committed: Original evidence for DS-04: Compact chat input pushes Send beyond the viewport)*

**Concrete fix:** Add minWidth: 0 to the chat TextInput style, retaining flex: 1. Keep the two buttons flexShrink: 0 at 44×44 and the 14 px container padding/8 px gaps. Recheck at 320 px with empty and long drafts; accept document scrollWidth <= clientWidth and Send.right <= 306 (the padded right edge).

**Acceptance:** Re-render the affected measured widths and long-data state; verify full text/control reachability, readable role typography and no new page/internal overflow. Keep target minima, account/async guards, safe-area ownership and accessible names. Do not mark native/source-only or production/provider gaps closed from web evidence.

### DS-05 — Maintenance notice bypasses the shell frame and safe-area contract

**P2 · safe-area-fixed-chrome · rendered-confirmed spacing; conditional native safe-area risk · effort M**

**Affected screens:** Home, Discover, Circles, Messages, Own profile, Person profile, Circle Home, Chat, Create, Live list, Live session, Moderation, Updates, Update detail, Update preferences, Account confirmation, Account email, Account reset, Account security, Onboarding, OAuth callback, Theme Lab. **Aliases:** `13-shared-chrome-type:SC-06`, `13-shared-chrome-type:SC-07`.

**What is wrong:** These are one shared token/pattern mechanism, with the following concrete applications.

| Application / original alias | Rendered or source observation |
| --- | --- |
| 13-shared-chrome-type:SC-06 | The wide maintenance headline starts at x18 while the shell brand starts around x37 and ordinary content uses the centered multi-column shell. At 320 it uses 18px rather than the shell's16px. As the window grows beyond the shell cap, the banner text stays pinned to the far left while the app centers. This introduces a visibly separate gutter system for global chrome. |
| 13-shared-chrome-type:SC-07 | The enabled notice is the first visual root sibling and has no safe-area wrapper or inset padding. AppShell applies safe-area padding only below it. With a nonzero top or lateral inset, notice copy can enter the unsafe region while the normal app header is safely padded farther down. The supplied zero-inset web captures establish placement, not a native clipping event. |

**Expected:** The first global notice follows the centered frame and has exactly one top/lateral safe-area owner. Native clipping is a conditional risk, not a rendered failure.

**Where (source and values):**

- `components/platform-maintenance-notice.tsx:25-26` fixed paddingHorizontal:18,paddingVertical:10 with no centered max-width text wrapper
- `components/app-shell.tsx:151-155` header width:'100%',maxWidth:1270,alignSelf:'center',paddingHorizontal:layout.headerGutter
- `lib/app-shell-layout.ts:18-24` shared content/header gutters:16/20/32
- `app/_layout.tsx:114` PlatformMaintenanceNotice renders before Stack and outside every AppShell frame
- `components/platform-maintenance-notice.tsx:21-30` raw View uses only fixed paddingHorizontal:18,paddingVertical:10 and does not read/use insets
- `components/app-shell.tsx:132-137` safe-area layout.framePadding belongs to the later AppShell frame
- `lib/app-shell-layout.ts:26-29` framePadding owns top/left/right insets

**Sizes / states:** 320x568; 1280x800; especially windows wider than the 1270px shell cap; native/notched portrait with nonzero top inset; asymmetric landscape with nonzero left/right inset; web host supplying nonzero safe-area insets. fixture-only maintenance enabled; maintenance enabled. Shared propagation is source-backed; only the named screenshots establish rendered failure.

**Evidence images:** Original 1, Original 2. Full screenshot references are preserved in `design-findings.json`.

**Concrete fix:** Give notice plus subsequent route chrome one explicit top/lateral inset owner. When the notice owns the top inset, do not duplicate it on the following shell. Put banner text in a centered maxWidth 1270 inner frame using appShellLayout.headerGutter (16/20/32), retaining the full-bleed background and 10px vertical padding. Verify synthetic nonzero insets and physical portrait/landscape before closing the native risk.

**Acceptance:** Re-render the affected measured widths and long-data state; verify full text/control reachability, readable role typography and no new page/internal overflow. Keep target minima, account/async guards, safe-area ownership and accessible names. Do not mark native/source-only or production/provider gaps closed from web evidence.

### DS-06 — The app resolves dark mode but still uses its light palette

**P2 · theme-consistency · rendered-confirmed · effort L**

**Affected screens:** Home, Discover, Circles, Messages, Own profile, Person profile, Circle Home, Chat, Create, Live list, Live session, Moderation, Updates, Update detail, Update preferences, Account confirmation, Account email, Account reset, Account security, Onboarding, OAuth callback. **Aliases:** `01-home-feed:HF-05`, `02-discover:DISC-05`, `03-circles-tab:C03-05`, `04-circle-page:CIRCLE-06`, `05-messages-chat:05-08`, `06-profiles:06-PRO-05`, `07-create:07-06`, `08-live:08-live-05`, `09-moderation:MOD-05`, `10-updates:UPD-06`, `11-account:ACC-06`, `12-onboarding:ONB-06`, `13-shared-chrome-type:SC-04`.

**What is wrong:** Hydrated dark captures across the app keep the warm-white canvas, white paper surfaces and dark ink. theme.config.js repeats the light values in every dark swatch, while C consumers bypass active-scheme lookup. This is absent dark presentation, not failed light-palette text contrast. Some other requested-dark captures did not hydrate and are excluded as dark proof. Theme Lab explicitly states that its palette controls are local and does paint a real selected dark preview.

**Expected:** Primary copy and controls retain intentional, readable geometry; shared semantics stay consistent across all affected screens. If dark mode is offered, Home chrome, cards, sheets and text should use a coherent dark semantic palette; otherwise the UI should not imply this preference is supported.

**Where (source and values):**

- `components/circles-ui.tsx:22-38` static C palette: bg #F9F8F5, paper #FFFFFF, ink #242825.
- `theme.config.js:3-11` every configured dark swatch equals light.
- `lib/theme-provider.tsx:33-40` applies resolved data-theme and variables; it does not transform static C consumers.
- `app/_layout.tsx:128` unconditional StatusBar style="dark".

**Sizes / states:** 390x844 dark preference; 390x844 dark; 390×844 dark; 390x844; all viewport sizes in an app dark scheme. guest dark; fixture-signed-in dark; comments dark; fixture-signed-in For you; fixture-empty For you; dark-provider; 390×844 dark synthetic signed-in directory; source applies to the route at all sizes. **Evidence:** rendered-confirmed: the supplemental metrics record requested and resolved theme as `dark`. **Component:** `components/circles-ui.tsx` (shared palette owner).; Dark-scheme non-member/member/owner Home; Guest Messages; Synthetic populated Messages; Synthetic populated chat; dark guest own-profile gate; dark synthetic own profile; dark synthetic person profile; guest Moment; synthetic signed-in Moment; synthetic signed-in Circle; synthetic signed-in Go live; Guest listing/session; Synthetic signed-in listing/session; Guest gate; Moderator queue; Owner queue; Open detail; Final detail; Self-review blocked; Unavailable moment; signed-in list; signed-in post detail; signed-in preferences; guest loading gates; Confirmation guest/signed-in; Email connection; Reset-token form; Unlinked security; Embedded sign-in/create/recovery; guest onboarding; interests; recommendations; introduction; completed setup; OAuth recovery; fixture-only system-dark Home; app-wide ThemeProvider dark scheme. Shared propagation is source-backed; only the named screenshots establish rendered failure.

*(Screenshot not committed: Original evidence for DS-06: The app resolves dark mode but still uses its light palette)*

**Concrete fix:** Introduce one active-scheme semantic palette shared by Circles UI styles and NativeWind CSS variables; migrate static C and derived s styles together. Use initial dark candidates bg #171C18, surface #242B25, ink #F3F5EE, secondary #BBC5B5 and border #3E493F, then measure action/soft/sage/control pairs rather than treating candidates as certified. Derive root StatusBar from the actual scheme. If light-only is intentional, explicitly resolve unsupported dark to light instead of reporting it applied. Preserve Theme Lab's intentionally local palette controls.

**Acceptance:** Re-render the affected measured widths and long-data state; verify full text/control reachability, readable role typography and no new page/internal overflow. Keep target minima, account/async guards, safe-area ownership and accessible names. Do not mark native/source-only or production/provider gaps closed from web evidence.

### DS-07 — Compact signed-in masthead consumes two uneven rows

**P2 · safe-area-fixed-chrome · rendered-confirmed · effort M**

**Affected screens:** Home, Discover, Circles, Messages, Own profile, Person profile, Circle Home, Chat, Live list, Live session, Moderation, Updates, Update detail, Update preferences, Account confirmation, Account email, Account reset, Account security, Onboarding. **Aliases:** `01-home-feed:HF-03`, `02-discover:DISC-01`, `03-circles-tab:C03-01`, `04-circle-page:CIRCLE-02`, `05-messages-chat:05-03`, `10-updates:UPD-01`, `13-shared-chrome-type:SC-02`.

**What is wrong:** At320x568 signed-in, the brand occupies one row and three right-aligned actions move to a second. The header is about123px rather than roughly71px at390; safe wrapping avoids overlap but wastes short-screen task space. The left half of the action row is empty. This is a density finding, not recurrence of the old fixed-height clipping bug.

**Expected:** Primary copy and controls retain intentional, readable geometry; shared semantics stay consistent across all affected screens. At the normal text scale, compact signed-in chrome should remain a compact single row where feasible, retaining 44px action targets and adequate space for actual feed content.

**Where (source and values):**

- `components/app-shell.tsx:154-162` minHeight70, paddingVertical12, flexWrap wrap, columnGap16 and rowGap8.
- `components/app-shell.tsx:219-242` actions gap6, flexShrink0; signed-in ActivityBadge is the third action.
- `components/circles-ui.tsx:104-114` Logo35, wordmark32/40 requested (computed44 leading), period34 and internal gap8.

**Sizes / states:** 320x568; 390x844; 320×568; compact widths where the wordmark plus three 44px actions cannot fit. fixture-signed-in normal; fixture-stress; fixture-empty; fixture-signed-in; For you / People / Circles / Moments / Live; 320×568; signed-in normal, stress and empty fixtures. **Evidence:** rendered-confirmed. **Component:** `components/app-shell.tsx` (shared ownership; de-duplicate across areas).; Signed-in non-member/member/owner Home; Owner Home editor and Manage; Synthetic signed-in Messages and chat; Synthetic stress and empty; signed-in list; signed-in post/circle detail; signed-in preferences; stress and unavailable fixtures; fixture-stress long/empty; fixture-only maintenance enabled. Shared propagation is source-backed; only the named screenshots establish rendered failure.

*(Screenshot not committed: Original evidence for DS-07: Compact signed-in masthead consumes two uneven rows)*

**Concrete fix:** Use one shared compact Wordmark at availableWidth <=360: logo 28, text 24/33, period 26/36 and gap 6; use header columnGap 8 and action gap 4. Preserve three nonshrinking 44x44 targets and the wrapping fallback for enlarged text. Keep the ordinary 390px wordmark. Validate the measured 288px inner compact width before choosing exact branding dimensions.

**Acceptance:** Re-render the affected measured widths and long-data state; verify full text/control reachability, readable role typography and no new page/internal overflow. Keep target minima, account/async guards, safe-area ownership and accessible names. Do not mark native/source-only or production/provider gaps closed from web evidence.

### DS-08 — Copy/control rows lack a readable text-width budget

**P2 · squashing · rendered-confirmed · effort L**

**Affected screens:** Home, Discover, Circles, Messages, Own profile, Person profile, Circle Home, Live list, Moderation, Updates, Update detail, Update preferences, Account confirmation, Live session, Account email, Onboarding. **Aliases:** `01-home-feed:HF-04`, `02-discover:DISC-02`, `04-circle-page:CIRCLE-05`, `08-live:08-live-03`, `09-moderation:MOD-03`, `10-updates:UPD-02`, `11-account:ACC-01`, `12-onboarding:ONB-01`, `13-shared-chrome-type:SC-03`.

**What is wrong:** These are one shared token/pattern mechanism, with the following concrete applications.

| Application / original alias | Rendered or source observation |
| --- | --- |
| 01-home-feed:HF-04 | Both phones wrap the brand eyebrow to two lines while the secondary 'Your daily connection' status consumes the right half of the row. The status is not 9px as the callsite suggests; it is clamped to 12px. At 320 the mobile introduction consequently reads as two competing columns above an already two-line title. |
| 02-discover:DISC-02 | The 350px People card at a 390px viewport stays inline. The first identity text column measures only about 146px next to Your profile; the unbroken display name breaks into four fragments, the handle wraps into two, and the bio preview becomes very short. A name with spaces also expands to three lines beside Follow. The <=320px stacking repair works on the narrower card, but the threshold misses this common phone size. |
| 04-circle-page:CIRCLE-05 | At 320px with ten rules the label breaks as 'RULES — ONE PER' / 'LINE' while the counter independently breaks as '10/10 rules ·' / '73/300'. It remains readable, but the label and unit values become two cramped columns instead of a clear form label and associated helper. The normal three-rule screenshot just fits and conceals this pressure. |
| 08-live:08-live-03 | The pressure lobby title becomes six lines at 320px while the avatar and arrow remain vertically centered against the entire tall text block. An unbroken host name breaks in the middle of the identity at both phone widths; the session even strands With on its own line. The ordinary compact session title occupies three lines in the 167px text column. No text loss or root horizontal overflow is confirmed. |
| 09-moderation:MOD-03 | The long reason becomes a narrow, many-line text column while '12345 reports' floats halfway down its right side. At 320 the measured reason width is about 146 points; at 390 about 208. The count is visually disconnected from the start of the reason and occupies scarce width throughout the whole paragraph. This is supported by the synthetic pressure case, not a claim that every report reason is long. |
| 10-updates:UPD-02 | The approximately 115px Preferences button reserves an entire right-hand column even below the title. The short introduction is forced into three lines at 320px and two at 390px, although the area underneath the button is empty. The compact header consequently delays the list, without actual text clipping. |
| 11-account:ACC-01 | At 320px the usable card interior is 230px, but the title and subtitle share only about 170px with a 44px Close column plus 16px gap. “Add email sign-in” wraps to two lines and its short explanatory sentence to three. Close only occupies the first line, yet the subtitle cannot use the empty space beneath it. The creation title also wraps at 390px. This is cramped, not clipped. |
| 12-onboarding:ONB-01 | The bounded badge prevents horizontal escape, but a long category occupies nearly half the header. The same long circle name becomes eight lines at 320 and five lines at 390, alongside only two lines of truncated metadata. Primary identity is visually squashed; the first 320 viewport does not reach its member metadata. This is excessive wrapping, not hidden text or a P1 clip. |
| 13-shared-chrome-type:SC-03 | Only about 123px remains for identity copy beside the image and Open/Join button. Even the normal Synthetic Photo Stories name wraps twice and its members/category wraps twice, yielding a four-line 12px/21px block. Stress names use five title lines. The declared 10px metadata is actually 12px through T, so title and metadata differ mainly by weight rather than size. Rows become unevenly tall and the small recommendation type is noticeably weaker than the 16px section title and 14px buttons. |

**Expected:** Primary copy and controls retain intentional, readable geometry; shared semantics stay consistent across all affected screens. The eyebrow should read as one clear introductory unit, with the secondary status subordinate and a deliberate gap rather than forcing the brand phrase into a narrow column.

**Where (source and values):**

- `app/(tabs)/index.tsx:72-74` View style=s.between with eyebrow and status row; no gap or breakpoint
- `app/(tabs)/index.tsx:83` status T style={fontSize:9,color:C.secondary}
- `components/circles-ui.tsx:53` minimum actual text size=12
- `components/circles-ui.tsx:533-537` s.between flexDirection:'row',alignItems:'center',justifyContent:'space-between'
- `components/circles-ui.tsx:550-555` eyebrow fontSize:12,lineHeight:18,fontWeight:'700',letterSpacing:1.1
- `lib/d28-005-people-row.ts:1` D28_005_COMPACT_ROW_MAX_WIDTH = 320
- `lib/d28-005-people-row.ts:14-16` availableWidth <= 320 ? 'full-width' : 'inline'
- `app/(tabs)/discover.tsx:474-481` conditional column/row; padding: 14; gap: 12
- `app/(tabs)/discover.tsx:500-504` minWidth: 0; minHeight: 48; flexDirection: 'row'; gap: 12
- `app/(tabs)/discover.tsx:510` avatar size={48}
- `app/(tabs)/discover.tsx:523-545` name 14/20 weight 700; handle 12/18; bio numberOfLines={2} 14/21
- `app/(tabs)/discover.tsx:570-575,587-592` action paddingHorizontal: 11; alignSelf stretch only in full-width layout
- `components/circle-home-panel.tsx:382` editor card padding:16, gap:17
- `components/circle-home-panel.tsx:421` rules header style={[s.between,{gap:8}]}
- `components/circle-home-panel.tsx:422-428` label fontSize:12/fontWeight:'700'; count fontSize:12/textAlign:'right' without deliberate stacked layout
- `components/circles-ui.tsx:533-537` s.between flexDirection:'row', justifyContent:'space-between'
- `app/live/index.tsx:182-200` — s.row padding:17, gap:12; avatar size:39; text wrapper flex:1; heading fontSize:15; trailing arrow size:20
- `app/live/[id].tsx:420` — compact content padding:20
- `app/live/[id].tsx:532-553` — s.row gap:13, avatar size:43, flex:1/minWidth:0 heading fontSize:19 lineHeight:24 and host fontSize:12
- `app/live/[id].tsx:568-575` — reaction frame width:44, height:44, minWidth:44, minHeight:44
- `components/moderation-workspace.tsx:745-751` reason and report count are siblings in reasonRow
- `components/moderation-workspace.tsx:1100-1109` reasonRow: minHeight: 44, paddingVertical: 8, paddingHorizontal: 10, flexDirection: 'row', alignItems: 'center', gap: 10
- `components/moderation-workspace.tsx:1110` reasonText: { flex: 1, minWidth: 0, fontSize: 13, lineHeight: 19 }
- `components/moderation-workspace.tsx:1111-1115` reasonCount: color: C.secondary, fontSize: 12, lineHeight: 18, fontWeight: '700'
- `app/updates/index.tsx:361-380` s.between with gap: 12, alignItems: 'flex-start'; flex: 1 text column contains both heading and headingCopy beside the Preferences Pressable
- `app/updates/index.tsx:517-528` preferencesLink paddingHorizontal: 10, gap: 6, flexDirection: 'row'; preferencesLinkText fontSize: 12, fontWeight: '700'
- `app/updates/index.tsx:516` headingCopy fontSize: 14, lineHeight: 21
- `components/email-auth-form.tsx:565-567` maxWidth:440, padding:24, width:"100%"
- `components/email-auth-form.tsx:574-580` flexDirection:"row", gap:16; title AND subtitle wrapper flex:1
- `components/email-auth-form.tsx:584-588` title fontSize:25, fontWeight:"800"; subtitle fontSize:15
- `components/circles-ui.tsx:314` IconButton minWidth:44, minHeight:44
- `app/onboarding.tsx:201` style={[s.between, { gap: 12, alignItems: 'flex-start' }]}
- `app/onboarding.tsx:202` style={{ flex: 1, minWidth: 0, gap: 3 }}
- `app/onboarding.tsx:205` style={{ fontSize: 18, fontWeight: '800', flexShrink: 1 }}
- `app/onboarding.tsx:217-224` category badge backgroundColor: C.sage, paddingHorizontal: 8, flexShrink: 1, minWidth: 0, maxWidth: '45%'
- `app/onboarding.tsx:229-235` ellipsizeMode='tail', numberOfLines={2}, fontSize: 11, fontWeight: '700'
- `components/app-shell.tsx:453-462` sidebar width/maxWidth:296 and paddingHorizontal:24
- `components/app-shell.tsx:595-628` outer gap:10; image width/height:46; identity flex:1,minWidth:0; adjacent Button minWidth:48,paddingHorizontal:10
- `components/app-shell.tsx:609` circle name fontSize:12,fontWeight:'700'
- `components/app-shell.tsx:610` metadata fontSize:10,color:C.muted
- `components/circles-ui.tsx:53-56` T clamps all font sizes to at least12 and unspecified lineHeight to21

**Sizes / states:** 320x568; 390x844; card widths just above 320px; 1280x800; 1280x568; all widths mounting the 296px sidebar. guest; fixture-signed-in normal; fixture-stress; fixture-empty; For you; People; long names and handles; Your profile / Follow / Following actions; Owner Home editor with ten rules / two-digit rule count; Synthetic pressure listing; Synthetic pressure viewer session; Ordinary compact viewer title; Synthetic pressure viewer joining; Stress detail with a long reason and large report count; signed-in list; stress list; empty list; unavailable list; Authenticated email connection; Create email credentials; fixture stress — circle recommendations with long circle names and categories; guest recommendations; fixture-only wide stress. Shared propagation is source-backed; only the named screenshots establish rendered failure.

*(Screenshot not committed: Original evidence for DS-08: Copy/control rows lack a readable text-width budget)*

**Concrete fix:** Use measured available text width rather than a phone-only viewport threshold. Stack secondary status, category, count or action when primary copy would have under approximately 200px; keep identity text minWidth: 0. Specifically: Home eyebrow/status and Circle rules/count stack at <=360; Discover people stack at measured card <=380; sidebar identity gets a full row with the action below; Live titles get their own full-width row; moderation reasons/counts stack with top alignment; Updates introduction and standalone email subtitle move below their title/action row; onboarding category moves beneath the name below 480px. Preserve targets and full identity/disclosures, rather than solving pressure by shrinking text.

**Acceptance:** Re-render the affected measured widths and long-data state; verify full text/control reachability, readable role typography and no new page/internal overflow. Keep target minima, account/async guards, safe-area ownership and accessible names. Do not mark native/source-only or production/provider gaps closed from web evidence.

### DS-09 — Disabled primary buttons look stronger than enabled alternatives

**P2 · other · rendered-confirmed · effort M**

**Affected screens:** Onboarding, Discover, Circles, Circle Home, Own profile, Person profile, Create, Live list, Live session, Moderation, Updates, Update detail, Update preferences, Account email, Account reset, Account security. **Aliases:** `12-onboarding:ONB-05`.

**What is wrong:** Before choosing a circle, the unavailable introduction CTA is a full-width dark red button with bold white text. It is darker and visually heavier than enabled primary coral, while the available Explore action is merely outlined. There is no adjacent explanation at the action that it is unavailable until a circle is selected.

**Expected:** Disabled and enabled primary actions should be visually distinguishable without reducing label readability; an unavailable action should not appear more actionable than the valid alternative.

**Where (source and values):**

- `app/onboarding.tsx:850-853` title='Open my editable introduction', disabled={!introductionDestination || controlsBusy}
- `lib/ui-accessibility.ts:5-8` action: '#A53728', actionDisabled: '#7D2B21', actionText: '#FFFFFF'
- `lib/ui-accessibility.ts:27` inactive = input.disabled || input.loading
- `lib/ui-accessibility.ts:39-45` inactive primary backgroundColor: UI_ACCESSIBLE_COLORS.actionDisabled, foregroundColor: UI_ACCESSIBLE_COLORS.actionText
- `components/circles-ui.tsx:215-221` isDisabled and visual token resolution

**Sizes / states:** 320x568; 390x844; 1280x800. first-post step before any circle is selected; normal and long-name fixtures; light and requested dark. Shared propagation is source-backed; only the named screenshots establish rendered failure.

*(Screenshot not committed: Original evidence for DS-09: Disabled primary buttons look stronger than enabled alternatives)*

**Concrete fix:** Separate disabled from loading in buttonVisualTokens. For disabled && !loading use a readable neutral sage fill, C.secondary foreground and a semantic boundary; retain strong spinner styling for loading. On introduction with no destination add 'Choose a circle above to continue.' This is shared source impact; the actual disabled-state screenshot proof is onboarding only. Do not weaken busy guards or use group opacity.

**Acceptance:** Re-render the affected measured widths and long-data state; verify full text/control reachability, readable role typography and no new page/internal overflow. Keep target minima, account/async guards, safe-area ownership and accessible names. Do not mark native/source-only or production/provider gaps closed from web evidence.

### DS-10 — Decorative border token is also used for meaningful control boundaries

**P2 · contrast · rendered-confirmed · effort M**

**Affected screens:** Create, Account email, Account reset, Account security, Onboarding, Discover, Circles, Messages, Chat, Own profile, Circle Home. **Aliases:** `07-create:07-02`, `11-account:ACC-02`, `12-onboarding:ONB-02`.

**What is wrong:** These are one shared token/pattern mechanism, with the following concrete applications.

| Application / original alias | Rendered or source observation |
| --- | --- |
| 07-create:07-02 | The input fill is identical to its surrounding canvas and the 1px outline is extremely faint, particularly on desktop. The source color pair is only 1.15:1. Labels/placeholders remain readable; this is a boundary-visibility polish issue, not a claim that text contrast fails or the control is unusable. |
| 11-account:ACC-02 | Unfocused password boxes and secondary actions nearly disappear into the white card. Border contrast is 1.22:1 against white and 1.15:1 against field fill; field fill itself is only 1.06:1 against white. Focused email gets a strong browser outline, accentuating the contrast with the barely visible password field. Copy contrast is good; this concerns persistent control boundaries, not text. |
| 12-onboarding:ONB-02 | The 24-point empty checkbox ring uses #E8E9E2 on #FFFFFF (calculated 1.22:1). Both the indicator and surrounding row outline are very faint, so an unchecked interactive choice can look like a plain information card. Selected choices have a much stronger coral check and outline. |

**Expected:** Primary copy and controls retain intentional, readable geometry; shared semantics stay consistent across all affected screens. Users should readily distinguish the writing surface from surrounding space without relying on the placeholder text to infer its extent.

**Where (source and values):**

- `components/circles-ui.tsx:441-451` Input sets backgroundColor: C.bg, borderWidth: 1, borderColor: C.border, borderRadius: 12
- `components/circles-ui.tsx:23,29` C.bg='#F9F8F5'; C.border='#E8E9E2'
- `app/create.tsx:973-1006` Input fields are placed directly on the C.bg screen
- `components/circles-ui.tsx:29` C.border="#E8E9E2"
- `components/circles-ui.tsx:443-447` Input backgroundColor:C.bg, borderWidth:1, borderColor:C.border
- `lib/ui-accessibility.ts:28-36` secondary backgroundColor:"#FFFFFF", borderColor:"#E8E9E2"
- `app/onboarding.tsx:136-140` minHeight: 52, borderWidth: 1, borderColor: checked ? C.action : C.border, backgroundColor: checked ? C.soft : C.paper
- `app/onboarding.tsx:151-158` height: 24, width: 24, borderWidth: 1.5, borderColor: checked ? C.action : C.border, backgroundColor: checked ? C.action : C.paper
- `components/circles-ui.tsx:24` paper: '#FFFFFF'
- `components/circles-ui.tsx:29` border: '#E8E9E2'

**Sizes / states:** 320x568; 390x844; 1280x800; 390x844 dark. synthetic signed-in Moment; synthetic signed-in Circle; synthetic signed-in Go live; Email connection; Embedded sign-in/create/recovery; Invalid reset link; Password reset inputs; Linked/unlinked account security; interests — unchecked options, light and requested dark. Shared propagation is source-backed; only the named screenshots establish rendered failure.

*(Screenshot not committed: Original evidence for DS-10: Decorative border token is also used for meaningful control boundaries)*

**Concrete fix:** Add a dedicated scheme-aware controlBorder token, initially #808A7A for light surfaces, and verify >=3:1 against each adjacent fill. Use it for Input and secondary Button boundaries and the unchecked onboarding indicator; keep C.border for decorative dividers/card edges. Preserve focus styling. Migrate explicit search/composer boundaries using the same semantic rule, not a global darkening of every card border.

**Acceptance:** Re-render the affected measured widths and long-data state; verify full text/control reachability, readable role typography and no new page/internal overflow. Keep target minima, account/async guards, safe-area ownership and accessible names. Do not mark native/source-only or production/provider gaps closed from web evidence.

### DS-11 — Long post author blocks vertically misalign the avatar and options control

**P2 · alignment · rendered-confirmed · effort S**

**Affected screens:** Home, Discover, Circle Home, Own profile, Person profile, Moderation, Update detail. **Aliases:** `10-updates:UPD-05`.

**What is wrong:** In the stress detail, the name spans four lines at 320px and three at 390px, followed by time and a two-line handle. The avatar and ellipsis are vertically centered against this entire tall identity block, rather than aligned to the first name line. They float midway down the header, making the author header feel loosely assembled. Text remains visible and there is no horizontal overflow.

**Expected:** Avatar, author identity and options should have a stable top alignment even when identity text wraps.

**Where (source and values):**

- `components/post-card.tsx:562` header uses s.between with padding: 15, gap: 10
- `components/post-card.tsx:575-576` author Pressable uses s.row, gap: 10, flex: 1, minHeight: 44
- `components/post-card.tsx:586-598` author column flex: 1, minWidth: 0; inner name/time row flexWrap: 'wrap'
- `components/circles-ui.tsx:532-537` s.row and s.between both alignItems: 'center'

**Sizes / states:** 320x568; 390x844. resolved post with long display name and handle (synthetic stress). Shared propagation is source-backed; only the named screenshots establish rendered failure.

**Evidence images:** Original 1, Original 2. Full screenshot references are preserved in `design-findings.json`.

**Concrete fix:** Override the outer header to alignItems: 'flex-start' and the author Pressable to alignItems: 'flex-start', minWidth: 0. Keep the avatar non-shrinking, optionally with marginTop: 2, and use alignSelf: 'flex-start' for the options IconButton. Preserve full name wrapping and the 44px options target; do not solve alignment by silently truncating the primary name.

**Acceptance:** Re-render the affected measured widths and long-data state; verify full text/control reachability, readable role typography and no new page/internal overflow. Keep target minima, account/async guards, safe-area ownership and accessible names. Do not mark native/source-only or production/provider gaps closed from web evidence.

### DS-12 — Activity text and setting meaning are styled at caption scale

**P2 · text-size-hierarchy · rendered-confirmed · effort M**

**Affected screens:** Updates, Update preferences, Circle Home. **Aliases:** `10-updates:UPD-03`, `10-updates:UPD-04`.

**What is wrong:** These are one shared token/pattern mechanism, with the following concrete applications.

| Application / original alias | Rendered or source observation |
| --- | --- |
| 10-updates:UPD-03 | Important event context, such as the circle or approving person, is 12px, the same effective size as the timestamp. Event headlines are only 14px. The repeated Mark read action is also 12px, while Mark all read uses the shared 14px Button label. On desktop the primary activity is visibly small relative to the large card width. The timestamp is effectively 12px/17px, not the raw 11px declaration, because T applies a floor. |
| 10-updates:UPD-04 | The copy explaining exactly when each setting creates an update is 12px, two sizes below the 14px introductory paragraph immediately above it. Both switch labels and descriptions look compact for the available card area. Descriptions wrap safely; the issue is reading hierarchy, not a squashed switch or a 29px touch target: the whole card is the switch target. |

**Expected:** Primary copy and controls retain intentional, readable geometry; shared semantics stay consistent across all affected screens. Event headlines and their explanatory context should read as primary inbox content, with timestamps as tertiary metadata and readable action labels.

**Where (source and values):**

- `app/updates/index.tsx:551-553` rowTitle fontSize: 14 / lineHeight: 20 / fontWeight: '700'; rowDetail fontSize: 12 / lineHeight: 18; rowTime fontSize: 11 / lineHeight: 16
- `app/updates/index.tsx:569` readButtonText fontSize: 12, fontWeight: '700'
- `components/circles-ui.tsx:53-57` T clamps fontSize to >=12 and lineHeight to >=ceil(fontSize * 1.35)
- `components/activity-preferences.tsx:425-426` toggleLabel fontSize: 14, fontWeight: '700'; toggleDescription color: C.secondary, fontSize: 12, lineHeight: 18
- `components/activity-preferences.tsx:411-422` toggle minHeight: 76, paddingHorizontal: 15, paddingVertical: 13, gap: 14
- `components/activity-preferences.tsx:408` muted explanatory copy fontSize: 14, lineHeight: 21

**Sizes / states:** 320x568; 390x844; 1280x800; 390x844 dark. normal list; stress list; unavailable list; both categories on; both categories off. Shared propagation is source-backed; only the named screenshots establish rendered failure.

**Evidence images:** Original 1, Original 2, Original 3. Full screenshot references are preserved in `design-findings.json`.

**Concrete fix:** Apply shared role typography: activity title 16/22 weight700, detail 14/21, timestamp 12/18, read action 14/21; ActivityToggle label 16/22 weight700 and description 14/21 with 16px horizontal/14px vertical padding. Keep natural expansion, minWidth 0, 44px actions and the full-card switch target. Apply the shared Toggle treatment to circle mute preferences as well.

**Acceptance:** Re-render the affected measured widths and long-data state; verify full text/control reachability, readable role typography and no new page/internal overflow. Keep target minima, account/async guards, safe-area ownership and accessible names. Do not mark native/source-only or production/provider gaps closed from web evidence.

### DS-13 — Full-width 16:9 covers dominate the wide directory

**P2 · responsive-wide · rendered-confirmed · effort M**

**Affected screens:** Circles, Discover. **Aliases:** `03-circles-tab:C03-02`.

**What is wrong:** Cards remain a single full-width phone-style image stack on desktop. A cover measures approximately 686×386 CSS pixels, much larger than its text body. The initial wide screenshot reaches the first cover but not its name or Join action; after scrolling, the cover of the next card still takes most of the central reading area. The imagery is not distorted—the 16:9 ratio is correct—but the image-to-information balance is poorly adapted to a directory on a wide screen.

**Expected:** Wide-screen users should be able to compare community names, membership and actions without scrolling through a succession of very large covers.

**Where (source and values):**

- `components/circle-card.tsx:144-147` cover `style={{ width: "100%", aspectRatio: 16 / 9 }}`, `contentFit="cover"`.
- `app/(tabs)/circles.tsx:308` `items.map(... <CircleCard ... />)` remains a vertical single-card list at every width.
- `components/app-shell.tsx:425-430` content `width: "100%"`, `maxWidth: 760`; wide gutters remain 30 in `lib/app-shell-layout.ts:18`.

**Sizes / states:** 320x568; 390x844; 1280x800. 1280×800; guest and signed-in directory content. **Evidence:** rendered-confirmed. **Component:** `components/circle-card.tsx`.. Shared propagation is source-backed; only the named screenshots establish rendered failure.

**Evidence images:** Original 1, Original 2, Original 3. Full screenshot references are preserved in `design-findings.json`.

**Concrete fix:** Give CircleCard a directory-wide variant based on measured card width: at ≥600 CSS pixels use a horizontal cover/body layout with a 220-pixel-wide 16:9 cover, `flex: 1, minWidth: 0` text body and the existing separate Join action. Preserve the current full-width 16:9 mobile layout below that threshold. This is a responsive composition change, not a change to image fit or a global widening of AppShell.

**Acceptance:** Re-render the affected measured widths and long-data state; verify full text/control reachability, readable role typography and no new page/internal overflow. Keep target minima, account/async guards, safe-area ownership and accessible names. Do not mark native/source-only or production/provider gaps closed from web evidence.

### DS-14 — Long same-prefix circle names lose their distinguishing suffix

**P2 · truncation-wrapping · rendered-confirmed · effort S**

**Affected screens:** Circles, Discover. **Aliases:** `03-circles-tab:C03-04`.

**What is wrong:** The stress circles differ at the end of the community name, but the two-line title cap removes that distinguishing portion. Adjacent cards display the same visible title prefix. The full name exists in the Open control's accessibility label, and opening the card remains possible; nevertheless, sighted users cannot distinguish these long names from the directory title alone. This is a specific identity-loss scenario, not a finding against all ellipsis or against the deliberately concise description preview.

**Expected:** A circle's primary identity should be available visually in the directory when truncation would make separate communities look the same.

**Where (source and values):**

- `components/circle-card.tsx:192` `accessibilityLabel={\`Open ${circle.name}\`}` retains the full name programmatically.
- `components/circle-card.tsx:199-204` title `numberOfLines={2}`, `ellipsizeMode="tail"`, `fontWeight: "800"`, `fontSize: 20`, `letterSpacing: -0.5`.

**Sizes / states:** 320x568; 390x844. 320×568 and 390×844; synthetic long-name stress content. **Evidence:** rendered-confirmed in stress data; ordinary names are unaffected. **Component:** `components/circle-card.tsx`.. Shared propagation is source-backed; only the named screenshots establish rendered failure.

*(Screenshot not committed: Original evidence for DS-14: Long same-prefix circle names lose their distinguishing suffix)*

**Concrete fix:** Allow circle titles to wrap naturally by removing the two-line cap from the primary title; set explicit `lineHeight: 27` and keep the Pressable `minHeight: 44`. Keep the description's two-line cap. If product density requires a capped title, add an explicit accessible “Show full name” disclosure rather than relying on opening every candidate or on a hover-only tooltip.

**Acceptance:** Re-render the affected measured widths and long-data state; verify full text/control reachability, readable role typography and no new page/internal overflow. Keep target minima, account/async guards, safe-area ownership and accessible names. Do not mark native/source-only or production/provider gaps closed from web evidence.

### DS-15 — One processing/error state produces duplicate status panels

**P2 · margins-spacing · rendered-confirmed live; source-confirmed native recorder subcase · effort M**

**Affected screens:** Live session, Create. **Aliases:** `08-live:08-live-02`, `07-create:07-05`.

**What is wrong:** These are one shared token/pattern mechanism, with the following concrete applications.

| Application / original alias | Rendered or source observation |
| --- | --- |
| 08-live:08-live-02 | The same connection failure is shown as a large white player message and repeated immediately below in a pink panel. The retry button's top boundary touches the alert's bottom edge rather than following a consistent gap. At compact height this repeated stack fills the initial content viewport before the host/title row appears. |
| 07-create:07-05 | During finalizing the camera remains mounted with its own progress overlay, while a second progress panel is also rendered below it. Two equal headings/spinners describe the same operation and add unnecessary scroll height. The duplication is established by the simultaneous source branches; native visuals were not run. |

**Expected:** Primary copy and controls retain intentional, readable geometry; shared semantics stay consistent across all affected screens. One clear explanation and one associated recovery action, with deliberate spacing and a clear content hierarchy.

**Where (source and values):**

- `components/live-media.web.tsx:1187-1195` — StatusMessage message={statusPresentation.message}, fontSize:14, fontWeight:'600'
- `components/live-media.native.tsx:1348-1352` — same full status message inside media
- `app/live/[id].tsx:508-523` — duplicate mediaError panel: padding:15, marginTop:15, borderRadius:12, StatusMessage fontSize:12
- `app/live/[id].tsx:525-530` — adjacent Rejoin live video Button with no marginTop or shared gap
- `components/video-recorder.native.tsx:625-629` finalizing camera overlay renders ActivityIndicator plus 'Finishing your video…'
- `components/video-recorder.native.tsx:685-693` a second finalizing/preparing panel renders another ActivityIndicator and the same heading
- `components/video-recorder.native.tsx:782-786` cameraShell uses aspectRatio: 9 / 16, maxHeight: 500, minHeight: 300; :874 finalizing uses padding: 28, gap: 9
- `lib/recording-lifecycle.ts:61-72` shouldMountRecorderCamera includes phase === 'finalizing'

**Sizes / states:** 320x568; 390x844; 1280x800; native supported phone/tablet widths; not rendered. Synthetic viewer media error; Synthetic pressure viewer media error; Dark-scheme synthetic viewer media error; native recorder finalizing after Stop or duration/size limit. Shared propagation is source-backed; only the named screenshots establish rendered failure.

**Evidence images:** Original 1, Original 2, Original 3. Full screenshot references are preserved in `design-findings.json`.

**Concrete fix:** Give each state one announcing explanation. In Live error, show a short unavailable placeholder in-frame and put the detailed message and Rejoin action in a recovery card with padding 16 and gap 12. In the native recorder keep the finalizing camera overlay, but render the lower processing panel only for phase === 'preparing', with a distinct preparation heading. Preserve media lifecycle and camera guards; verify native finalizing separately.

**Acceptance:** Re-render the affected measured widths and long-data state; verify full text/control reachability, readable role typography and no new page/internal overflow. Keep target minima, account/async guards, safe-area ownership and accessible names. Do not mark native/source-only or production/provider gaps closed from web evidence.

### DS-16 — Embedded PostCard retains an external feed-list margin

**P2 · margins-spacing · rendered-confirmed · effort S**

**Affected screens:** Moderation, Circle Home. **Aliases:** `09-moderation:MOD-02`.

**What is wrong:** The embedded card ends approximately 36 points above its parent section's lower edge: the inherited 20-point feed margin adds to the parent's 16-point padding. Side insets remain 16 points. The visible bottom blank area is substantially larger than the section's side padding and pushes the next section down unnecessarily.

**Expected:** A reusable post embedded within a detail section should not own external feed-list spacing; the parent should determine separation and keep the section's lower inset consistent.

**Where (source and values):**

- `components/post-card.tsx:561` root View style={[s.card, { marginBottom: 20, overflow: 'hidden' }]}
- `components/moderation-workspace.tsx:704-716` Current moment nests PostCard inside s.card/styles.section
- `components/moderation-workspace.tsx:1082` section: { padding: 16, gap: 12 }

**Sizes / states:** 320x568; 390x844; 1280x800; 390x844 dark. Report detail with an available post; Final report; Self-review blocked; Stress detail. Shared propagation is source-backed; only the named screenshots establish rendered failure.

**Evidence images:** Original 1, Original 2, Original 3. Full screenshot references are preserved in `design-findings.json`.

**Concrete fix:** Add an embedded/containerStyle contract to PostCard. Keep marginBottom 20 in feed lists, but pass marginBottom 0 from moderation and nested Circle Home editor uses. Let the parent section own padding and inter-section spacing, avoiding stacked 20px external margin plus 16px parent padding. Audit other embedded consumers before changing the default.

**Acceptance:** Re-render the affected measured widths and long-data state; verify full text/control reachability, readable role typography and no new page/internal overflow. Keep target minima, account/async guards, safe-area ownership and accessible names. Do not mark native/source-only or production/provider gaps closed from web evidence.

### DS-17 — A long first name expands a moment cell into a mostly empty half-screen

**P2 · squashing · rendered-confirmed · effort S**

**Affected screens:** Home. **Aliases:** `01-home-feed:HF-02`.

**What is wrong:** The long label is rendered at 12px, not the requested 10px, and drives the cell to roughly 478px wide. At 320 its centered avatar is partly outside the initial viewport; at 390 a huge blank gap separates Your moment from the next avatar, and the label is cut by the rail viewport. Six recommendations no longer have regular avatar gutters.

**Expected:** Moment tiles should have stable visual width and spacing independent of name length, while sideways rail scrolling remains intentional.

**Where (source and values):**

- `app/(tabs)/index.tsx:108` moments contentContainerStyle={gap:17,paddingRight:20}
- `app/(tabs)/index.tsx:187-192` profile Pressable style={alignItems:'center',gap:5,minWidth:50,minHeight:72}; no width/maxWidth
- `app/(tabs)/index.tsx:201-203` name T style={fontSize:10,color:C.ink}, content=profile.name.split(' ')[0]; no line/width limit
- `components/circles-ui.tsx:53` fontSize=Math.max(12,resolved.fontSize??14)

**Sizes / states:** 320x568; 390x844; 1280x800. fixture-stress: long unbroken first name. Shared propagation is source-backed; only the named screenshots establish rendered failure.

**Evidence images:** Original 1, Original 2, Original 3. Full screenshot references are preserved in `design-findings.json`.

**Concrete fix:** Give all moment tiles a consistent width such as 72 and flexShrink:0; keep the existing minimum target height. Set the label to width:'100%', numberOfLines={1}, ellipsizeMode='tail', textAlign:'center', fontSize:12 and lineHeight:17. Apply the same cell width to Your moment so avatar centers remain evenly spaced.

**Acceptance:** Re-render the affected measured widths and long-data state; verify full text/control reachability, readable role typography and no new page/internal overflow. Keep target minima, account/async guards, safe-area ownership and accessible names. Do not mark native/source-only or production/provider gaps closed from web evidence.

### DS-18 — Mobile hero and intro push the actual Home content too far down

**P2 · text-size-hierarchy · rendered-confirmed · effort M**

**Affected screens:** Circle Home. **Aliases:** `04-circle-page:CIRCLE-03`.

**What is wrong:** At 320px the initial screen shows the cover and start of the title but not actions, sections or welcome. At 390px the normal Home note starts near the bottom; the stressed title takes four large lines and the description adds many more, moving every section and Home block past the initial viewport. Content remains scrollable: this is density/hierarchy, not hidden or clipped content.

**Expected:** The mobile landing view establishes circle identity without letting decorative media and a long intro dominate the page; Home navigation and useful circle content should be discovered sooner.

**Where (source and values):**

- `app/circle/[id].tsx:135` coverAspectRatio=width<600?16/10:3
- `app/circle/[id].tsx:673` cover width:'100%', aspectRatio:coverAspectRatio
- `app/circle/[id].tsx:697` intro paddingVertical:24, gap:13
- `app/circle/[id].tsx:699-709` title flex:1/minWidth:0/paddingRight:10 beside decorative 30px icon
- `components/circles-ui.tsx:544-548` s.title fontSize:29, lineHeight:36, fontWeight:'800', letterSpacing:-1.2
- `app/circle/[id].tsx:738-740` unbounded description fontSize:14, lineHeight:22 before actions and sections

**Sizes / states:** 320x568; 390x844. Normal Home; Long-name/description stress Home. Shared propagation is source-backed; only the named screenshots establish rendered failure.

**Evidence images:** Original 1, Original 2, Original 3. Full screenshot references are preserved in `design-findings.json`.

**Concrete fix:** Use a phone cover ratio of 2:1, reduce intro paddingVertical from24 to16 and gap from13 to10 at <=390px, and use a compact title token 26/35 while preserving full title wrapping. For long descriptions provide an explicit expandable preview (e.g. three lines plus 'Read about this circle') so full meaning remains available; do not silently clip it.

**Acceptance:** Re-render the affected measured widths and long-data state; verify full text/control reachability, readable role typography and no new page/internal overflow. Keep target minima, account/async guards, safe-area ownership and accessible names. Do not mark native/source-only or production/provider gaps closed from web evidence.

### DS-19 — Circle section overflow hides destinations without a clear visual cue

**P2 · responsive-wide · rendered-confirmed · effort S**

**Affected screens:** Circle Home. **Aliases:** `04-circle-page:CIRCLE-04`.

**What is wrong:** At 390px the owner sees a cut-off 'Manage' pill at the right edge; at 320px even the four ordinary sections do not all fit within the gutter. Horizontal section scrolling is intentional and is not root horizontal overflow, but there is no visible arrow, scroll indicator or overflow label to tell a sighted user how to find the hidden destination.

**Expected:** All section destinations are discoverable, with complete labels in a wrapping layout or an unmistakable cue when horizontal scrolling is required.

**Where (source and values):**

- `app/circle/[id].tsx:794-802` horizontal ScrollView, showsHorizontalScrollIndicator={false}, accessibilityHint='Swipe sideways to find all circle sections', contentContainerStyle={gap:8,paddingRight:20}
- `app/circle/[id].tsx:803-815` Home/Feed/Members/About/Manage Pill mapping
- `components/circles-ui.tsx:358-368` Pill paddingHorizontal:15, paddingVertical:9, minHeight:44, borderRadius:24

**Sizes / states:** 320x568; 390x844 (owner). Home; Owner Home / Manage navigation. Shared propagation is source-backed; only the named screenshots establish rendered failure.

**Evidence images:** Original 1, Original 2. Full screenshot references are preserved in `design-findings.json`.

**Concrete fix:** Use a wrapping View with gap8 for the section navigation at <=390px, retaining 44px Pill targets. If horizontal navigation is retained, add a labelled 44px 'More circle sections' arrow and a right-edge fade only while more items exist; do not shrink labels or targets merely to force five tabs onto one line.

**Acceptance:** Re-render the affected measured widths and long-data state; verify full text/control reachability, readable role typography and no new page/internal overflow. Keep target minima, account/async guards, safe-area ownership and accessible names. Do not mark native/source-only or production/provider gaps closed from web evidence.

### DS-20 — Long chat title turns fixed thread chrome into a large identity card

**P2 · squashing · rendered-confirmed · effort M**

**Affected screens:** Chat. **Aliases:** `05-messages-chat:05-04`.

**What is wrong:** The stress name wraps to four lines at 320 px and three at 390 px, while the generic private-conversation subtitle remains below it. At 320 px the thread header is roughly 176 px tall in addition to the shared header and pinned composer. The full name is preserved, but transcript height becomes strongly dependent on another person's name length.

**Expected:** A long identity remains discoverable without permanently displacing a large portion of the transcript.

**Where (source and values):**

- `app/chat/[id].tsx:664–665` header gap: 13, padding: 20
- `app/chat/[id].tsx:678–685` title wrapper flex: 1, minWidth: 0; T fontSize: 18, fontWeight: '700', no line bound
- `app/chat/[id].tsx:687–690` subtitle fontSize: 12, lineHeight: 18, numberOfLines: 2
- `app/chat/[id].tsx:693` trailing decorative chat icon size: 23

**Sizes / states:** 320×568; 390×844. fixture-stress long spaced conversation name. Shared propagation is source-backed; only the named screenshots establish rendered failure.

**Evidence images:** Original 1, Original 2. Full screenshot references are preserved in `design-findings.json`.

**Concrete fix:** Use a compact thread identity disclosure: initially show a maximum two-line 18 px title, retain its full accessibility label, and offer a clearly labelled press/disclosure to reveal the complete name in an expandable scrollable identity section. On <=360 px omit the trailing decorative icon and shorten the subtitle to 'Private conversation'; reduce header vertical padding to 12. Do not silently reintroduce the prior full-name truncation defect.

**Acceptance:** Re-render the affected measured widths and long-data state; verify full text/control reachability, readable role typography and no new page/internal overflow. Keep target minima, account/async guards, safe-area ownership and accessible names. Do not mark native/source-only or production/provider gaps closed from web evidence.

### DS-21 — Large unread counts have no breathing room inside their badge

**P2 · margins-spacing · rendered-confirmed · effort S**

**Affected screens:** Messages. **Aliases:** `05-messages-chat:05-05`.

**What is wrong:** The stress badge expands just enough for '999+' but its characters nearly touch both rounded edges. The source's 10 px text actually renders at 12 px through T, making the 19 px badge's lack of horizontal padding more obvious. Counts remain legible, so this is cramped layout rather than confirmed lost text.

**Expected:** One-digit and capped multi-digit unread counts share a pill with consistent internal padding and vertical centering.

**Where (source and values):**

- `app/(tabs)/messages.tsx:295–300` unread badge borderRadius: 10, minWidth: 19, height: 19; no paddingHorizontal
- `app/(tabs)/messages.tsx:305–308` unread T fontSize: 10, lineHeight: 15, fontWeight: '700'
- `components/circles-ui.tsx:53–57` T clamps text fontSize to at least 12 and lineHeight to at least ceil(fontSize * 1.35)
- `app/(tabs)/messages.tsx:283–286` trailing column width: 44, flexShrink: 0

**Sizes / states:** 320×568; 390×844. fixture-stress Messages with 999+ visible unread counts. Shared propagation is source-backed; only the named screenshots establish rendered failure.

**Evidence images:** Original 1, Original 2. Full screenshot references are preserved in `design-findings.json`.

**Concrete fix:** Make the badge minWidth: 22, height: 22, paddingHorizontal: 6 and borderRadius: 11. Specify its text intentionally as fontSize: 12, lineHeight: 17 rather than relying on the T clamp. The existing 44 px trailing column can accommodate the capped label and padding.

**Acceptance:** Re-render the affected measured widths and long-data state; verify full text/control reachability, readable role typography and no new page/internal overflow. Keep target minima, account/async guards, safe-area ownership and accessible names. Do not mark native/source-only or production/provider gaps closed from web evidence.

### DS-22 — Inbox hero spacing outweighs the actual conversation list on short phones

**P2 · text-size-hierarchy · rendered-confirmed · effort M**

**Affected screens:** Messages. **Aliases:** `05-messages-chat:05-07`.

**What is wrong:** The inbox presents an uppercase eyebrow, large promotional headline, two-line introduction, search and filters with 19 px gaps before showing any conversation. At compact signed-in width only a small portion of the list is initially visible. At 390 px the prose/header still occupies more visual attention than the 14 px conversation names. This remains a local density issue even after the shared compact header is improved.

**Expected:** For an established signed-in inbox, conversations and search are primary; welcome copy supports rather than dominates the task.

**Where (source and values):**

- `app/(tabs)/messages.tsx:73` hero container gap: 19
- `app/(tabs)/messages.tsx:81–84` eyebrow plus Heading marginTop: 7
- `components/circles-ui.tsx:544–548` title fontSize: 29, lineHeight: 36, fontWeight: '800'
- `app/(tabs)/messages.tsx:93–95` two-line introductory copy fontSize: 14, lineHeight: 21
- `app/(tabs)/messages.tsx:137` list marginTop: 22
- `app/(tabs)/messages.tsx:238` conversation paddingVertical: 19

**Sizes / states:** 320×568; 390×844. Synthetic signed-in populated and stress Messages. Shared propagation is source-backed; only the named screenshots establish rendered failure.

**Evidence images:** Original 1, Original 2, Original 3. Full screenshot references are preserved in `design-findings.json`.

**Concrete fix:** Use a populated authenticated variant with a 24 px/32 px 'Messages' heading and gap: 12, omit the eyebrow and promotional paragraph from that variant, and reduce list marginTop to 12. Preserve the welcoming copy for guest/empty states. Reduce row paddingVertical to 14 if a tighter inbox density is desired, retaining the large whole-row hit area.

**Acceptance:** Re-render the affected measured widths and long-data state; verify full text/control reachability, readable role typography and no new page/internal overflow. Keep target minima, account/async guards, safe-area ownership and accessible names. Do not mark native/source-only or production/provider gaps closed from web evidence.

### DS-23 — Own-profile management stack displaces the avatar and identity

**P2 · alignment · rendered-confirmed · effort M**

**Affected screens:** Own profile. **Aliases:** `06-profiles:06-PRO-01`, `06-profiles:06-PRO-02`.

**What is wrong:** These are one shared token/pattern mechanism, with the following concrete applications.

| Application / original alias | Rendered or source observation |
| --- | --- |
| 06-profiles:06-PRO-01 | At 390px and desktop, the avatar is bottom-aligned with the last of four management buttons, leaving a conspicuous blank region below the cover instead of overlapping its edge. The name is pushed beneath this tall tools column. At 320px the avatar overlap returns, but the four full-width management controls still come before the name; the initial short viewport shows only the cover/avatar and first editing control, not the person's identity. This is poor alignment and hierarchy, not unreachable content or a P1 overlap. |
| 06-profiles:06-PRO-02 | The four equal-status outlined buttons share a right edge but have successively different left edges because each is sized to its label. The result looks like a stepped stack rather than one coherent management group. Compact mode already uses consistent widths, so the treatment also changes abruptly between phone widths. |

**Expected:** Primary copy and controls retain intentional, readable geometry; shared semantics stay consistent across all affected screens. The avatar should remain anchored to the cover edge at every width, with name, handle and bio directly below. Management controls should be subordinate to that identity rather than define its position.

**Where (source and values):**

- `components/profile-screen.tsx:524-532` profile-own-actions style={marginTop: compactOwnProfileActions ? 12 : 36, gap: 7, alignItems: compactOwnProfileActions ? 'stretch' : 'flex-end'}
- `components/profile-screen.tsx:534-572` four full Button controls precede the name/bio block
- `components/profile-screen.tsx:761-773` profile-hero uses s.between, marginTop: -37, paddingHorizontal: 18, flexWrap: compactOwnProfileActions ? 'wrap' : 'nowrap', alignItems: compactOwnProfileActions ? 'flex-start' : 'flex-end'
- `components/profile-screen.tsx:802-809` name/handle/bio block follows the entire hero/action row
- `components/profile-screen.tsx:527-531` noncompact action group alignItems: 'flex-end', width: undefined
- `components/profile-screen.tsx:541-544` Edit profile width: compactOwnProfileActions ? '100%' : undefined
- `components/profile-screen.tsx:550-553` Edit interests uses the same content-sized width
- `components/profile-screen.tsx:559-562` Account & security uses the same content-sized width
- `components/profile-screen.tsx:568-571` Connect email sign-in uses the same content-sized width

**Sizes / states:** 320x568; 390x844; 1280x800. synthetic own profile: normal, empty and stress; dark synthetic own profile at 390x844. Shared propagation is source-backed; only the named screenshots establish rendered failure.

*(Screenshot not committed: Original evidence for DS-23: Own-profile management stack displaces the avatar and identity)*

**Concrete fix:** Separate the cover/overlapping avatar row from OwnProfileActions; keep marginTop -37 and top anchoring independent of tools height. Render identity before management controls. Keep Edit profile/interests together, and move account/security/email actions into a subordinate labelled settings group. If the stack remains temporarily, use a consistent approximately 184-200px common width and alignItems: 'stretch', with full-width compact reflow and 48px button minima.

**Acceptance:** Re-render the affected measured widths and long-data state; verify full text/control reachability, readable role typography and no new page/internal overflow. Keep target minima, account/async guards, safe-area ownership and accessible names. Do not mark native/source-only or production/provider gaps closed from web evidence.

### DS-24 — Edit-profile dialog stretches almost full height with a large blank tail

**P2 · margins-spacing · rendered-confirmed · effort S**

**Affected screens:** Own profile. **Aliases:** `06-profiles:06-PRO-03`.

**What is wrong:** The 390x844 editor becomes an almost viewport-height white panel although its normal form fits in roughly the upper half. A very large vacant white area remains below Save profile. The same expansion is visible, less dramatically, at 320x568. The bounded scroll approach prevents clipping but does not give this compact dialog a content-sized resting height.

**Expected:** A centered editor should hug normal form content plus its 20px bottom padding, expanding only when its content or keyboard constraints require scrolling.

**Where (source and values):**

- `components/profile-screen.tsx:127-135` modal wrapper flex: 1, justifyContent: 'center', alignItems: 'center', paddingVertical: Math.max(16, topInset)
- `components/profile-screen.tsx:137-148` ScrollView style={width: '100%', maxWidth: 420, maxHeight: '100%', backgroundColor: C.paper, borderRadius: 23} has no non-growing height rule
- `components/profile-screen.tsx:149-153` contentContainerStyle={padding: 20, gap: 16, paddingBottom: Math.max(20, bottomInset + 20)}

**Sizes / states:** 320x568; 390x844. synthetic own-profile editor with normal data; keyboard closed. Shared propagation is source-backed; only the named screenshots establish rendered failure.

**Evidence images:** Original 1, Original 2. Full screenshot references are preserved in `design-findings.json`.

**Concrete fix:** Add flexGrow: 0, flexShrink: 1 and minHeight: 0 to the dialog ScrollView style, keeping maxHeight: '100%' and the existing safe-area padding. If RN-web still stretches the ScrollView, place it inside a content-sized, maxHeight: '100%' surface with those shrink rules and remove growth from the scroller. Recheck compact height and native keyboard reachability rather than replacing scrolling with a fixed height.

**Acceptance:** Re-render the affected measured widths and long-data state; verify full text/control reachability, readable role typography and no new page/internal overflow. Keep target minima, account/async guards, safe-area ownership and accessible names. Do not mark native/source-only or production/provider gaps closed from web evidence.

### DS-25 — Desktop composer chrome ignores the form column gutters

**P2 · responsive-wide · rendered-confirmed · effort S**

**Affected screens:** Create. **Aliases:** `07-create:07-01`.

**What is wrong:** At desktop width, the wordmark remains at x=20 and Close at the far right of the browser, while the form begins at x=350 and ends at x=930. The form and its chrome have unrelated horizontal anchors, and dismissal is visually detached from the task.

**Expected:** A standalone centered composer should align its header controls with the same readable-width column as its inputs while allowing the divider/background to remain full-width.

**Where (source and values):**

- `app/create.tsx:825-829` header uses s.between and { padding: 20, borderBottomWidth: 1, borderColor: C.border } with no width cap
- `app/create.tsx:855-862` form uses paddingHorizontal: 20, maxWidth: 620, width: '100%', alignSelf: 'center'

**Sizes / states:** 1280x800. guest Moment; synthetic signed-in Moment; synthetic signed-in Circle; synthetic signed-in Go live. Shared propagation is source-backed; only the named screenshots establish rendered failure.

**Evidence images:** Original 1, Original 2, Original 3. Full screenshot references are preserved in `design-findings.json`.

**Concrete fix:** Keep the full-width border wrapper, but move s.between and padding: 20 into an inner View with width: '100%', maxWidth: 620 and alignSelf: 'center', matching the ScrollView content cap and gutters.

**Acceptance:** Re-render the affected measured widths and long-data state; verify full text/control reachability, readable role typography and no new page/internal overflow. Keep target minima, account/async guards, safe-area ownership and accessible names. Do not mark native/source-only or production/provider gaps closed from web evidence.

### DS-26 — Native preview loses the recorder card's horizontal gutters

**P2 · margins-spacing · source-confirmed · effort S**

**Affected screens:** Create. **Aliases:** `07-create:07-04`.

**What is wrong:** The preview state switches from padded information/header content to a full-width child whose playback buttons and footer start at the card border. Neither the parent nor the preview root supplies horizontal padding. This is a certain source-level spacing inconsistency, not an executed native-media observation.

**Expected:** Playback controls and explanatory copy should retain a deliberate card gutter consistent with the recorder header/info panel; video can be inset with them or intentionally edge-to-edge separately.

**Where (source and values):**

- `components/video-recorder.native.tsx:696-702` RecordedVideoPreview is mounted directly under root with no inset wrapper
- `components/video-recorder.native.tsx:715-721` root has borderWidth: 1, borderRadius: 18, overflow: 'hidden' and no padding
- `components/video-recorder.native.tsx:724-725` header uses paddingLeft: 16, paddingRight: 8; :733 infoPanel uses padding: 22
- `components/recorded-video-preview.tsx:45` root only has gap: 12; :55-59 video width: '100%', height: 260; :70 action row has flexWrap: 'wrap', gap: 10 but no padding; :105 footer has no inset

**Sizes / states:** native supported phone/tablet widths; not rendered. native recorder local-video preview. Shared propagation is source-backed; only the named screenshots establish rendered failure.

**Rendered limit:** No screenshot was delivered for this native subcase. It is retained only as a source-confirmed spacing/state mechanism; native media must be rendered before closure.

**Concrete fix:** Wrap only the native recorder's RecordedVideoPreview branch in a View with padding: 16 (or paddingHorizontal: 16, paddingVertical: 16). Keep the shared preview component's own gap: 12 and wrapping controls; do not add shared padding that would double-inset its already-padded composer card.

**Acceptance:** Re-render the affected measured widths and long-data state; verify full text/control reachability, readable role typography and no new page/internal overflow. Keep target minima, account/async guards, safe-area ownership and accessible names. Do not mark native/source-only or production/provider gaps closed from web evidence.

### DS-27 — Compact player badge overlaps the centered status backplate

**P2 · overlap · rendered-confirmed · effort M**

**Affected screens:** Live session. **Aliases:** `08-live:08-live-01`.

**What is wrong:** At 320px the VIDEO UNAVAILABLE badge sits across the top edge of the white error backplate. The separately positioned status surfaces visibly collide in both the ordinary four-viewer and 12,345-viewer captures. The captured text is still readable; this is not a confirmed content-hiding P1. At 390px and desktop they separate.

**Expected:** Badge and progress/error message should have distinct vertical space at the compact media size, without relying on short copy or a small count.

**Where (source and values):**

- `app/live/[id].tsx:481` — independent d28LiveStatusOverlayStyles.container rendered after LiveMedia
- `lib/d28-018-live-status-overlay.ts:8-20` — position:'absolute', top:14, left:14, right:14; badge maxWidth:'100%'; text flexWrap:'wrap'
- `components/live-media.web.tsx:1138-1143` — width:'100%', aspectRatio:'16 / 9', overflow:'hidden'
- `components/live-media.web.tsx:1171-1184` — absolute inset:0 grid, placeItems:'center', padding:16; backplate padding:'10px 14px'
- `components/live-media.native.tsx:1368-1385` — aspectRatio:16/9, overflow:'hidden'; absoluteFill center overlay padding:16

**Sizes / states:** 320x568. Synthetic viewer media error; Synthetic pressure viewer media error. Shared propagation is source-backed; only the named screenshots establish rendered failure.

*(Screenshot not committed: Original evidence for DS-27: Compact player badge overlaps the centered status backplate)*

**Concrete fix:** For joining/error states, compose badge and message in one in-frame column with padding:14 and gap:12 instead of an absolute badge plus independently centered status. Alternatively move the error message entirely to the route recovery panel. Keep the bounded 14px lateral badge insets for actual live video; do not undo the full-count wrapping repair.

**Acceptance:** Re-render the affected measured widths and long-data state; verify full text/control reachability, readable role typography and no new page/internal overflow. Keep target minima, account/async guards, safe-area ownership and accessible names. Do not mark native/source-only or production/provider gaps closed from web evidence.

### DS-28 — Decision buttons become cramped two-line blocks on ordinary phones

**P2 · squashing · rendered-confirmed · effort S**

**Affected screens:** Moderation. **Aliases:** `09-moderation:MOD-01`.

**What is wrong:** Both Keep moment and Remove moment wrap onto two lines at 320 and 390; metrics measure the label budget at approximately 59.5 and 90.5 CSS px. The nested confirmation also wraps Confirm Remove, while Cancel is centered in an equally tall block. Labels remain readable and targets remain usable, so this is cramped hierarchy rather than P1 clipping.

**Expected:** Primary review actions should have comfortable label space and a stable single-line shape at standard phone widths, with a deliberate reflow policy for narrower or scaled text.

**Where (source and values):**

- `components/moderation-workspace.tsx:818-845` decisionActions contains Keep moment and Remove moment Button, both style={{ flex: 1 }}
- `components/moderation-workspace.tsx:861-873` confirmation actions use the same equal-width row, Confirm Remove has an icon
- `components/moderation-workspace.tsx:1082` section: { padding: 16, gap: 12 }
- `components/moderation-workspace.tsx:1163` decisionActions: { flexDirection: 'row', alignItems: 'stretch', gap: 9 }
- `components/moderation-workspace.tsx:1164-1170` webConfirmation padding: 13
- `components/circles-ui.tsx:243-248` Button paddingHorizontal: 18, paddingVertical: 13, flexDirection: 'row', gap: 8

**Sizes / states:** 320x568; 390x844; 390x844 dark. Open detail; Unavailable moment detail; Stress detail; Web removal confirmation. Shared propagation is source-backed; only the named screenshots establish rendered failure.

**Evidence images:** Original 1, Original 2, Original 3. Full screenshot references are preserved in `design-findings.json`.

**Concrete fix:** Give decisionActions a compact-width column variant (for example below 430 available points), changing child styles from flex: 1 to width: '100%' in that variant. Apply the same breakpoint inside webConfirmation. Preserve Button's 48-point minimum and its accessible label; do not solve this by shrinking label text.

**Acceptance:** Re-render the affected measured widths and long-data state; verify full text/control reachability, readable role typography and no new page/internal overflow. Keep target minima, account/async guards, safe-area ownership and accessible names. Do not mark native/source-only or production/provider gaps closed from web evidence.

### DS-29 — Desktop interest selection remains a tall phone-style list

**P2 · responsive-wide · rendered-confirmed · effort S**

**Affected screens:** Onboarding. **Aliases:** `12-onboarding:ONB-03`.

**What is wrong:** At desktop, each short interest occupies a roughly 700-point-wide card, with most of that width empty. Only seven of twelve rows fit in the first viewport, and Next/Skip require a long internal scroll. Metrics record 1237 points of scroll content in a 713-point scroll viewport. The width cap is good; the list does not adapt within it.

**Expected:** A wide preference chooser should use the available column width to improve scanning and reduce needless scrolling, without changing the safe mobile row layout.

**Where (source and values):**

- `app/onboarding.tsx:120` View style={{ gap: 10 }}
- `app/onboarding.tsx:121` INTERESTS.map(...) — no responsive column layout
- `app/onboarding.tsx:136-145` minHeight: 52, paddingHorizontal: 14, paddingVertical: 10, flexDirection: 'row'
- `app/onboarding.tsx:606-611` Next button follows all choices
- `components/app-shell.tsx:425-430` contentContainerStyle padding: gutter, width: '100%', maxWidth: 760, alignSelf: 'center'
- `shared/onboarding.ts:4-67` twelve INTERESTS entries

**Sizes / states:** 1280x800. interests with twelve choices. Shared propagation is source-backed; only the named screenshots establish rendered failure.

**Evidence images:** Original 1, Original 2. Full screenshot references are preserved in `design-findings.json`.

**Concrete fix:** At available chooser width >= 640, set the wrapper to flexDirection: 'row', flexWrap: 'wrap', gap: 12 and each row to width: (availableWidth - 12) / 2. Keep one column below that breakpoint, current DOM order, and minHeight: 52. Measure the container or derive its width from the shell's content cap/gutters rather than using raw viewport width for row sizes.

**Acceptance:** Re-render the affected measured widths and long-data state; verify full text/control reachability, readable role typography and no new page/internal overflow. Keep target minima, account/async guards, safe-area ownership and accessible names. Do not mark native/source-only or production/provider gaps closed from web evidence.

### DS-30 — Account security loses the Profile rail selection used by email connection

**P2 · other · rendered-confirmed · effort S**

**Affected screens:** Account security. **Aliases:** `11-account:ACC-07`.

**What is wrong:** Email connection highlights Profile in the desktop rail, but the adjacent Account & security route highlights no destination. Account security remains a profile-owned flow and explicitly links Back to profile, so visual location continuity disappears after moving into this screen.

**Expected:** Profile-owned account settings should retain the same visible navigation context as account/email.

**Where (source and values):**

- `lib/app-navigation-state.ts:43-48` Profile matches only /profile, /person and /account/email
- `components/app-shell.tsx:303-320` selectedSection determines rail background and selected state
- `app/account/security.tsx:198-201` Back to profile action confirms parent destination

**Sizes / states:** 1280x800. Linked/unlinked account security; Guest security gate. Shared propagation is source-backed; only the named screenshots establish rendered failure.

**Evidence images:** Original 1, Original 2. Full screenshot references are preserved in `design-findings.json`.

**Concrete fix:** Extend the profile branch with matchesRoute(path,"/account/security") at lines 43-48; add a mapping regression test. Keep reset/confirmation membership an explicit product decision rather than indiscriminately mapping every /account path.

**Acceptance:** Re-render the affected measured widths and long-data state; verify full text/control reachability, readable role typography and no new page/internal overflow. Keep target minima, account/async guards, safe-area ownership and accessible names. Do not mark native/source-only or production/provider gaps closed from web evidence.

### DS-31 — Live-card titles inherit body-size typography rather than card-title hierarchy

**P2 · text-size-hierarchy · rendered-confirmed · effort S**

**Affected screens:** Discover. **Aliases:** `02-discover:DISC-04`.

**What is wrong:** Live titles render at 14px/21px, only 2px larger than the host/viewer line and the same size as ordinary body copy. Compared with the 20px CircleCard title in the adjacent Discover category, the main content title is visually under-ranked, particularly on desktop and with long titles.

**Expected:** Equivalent discovery-card titles should have a clear shared title tier, with metadata subordinate.

**Where (source and values):**

- `app/(tabs)/discover.tsx:762-766` padding: 15; Heading style={{fontWeight:'700'}}; host/viewers fontSize: 12
- `components/circles-ui.tsx:53-56` T default fontSize 14; default lineHeight 21
- `components/circle-card.tsx:202` circle title fontWeight: '800'; fontSize: 20; letterSpacing: -0.5

**Sizes / states:** 320x568; 390x844; 1280x800. fixture-signed-in; fixture-stress; Live. Shared propagation is source-backed; only the named screenshots establish rendered failure.

**Evidence images:** Original 1, Original 2, Original 3. Full screenshot references are preserved in `design-findings.json`.

**Concrete fix:** Set Live Heading level={2} style={{fontSize:18,lineHeight:25,fontWeight:'700'}} and add gap:6 to the copy container; set metadata fontSize:12,lineHeight:18. Keep the title fully wrapping and retain the repaired 16:9 thumbnail.

**Acceptance:** Re-render the affected measured widths and long-data state; verify full text/control reachability, readable role typography and no new page/internal overflow. Keep target minima, account/async guards, safe-area ownership and accessible names. Do not mark native/source-only or production/provider gaps closed from web evidence.

### DS-32 — Wide-rail copyright uses a faint legacy text color

**P3 · contrast · rendered-confirmed · effort S**

**Affected screens:** Home, Discover, Circles, Messages, Own profile, Person profile, Circle Home, Chat, Live list, Live session, Moderation, Updates, Update detail, Update preferences, Account confirmation, Account email, Account reset, Account security, Onboarding. **Aliases:** `02-discover:DISC-07`, `03-circles-tab:C03-06`, `06-profiles:06-PRO-06`, `10-updates:UPD-07`, `12-onboarding:ONB-08`, `13-shared-chrome-type:SC-05`.

**What is wrong:** The literal copyright color #A3A79C on warm background #F9F8F5 measures2.31:1. T raises the source10px to12px, so the problem is the independent faint color, not tiny10px ordinary copy. It is repeated shared rail copy, not six separate contrast issues.

**Expected:** Primary copy and controls retain intentional, readable geometry; shared semantics stay consistent across all affected screens. Supporting text should be quiet through scale/placement rather than near-unreadable contrast.

**Where (source and values):**

- `components/app-shell.tsx:410-412` copyright requested10px and literal #A3A79C.
- `components/circles-ui.tsx:23` bg #F9F8F5; :53 minimum text size12.

**Sizes / states:** 1280x800; 320x568; 390x844; wide layouts where the footer is visible. guest; fixture-signed-in; all Discover categories with wide rail; 1280×800; guest and signed-in shell. **Evidence:** rendered-confirmed. **Component:** `components/app-shell.tsx` (shared ownership).; desktop own profile and person profile, guest and synthetic signed-in; guest and signed-in list/detail/preferences; all onboarding states with wide AppShell; fixture-only wide stress. Shared propagation is source-backed; only the named screenshots establish rendered failure.

**Evidence images:** Original 1, Original 2, Original 3. Full screenshot references are preserved in `design-findings.json`.

**Concrete fix:** Use C.secondary with explicit fontSize 12 and lineHeight 18. Keep the adjacent pale logo decorative. The current literal #A3A79C on #F9F8F5 measures 2.31:1; do not weaken the repaired shared secondary token to match it.

**Acceptance:** Re-render the affected measured widths and long-data state; verify full text/control reachability, readable role typography and no new page/internal overflow. Keep target minima, account/async guards, safe-area ownership and accessible names. Do not mark native/source-only or production/provider gaps closed from web evidence.

### DS-33 — LIVE avatar word-label is only 7px

**P3 · text-size-hierarchy · rendered-confirmed · effort S**

**Affected screens:** Home, Discover, Circle Home, Messages, Chat, Own profile, Person profile, Live list, Live session, Moderation, Update detail. **Aliases:** `01-home-feed:HF-06`, `02-discover:DISC-06`, `06-profiles:06-PRO-04`, `08-live:08-live-04`.

**What is wrong:** The raw Text in LiveAvatarRing computes to7px with10px leading. It is especially difficult on small chat/comment avatars and remains tiny on79px profile avatars. It bypasses T’s12px minimum. Its decorative ring/badge overlap and pointer-inert placement are intentional, not an independent target or collision.

**Expected:** Primary copy and controls retain intentional, readable geometry; shared semantics stay consistent across all affected screens. Optional visual live text should be legible at its display size, or represented by a simple decorative indicator when an avatar is too small to support a readable label.

**Where (source and values):**

- `components/live-avatar-ring.tsx:154-164` indicator minHeight12, right/bottom -2, paddingHorizontal4, gap2.
- `components/live-avatar-ring.tsx:172-177` raw Text fontSize7, lineHeight10, weight800.
- `components/profile-screen.tsx:779-784` hero UserAvatar size79 receives the same label.

**Sizes / states:** 320x568; 390x844; 1280x800. fixture-signed-in live avatar in moments; post header live avatar; comments live avatar; fixture-signed-in; fixture-stress; People / For you / Moments; synthetic live author; synthetic person profile with live author; synthetic stress profile and person with live author; dark synthetic person profile at 390x844; Synthetic live listing; Synthetic viewer session; Pressure listing/session. Shared propagation is source-backed; only the named screenshots establish rendered failure.

**Evidence images:** Original 1, Original 2, Original 3. Full screenshot references are preserved in `design-findings.json`.

**Concrete fix:** Use ring/dot only below 40px avatars and retain authoritative accessible live state on the parent identity. On larger story/profile avatars, use a legible label 10/12 in a >=16px indicator, or readable adjacent 'Live now' copy for hero identity. Check surrounding geometry rather than multiplying the same fixed pill at every size. Preserve pointer-inert/accessibility-excluded decoration, reduced-motion behavior and existing ring lifecycle.

**Acceptance:** Re-render the affected measured widths and long-data state; verify full text/control reachability, readable role typography and no new page/internal overflow. Keep target minima, account/async guards, safe-area ownership and accessible names. Do not mark native/source-only or production/provider gaps closed from web evidence.

### DS-34 — Comment timestamp inherits name weight and becomes an orphan line

**P3 · font-family-weight · rendered-confirmed · effort S**

**Affected screens:** Home, Discover, Circle Home, Own profile, Person profile, Moderation, Update detail. **Aliases:** `01-home-feed:HF-07`.

**What is wrong:** The normal comment timestamp appears bold like the author, rather than subordinate metadata. With the long author at 320, a trailing separator remains on the second name line and '2h' drops onto a third line by itself, adding visual height before the comment body.

**Expected:** Name and time should have distinct weight hierarchy, with the separator and timestamp kept together and predictable compact wrapping.

**Where (source and values):**

- `components/post-card.tsx:937` author T style={fontWeight:'700',fontSize:14}
- `components/post-card.tsx:939-942` nested timestamp T style={fontSize:12,color:C.muted}; no weight reset and separator nested with ago()
- `components/circles-ui.tsx:54-57` shared T defaults lineHeight:21 when omitted

**Sizes / states:** 320x568; 390x844. synthetic long-name comments; normal comments (bold timestamp). Shared propagation is source-backed; only the named screenshots establish rendered failure.

**Evidence images:** Original 1, Original 2, Original 3. Full screenshot references are preserved in `design-findings.json`.

**Concrete fix:** Move timestamp into a sibling metadata Text styled fontSize:12,lineHeight:18,fontWeight:'400',color:C.secondary. Group '· '+ago() in one nonshrinking item (flexShrink:0) and use a constrained name plus a deliberate wrapping row, or place time on a dedicated metadata line for long names. Do not leave the separator at the end of the name line.

**Acceptance:** Re-render the affected measured widths and long-data state; verify full text/control reachability, readable role typography and no new page/internal overflow. Keep target minima, account/async guards, safe-area ownership and accessible names. Do not mark native/source-only or production/provider gaps closed from web evidence.

### DS-35 — Required password guidance is styled like fine-print disclosure

**P3 · text-size-hierarchy · rendered-confirmed · effort S**

**Affected screens:** Account email, Account reset, Home. **Aliases:** `11-account:ACC-05`.

**What is wrong:** The actionable “Use at least 8 characters” guidance uses the same 12px treatment as the non-actionable privacy disclosure. At desktop scale it becomes visibly fine print below 16px inputs and 14px actions; at phone widths it wraps into a small two-line paragraph. Its contrast and line-height are adequate.

**Expected:** Instructions necessary to complete a form should be a readable helper tier, distinct from optional disclosure.

**Where (source and values):**

- `components/email-auth-form.tsx:739-742` password requirement T color:C.secondary, fontSize:12
- `components/email-recovery-form.tsx:145-147` privacy message T color:C.secondary, fontSize:12
- `components/circles-ui.tsx:53-56` T minimum fontSize:12 and default lineHeight:21

**Sizes / states:** 320x568; 390x844; 1280x800; 390x844 dark. Embedded account creation; Standalone create email credentials; Invalid reset link delivery form. Shared propagation is source-backed; only the named screenshots establish rendered failure.

**Evidence images:** Original 1, Original 2, Original 3. Full screenshot references are preserved in `design-findings.json`.

**Concrete fix:** Raise the password-requirement helper to fontSize:14 and explicit lineHeight:21 (or a shared formHelper token); keep the privacy disclosure at 12-13px as a separate caption tier. Preserve 12px uppercase field labels rather than increasing all small text indiscriminately.

**Acceptance:** Re-render the affected measured widths and long-data state; verify full text/control reachability, readable role typography and no new page/internal overflow. Keep target minima, account/async guards, safe-area ownership and accessible names. Do not mark native/source-only or production/provider gaps closed from web evidence.

### DS-36 — Centered containers do not center their wrapped text

**P3 · alignment · rendered-confirmed · effort S**

**Affected screens:** Home, Account email. **Aliases:** `01-home-feed:HF-08`, `11-account:ACC-03`, `11-account:ACC-04`.

**What is wrong:** These are one shared token/pattern mechanism, with the following concrete applications.

| Application / original alias | Rendered or source observation |
| --- | --- |
| 01-home-feed:HF-08 | The leaf and caught-up sentence are centered, but the disclosure fills the available width and wraps left-aligned. At 320 the second line 'with sign-in.' starts against the left gutter, so the terminal block has inconsistent alignment despite its centered container. |
| 11-account:ACC-03 | The guest sign-in footer “Have an existing Circles account? Link it to email” wraps with a left-aligned final “email” underneath otherwise centered action rows. The longer creation return link is also left-aligned when wrapped. Centering the T box does not center its internal lines. |
| 11-account:ACC-04 | At 320px the guest verification action wraps to two lines, but its second line starts at the same left text edge instead of being centered. The button remains fully usable and tall enough; this is alignment polish, not squashing. |

**Expected:** Primary copy and controls retain intentional, readable geometry; shared semantics stay consistent across all affected screens. All lines of the end-of-feed informational block should share a centered alignment, or the whole block should deliberately use a left-aligned layout.

**Where (source and values):**

- `app/(tabs)/index.tsx:340` end-of-feed container alignItems:'center',paddingVertical:14,gap:5
- `app/(tabs)/index.tsx:346-347` disclosure T style={color:C.secondary,fontSize:9}; no textAlign
- `components/circles-ui.tsx:53-57` effective disclosure fontSize:12,lineHeight:21
- `components/email-auth-form.tsx:829-835` Pressable alignItems:"center", justifyContent:"center", minHeight:44; child T fontWeight:"700" without textAlign
- `components/email-auth-form.tsx:855-862` Pressable alignItems:"center", minHeight:44; child T fontWeight:"700" without textAlign
- `app/account/email.tsx:150-155` Button title="Verify existing Circles account"
- `components/circles-ui.tsx:243-248` Button paddingHorizontal:18, alignItems:"center", flexDirection:"row"
- `components/circles-ui.tsx:264-267` Button title T fontWeight:"700" with no textAlign

**Sizes / states:** 320x568; 390x844; 390x844 dark. normal and stress feed bottom; Embedded sign-in; Standalone create email credentials; Embedded creation at compact widths; Guest account/email verification gate. Shared propagation is source-backed; only the named screenshots establish rendered failure.

**Evidence images:** Original 1, Original 2, Original 3. Full screenshot references are preserved in `design-findings.json`.

**Concrete fix:** Set textAlign: 'center' on the shared Button title and centered email footer link T children, with width: '100%' where needed. Center Home's terminal disclosure and keep a bounded maxWidth 330. Preserve natural height, full labels and minimum targets; this is alignment polish rather than a reason to truncate copy.

**Acceptance:** Re-render the affected measured widths and long-data state; verify full text/control reachability, readable role typography and no new page/internal overflow. Keep target minima, account/async guards, safe-area ownership and accessible names. Do not mark native/source-only or production/provider gaps closed from web evidence.

### DS-37 — Member metadata sits at the top of the footer instead of beside the button label

**P3 · alignment · rendered-confirmed · effort S**

**Affected screens:** Circles, Discover. **Aliases:** `03-circles-tab:C03-03`.

**What is wrong:** On ordinary one-line metadata, the people icon and member/privacy copy sit near the button's top edge, while “Join circle” / “Your circle” is vertically centered considerably lower. For example, the compact guest final card's metadata begins at y=334.375 and the button label at y=347.875. Two-line pressure metadata becomes visually closer to the label by coincidence, so the footer rhythm varies with the count length. Neither control is unusable.

**Expected:** A one-line or two-line metadata block should be vertically centered against the membership action, creating a stable footer row.

**Where (source and values):**

- `components/circle-card.tsx:213` footer `style={[s.between, { alignItems: "flex-start", marginTop: 6 }]}`.
- `components/circle-card.tsx:215-220` metadata `flex: 1`, `minWidth: 0`, `gap: 5`, `paddingRight: 10`, text `fontSize: 12`, `lineHeight: 18`, `numberOfLines={2}`.
- `components/circles-ui.tsx:243-246,253` shared Button `paddingVertical: 13`, `alignItems: "center"`, `justifyContent: "center"`, final `minHeight: 48`.

**Sizes / states:** 320x568; 390x844; 1280x800. 320×568, 390×844 and 1280×800; guest and signed-in content, including stress counts. **Evidence:** rendered-confirmed. **Component:** `components/circle-card.tsx`.. Shared propagation is source-backed; only the named screenshots establish rendered failure.

**Evidence images:** Original 1, Original 2, Original 3. Full screenshot references are preserved in `design-findings.json`.

**Concrete fix:** Change only the card footer's `alignItems: "flex-start"` to `alignItems: "center"`; retain the metadata's `flex: 1, minWidth: 0` and the action's existing padding/minimum height. Recheck one- and two-line counts at 320 pixels.

**Acceptance:** Re-render the affected measured widths and long-data state; verify full text/control reachability, readable role typography and no new page/internal overflow. Keep target minima, account/async guards, safe-area ownership and accessible names. Do not mark native/source-only or production/provider gaps closed from web evidence.

### DS-38 — Web media guidance consumes space twice before the upload action

**P3 · text-size-hierarchy · rendered-confirmed · effort S**

**Affected screens:** Create. **Aliases:** `07-create:07-03`.

**What is wrong:** The web composer gives two separate text blocks to native recording instructions/specifications before the media chooser, then repeats the size limit inside the chooser. On the compact view these blocks occupy five 21px lines plus their gap, giving secondary guidance undue visual weight and pushing the media entry further down.

**Expected:** The upload action should lead the media section; platform-specific capture details should remain secondary and only appear where relevant.

**Where (source and values):**

- `app/create.tsx:1114-1135` help wrapper gap: 10; web instruction fontSize: 13; native capture specifications fontSize: 12 are also rendered on web
- `app/create.tsx:1223-1225` upload card repeats format/size helper with fontSize: 12
- `components/circles-ui.tsx:53-57` T defaults lineHeight to 21 even for fontSize: 12/13

**Sizes / states:** 320x568; 390x844; 1280x800; 390x844 dark. synthetic signed-in Moment with no media. Shared propagation is source-backed; only the named screenshots establish rendered failure.

**Evidence images:** Original 1, Original 2, Original 3. Full screenshot references are preserved in `design-findings.json`.

**Concrete fix:** Render the 30s/60s/720p capture-specification block only for Platform.OS !== 'web'. On web, place one short helper ('Choose a photo or existing MP4') inside or directly beneath the media chooser at fontSize: 13, lineHeight: 20; retain the single format/size line at fontSize: 12, lineHeight: 18. Do not remove the native recording constraints.

**Acceptance:** Re-render the affected measured widths and long-data state; verify full text/control reachability, readable role typography and no new page/internal overflow. Keep target minima, account/async guards, safe-area ownership and accessible names. Do not mark native/source-only or production/provider gaps closed from web evidence.

### DS-39 — Received avatars align with timestamps rather than the bubble

**P3 · alignment · rendered-confirmed · effort S**

**Affected screens:** Chat. **Aliases:** `05-messages-chat:05-06`.

**What is wrong:** Each received avatar sits beneath the message bubble, beside the timestamp. The live overlay emphasizes the separation, but the intentional live badge overlap itself is not a defect. Incoming sender identity, bubble and avatar do not form one aligned visual unit.

**Expected:** The avatar anchors the incoming bubble's lower edge; timestamps remain subordinate underneath the message.

**Where (source and values):**

- `app/chat/[id].tsx:861–864` message row alignItems: 'flex-end', gap: 8
- `app/chat/[id].tsx:867–872` UserAvatar size: 27 is a sibling of the whole bubble/name/metadata column
- `app/chat/[id].tsx:879` column gap: 5
- `app/chat/[id].tsx:944–962` timestamp/read-status row is inside that column
- `components/circles-ui.tsx:53–57` actual metadata font is clamped to 12 with default 21 px lineHeight

**Sizes / states:** 320×568; 390×844; 1280×800. Synthetic populated and stress received messages; 390×844 dark populated chat. Shared propagation is source-backed; only the named screenshots establish rendered failure.

**Evidence images:** Original 1, Original 2, Original 3. Full screenshot references are preserved in `design-findings.json`.

**Concrete fix:** Keep the bubble and avatar in the same flex-end row and move received metadata to a separate row below with a 35 px left offset (27 px avatar + 8 px gap). Alternatively reserve the measured metadata row plus the 5 px gap as avatar bottom margin, using a shared metadata line-height token rather than a magic offset.

**Acceptance:** Re-render the affected measured widths and long-data state; verify full text/control reachability, readable role typography and no new page/internal overflow. Keep target minima, account/async guards, safe-area ownership and accessible names. Do not mark native/source-only or production/provider gaps closed from web evidence.

### DS-40 — Unavailable video retains empty playback chrome

**P3 · other · rendered-confirmed · effort S**

**Affected screens:** Live session. **Aliases:** `08-live:08-live-06`.

**What is wrong:** The unavailable player still presents a 0:00 timeline, play, audio and fullscreen chrome beneath the error. These browser controls visually suggest playable content despite the screen's explicit VIDEO UNAVAILABLE state; at 320px the timeline is especially close to the error card.

**Expected:** Joining/error presentation should be a deliberate placeholder with recovery UI; playback chrome should appear when media is actually ready.

**Where (source and values):**

- `components/live-media.web.tsx:1160-1165` — viewer video always renders autoPlay, playsInline and controls regardless of status
- `components/live-media.web.tsx:165-168` — status tracks joining/error/Live separately

**Sizes / states:** 320x568; 390x844; 1280x800. Synthetic viewer media error. Shared propagation is source-backed; only the named screenshots establish rendered failure.

**Evidence images:** Original 1, Original 2, Original 3. Full screenshot references are preserved in `design-findings.json`.

**Concrete fix:** Bind the viewer video controls to ready media, for example controls={status === 'Live'}, and keep them hidden in joining/error states. Retain the element for transport refs while showing the static unavailable placeholder. Check actual successful media before changing autoplay/audio behavior.

**Acceptance:** Re-render the affected measured widths and long-data state; verify full text/control reachability, readable role typography and no new page/internal overflow. Keep target minima, account/async guards, safe-area ownership and accessible names. Do not mark native/source-only or production/provider gaps closed from web evidence.

### DS-41 — The queue repeats the CIRCLE CARE eyebrow in two adjacent header levels

**P3 · text-size-hierarchy · rendered-confirmed · effort S**

**Affected screens:** Moderation. **Aliases:** `09-moderation:MOD-04`.

**What is wrong:** CIRCLE CARE appears at the right of the Back row and again above Reports with identical styling and no additional information. The duplicate adds visual noise and an extra line to the compact queue's introductory stack.

**Expected:** One contextual eyebrow should establish the workspace, leaving Reports as the clear primary heading.

**Where (source and values):**

- `components/moderation-workspace.tsx:629` <T style={s.eyebrow}>CIRCLE CARE</T> in screenHeader
- `components/moderation-workspace.tsx:891-894` queue repeats <T style={s.eyebrow}>CIRCLE CARE</T> immediately above Reports
- `components/moderation-workspace.tsx:1016` screen: { gap: 18 }
- `components/circles-ui.tsx:550-555` eyebrow: fontSize: 12, lineHeight: 18, fontWeight: '700', letterSpacing: 1.1

**Sizes / states:** 320x568; 390x844; 1280x800; 390x844 dark. Moderator queue; Owner queue; Stress queue; Empty queue. Shared propagation is source-backed; only the named screenshots establish rendered failure.

**Evidence images:** Original 1, Original 2, Original 3. Full screenshot references are preserved in `design-findings.json`.

**Concrete fix:** Keep the eyebrow directly above Reports and suppress the screenHeader eyebrow when selectedCaseId is null; retain it in detail if desired. Do not reduce heading size or compromise the 44-point Back target to recover the space.

**Acceptance:** Re-render the affected measured widths and long-data state; verify full text/control reachability, readable role typography and no new page/internal overflow. Keep target minima, account/async guards, safe-area ownership and accessible names. Do not mark native/source-only or production/provider gaps closed from web evidence.

### DS-42 — Large report counts lack grouping for fast queue scanning

**P3 · text-size-hierarchy · rendered-confirmed · effort S**

**Affected screens:** Moderation. **Aliases:** `09-moderation:MOD-06`.

**What is wrong:** The pressure queue, detail summary and reason count display '12345 reports'. The five-digit number is readable but harder to parse quickly than a locale-grouped count; report-volume differences are the queue's primary visible differentiator.

**Expected:** Exact counts should remain available while visually grouped for rapid moderation scanning.

**Where (source and values):**

- `components/moderation-workspace.tsx:109-110` CaseRow interpolates item.reportCount directly
- `components/moderation-workspace.tsx:692-694` detail heading interpolates item.reportCount directly
- `components/moderation-workspace.tsx:747-749` reasonCount interpolates reason.count directly

**Sizes / states:** 320x568; 390x844. Stress queue; Stress detail and reason counts. Shared propagation is source-backed; only the named screenshots establish rendered failure.

**Evidence images:** Original 1, Original 2, Original 3. Full screenshot references are preserved in `design-findings.json`.

**Concrete fix:** Apply one locale-aware exact-count formatter, such as Intl.NumberFormat(locale).format(count), to caseTitle, headingCopy and reasonCount. Keep the current singular/plural branch, and do not abbreviate away the exact number required for review.

**Acceptance:** Re-render the affected measured widths and long-data state; verify full text/control reachability, readable role typography and no new page/internal overflow. Keep target minima, account/async guards, safe-area ownership and accessible names. Do not mark native/source-only or production/provider gaps closed from web evidence.

### DS-43 — Repeated category subtitles add a redundant second tier to interest rows

**P3 · text-size-hierarchy · rendered-confirmed · effort S**

**Affected screens:** Onboarding. **Aliases:** `12-onboarding:ONB-04`.

**What is wrong:** Most choices display the same word twice, such as Design / Design and Outdoors / Outdoors. The 12-point secondary tier contributes a full line without additional meaning, making a simple preference picker denser and taller. The text is readable; the issue is hierarchy and redundancy, not sub-12 text (the shared T clamps to 12).

**Expected:** Each interest should have one clear primary label; supporting copy should exist only when it provides useful distinct information.

**Where (source and values):**

- `app/onboarding.tsx:169` T style={{ fontWeight: '700' }} renders interest.label
- `app/onboarding.tsx:170-172` T style={{ color: C.secondary, fontSize: 12 }} renders interest.category
- `shared/onboarding.ts:12-39,48-64` categories repeat labels for nine choices

**Sizes / states:** 320x568; 390x844; 1280x800. interests — Outdoors, Design, Photography, Fitness, Music, Travel, Books, Gaming, Technology. Shared propagation is source-backed; only the named screenshots establish rendered failure.

**Evidence images:** Original 1, Original 2. Full screenshot references are preserved in `design-findings.json`.

**Concrete fix:** Render the category subtitle only when interest.category differs meaningfully from interest.label, or remove categories from these choice rows altogether. With no subtitle, retain minHeight: 52 and vertically center the icon/label group instead of preserving an empty second-line slot.

**Acceptance:** Re-render the affected measured widths and long-data state; verify full text/control reachability, readable role typography and no new page/internal overflow. Keep target minima, account/async guards, safe-area ownership and accessible names. Do not mark native/source-only or production/provider gaps closed from web evidence.

### DS-44 — Empty recommendations offer duplicate escape actions with competing emphasis

**P3 · text-size-hierarchy · rendered-confirmed · effort S**

**Affected screens:** Onboarding. **Aliases:** `12-onboarding:ONB-07`.

**What is wrong:** The empty card has Browse all circles and Try suggestions again, immediately followed by a separate filled Explore circles button and Edit interests. Browse and Explore execute the same finish-and-navigate operation. Two differently emphasized labels imply distinct outcomes where there are none and add unnecessary vertical controls to the compact view.

**Expected:** The empty state should offer one clearly prioritized route out plus a subordinate retry and edit action.

**Where (source and values):**

- `app/onboarding.tsx:679-684` title='Browse all circles', secondary, onPress={() => void finishAndNavigate('circles')}
- `app/onboarding.tsx:685-699` minHeight: 44 'Try suggestions again'
- `app/onboarding.tsx:724-737` footer title='Explore circles' with finishAndNavigate('circles') when joinedPublicCircles.length is zero
- `app/onboarding.tsx:738-750` minHeight: 44 'Edit interests'

**Sizes / states:** 320x568; 390x844; 1280x800. successful empty circle recommendations. Shared propagation is source-backed; only the named screenshots establish rendered failure.

**Evidence images:** Original 1, Original 2, Original 3. Full screenshot references are preserved in `design-findings.json`.

**Concrete fix:** Remove the in-card Browse all circles button in the empty branch and keep the footer primary action, optionally label it 'Browse all circles' consistently. Keep retry within the explanatory card and Edit interests below the primary CTA. Preserve one finish operation and its existing account/busy guards.

**Acceptance:** Re-render the affected measured widths and long-data state; verify full text/control reachability, readable role typography and no new page/internal overflow. Keep target minima, account/async guards, safe-area ownership and accessible names. Do not mark native/source-only or production/provider gaps closed from web evidence.

### DS-45 — Normal confirmation unexpectedly switches to a three-column social layout

**P3 · responsive-wide · rendered-confirmed · effort S**

**Affected screens:** Account confirmation. **Aliases:** `11-account:ACC-08`.

**What is wrong:** Normal confirmation shows community recommendations, promotional cards and a narrow center column, whereas invalid confirmation, reset, connection and account-security forms omit the right social sidebar. The confirmation task is visually diluted and its horizontal balance changes depending on link state. Nothing is overlapped or clipped.

**Expected:** Transactional email-link states should use a consistent focused account layout across valid/invalid and signed-in/guest branches.

**Where (source and values):**

- `app/account/confirmed.tsx:48` AppShell title="Email confirmation" leaves sidebar default true
- `components/app-shell.tsx:105` sidebar=true default; lines 448-466 render community sidebar
- `app/account/confirmed.tsx:30` invalid-provider branch uses sidebar={false}
- `app/account/reset.tsx:90` and app/account/email.tsx:169 account form branches use sidebar={false}

**Sizes / states:** 1280x800. Normal guest confirmation; Already signed-in confirmation. Shared propagation is source-backed; only the named screenshots establish rendered failure.

**Evidence images:** Original 1, Original 2, Original 3. Full screenshot references are preserved in `design-findings.json`.

**Concrete fix:** Pass sidebar={false} on the normal AppShell at line 48, matching the provider-error branch and other account forms. Optionally share the same bounded account frame for normal and invalid confirmation states rather than switching chrome by outcome.

**Acceptance:** Re-render the affected measured widths and long-data state; verify full text/control reachability, readable role typography and no new page/internal overflow. Keep target minima, account/async guards, safe-area ownership and accessible names. Do not mark native/source-only or production/provider gaps closed from web evidence.

## 5. Per-screen summary —22 route files

Counts are canonical **screen incidences**, so shared issues appear on multiple rows; do not sum this table to derive the global finding total. The worst shared rail issue is conditional on short-wide height. A screen with no route-local issue can still inherit root maintenance risk. This table distinguishes those shared conditions from ordinary-phone observations.

| Screen | Route file | Worst issue / route-local context | P1 | P2 | P3 |
| --- | --- | --- | --- | --- | --- |
| Home | `app/(tabs)/index.tsx` | DS-01 Short-wide navigation rail hides Share a moment with no recovery scroll; route-local: DS-02 Unbroken PostCard author names escape their column and are clipped | 2 | 6 | 5 |
| Discover | `app/(tabs)/discover.tsx` | DS-01 Short-wide navigation rail hides Share a moment with no recovery scroll; route-local: DS-02 Unbroken PostCard author names escape their column and are clipped | 2 | 10 | 4 |
| Circles | `app/(tabs)/circles.tsx` | DS-01 Short-wide navigation rail hides Share a moment with no recovery scroll; route-local: DS-13 Full-width 16:9 covers dominate the wide directory | 1 | 8 | 2 |
| Messages | `app/(tabs)/messages.tsx` | DS-01 Short-wide navigation rail hides Share a moment with no recovery scroll; route-local: DS-21 Large unread counts have no breathing room inside their badge | 1 | 7 | 2 |
| Own profile | `app/(tabs)/profile.tsx` | DS-01 Short-wide navigation rail hides Share a moment with no recovery scroll; route-local: DS-02 Unbroken PostCard author names escape their column and are clipped | 2 | 9 | 3 |
| Person profile | `app/person/[id].tsx` | DS-01 Short-wide navigation rail hides Share a moment with no recovery scroll; route-local: DS-02 Unbroken PostCard author names escape their column and are clipped | 2 | 6 | 3 |
| Circle Home | `app/circle/[id].tsx` | DS-01 Short-wide navigation rail hides Share a moment with no recovery scroll; route-local: DS-02 Unbroken PostCard author names escape their column and are clipped | 2 | 11 | 3 |
| Chat | `app/chat/[id].tsx` | DS-01 Short-wide navigation rail hides Share a moment with no recovery scroll; route-local: DS-03 Unbroken message text escapes the bubble and loses its beginning or ending | 3 | 5 | 3 |
| Create | `app/create.tsx` | DS-05 Maintenance notice bypasses the shell frame and safe-area contract; route-local: DS-15 One processing/error state produces duplicate status panels | 0 | 7 | 1 |
| Live list | `app/live/index.tsx` | DS-01 Short-wide navigation rail hides Share a moment with no recovery scroll | 1 | 5 | 2 |
| Live session | `app/live/[id].tsx` | DS-01 Short-wide navigation rail hides Share a moment with no recovery scroll; route-local: DS-15 One processing/error state produces duplicate status panels | 1 | 7 | 3 |
| Moderation | `app/moderation/[circleId].tsx` | DS-01 Short-wide navigation rail hides Share a moment with no recovery scroll; route-local: DS-02 Unbroken PostCard author names escape their column and are clipped | 2 | 8 | 5 |
| Updates | `app/updates/index.tsx` | DS-01 Short-wide navigation rail hides Share a moment with no recovery scroll; route-local: DS-12 Activity text and setting meaning are styled at caption scale | 1 | 6 | 1 |
| Update detail | `app/updates/[id].tsx` | DS-01 Short-wide navigation rail hides Share a moment with no recovery scroll; route-local: DS-02 Unbroken PostCard author names escape their column and are clipped | 2 | 6 | 3 |
| Update preferences | `app/updates/preferences.tsx` | DS-01 Short-wide navigation rail hides Share a moment with no recovery scroll; route-local: DS-12 Activity text and setting meaning are styled at caption scale | 1 | 6 | 1 |
| Account confirmation | `app/account/confirmed.tsx` | DS-01 Short-wide navigation rail hides Share a moment with no recovery scroll; route-local: DS-45 Normal confirmation unexpectedly switches to a three-column social layout | 1 | 4 | 2 |
| Account email | `app/account/email.tsx` | DS-01 Short-wide navigation rail hides Share a moment with no recovery scroll; route-local: DS-35 Required password guidance is styled like fine-print disclosure | 1 | 6 | 3 |
| Account reset | `app/account/reset.tsx` | DS-01 Short-wide navigation rail hides Share a moment with no recovery scroll; route-local: DS-35 Required password guidance is styled like fine-print disclosure | 1 | 5 | 2 |
| Account security | `app/account/security.tsx` | DS-01 Short-wide navigation rail hides Share a moment with no recovery scroll; route-local: DS-30 Account security loses the Profile rail selection used by email connection | 1 | 6 | 1 |
| Onboarding | `app/onboarding.tsx` | DS-01 Short-wide navigation rail hides Share a moment with no recovery scroll; route-local: DS-29 Desktop interest selection remains a tall phone-style list | 1 | 7 | 3 |
| OAuth callback | `app/oauth/callback.tsx` | DS-05 Maintenance notice bypasses the shell frame and safe-area contract | 0 | 2 | 0 |
| Theme Lab | `app/dev/theme-lab.tsx` | DS-05 root notice only (conditional insets); local light/dark preview reviewed with no new local issue | 0 | 1 | 0 |

## 6. Prior audit items: fixed, still present, regressed

“Fixed” below means the earlier source mechanism is repaired and retained within the stated current web/source scope. It is not native, real-account or provider recertification. The October28 documents were actually located under `docs/`, not the originally supplied `docs/audits/` path. The later conditional-source-repair note supersedes older “open” source statuses where reviewers found current repairs.

| Status | Prior IDs / mechanism | Current conclusion |
| --- | --- | --- |
| Fixed / retained in inspected source | I-01/02; Button names/busy/disabled, Input names/ref | Shared primitives retain names, state forwarding,44/48px minima and Input ref. Native speech and save transitions not executed. |
| Fixed / retained, selected web confirmation | I-04/I-10; D26-01/02/03/04; ordinary-copy/action/initial/placeholder contrast | C.secondary#4D5948 and action#A53728 are retained. DS-32 is an independent legacy literal; DS-10 is non-text control contrast. |
| Fixed original mechanism; residual design issue | I-05 header clipping; D26-32 own-profile compact row | Header now wraps and own actions reflow. DS-07 density and DS-23 hierarchy do not prove old clipping/overflow regressed. |
| Source repaired, native limit open | I-06/07; D26-17/27; I-42/43/45 | Shell/create/callback/modal inset and scroll contracts are present. New rail height failure DS-01 and notice bypass DS-05 are distinct mechanisms. |
| Source repaired; timing/live flows not exercised | I-03; D26-13/26; I-08/09/17/20/31; D26-11/16/22/23/31 | Avatar/media fallbacks, account-scoped guards, pending/error feedback, joinedOnly and recipient gating remain. Synthetic readiness cannot certify production outcomes. |
| Fixed, within inspected web scope | I-14/15/16/18/19/21/22/23/24/25/27/28/30/32/33/46/47/48 | Search caps, named targets,16:9 media, safe hero/label reflow, profile Back/stats and44px post actions remain. New wrapping/density findings are not automatic regressions. |
| Source repaired; some current rendered confirmation | D26-05/06/07/08/09/10/12/14/15/19/20/24/25/28/29/30 | Current navigation/roles/status/form frame/Next-ref/auth-state/backplates/full-name/callback ownership mechanisms retained. DS-30 is missing new security-route mapping, not repaired email mapping regression. |
| Retained current-source repairs | D28-001 through014;016 through024 | Directory/card/dialog/auth/profile/privacy/live/status/onboarding/unread-source safeguards retained. D28-021 action rail99+ wraps in stress; source-only status is not repair execution proof. |
| Fixed local preview | I-34/35/36/37/38/39 Theme Lab; D26-18; D28-015 | Theme Lab has true route-local palettes, strong radio boundary and960px cap. Its selected dark390/1280 renders; selected dark320 remains unverified. |
| Still present shared app theme limitation | I-34 historical shared identical-palette mechanism | The app-wide C/theme configuration still maps dark to light (DS-06). This must not reopen the repaired local Theme Lab preview bug by conflating them. |
| Native conditional coverage still open | D28-025/026/028/029 and enlarged-font/keyboard variants | Current source contracts are retained where inspected, but physical modal/IME/font-scale/native tests were not performed. |
| Regressed | None supported | No prior repaired item is labelled regressed without comparable evidence. New findings and incomplete extensions are recorded under DS IDs instead. |

Each area’s complete prior-ID and coverage ledger remains part of this delivery: 01-home-feed, 02-discover, 03-circles-tab, 04-circle-page, 05-messages-chat, 06-profiles, 07-create, 08-live, 09-moderation, 10-updates, 11-account, 12-onboarding, 13-shared-chrome-type. This preserves detailed exclusions rather than silently converting unrendered branches to passes.

## 7. Recommended repair batches

Effort is relative engineering/design size: **S** is a localized component adjustment (roughly<=half day), **M** is a shared helper or coordinated screen change (roughly1–2 days), and **L** is a cross-app contract/migration (roughly3–5 days). These are estimates, not scheduling commitments, and exclude native release/device certification. The batches require owner approval; nothing is implemented by this audit.

| Batch | Scope / IDs | Effort | Acceptance |
| --- | --- | --- | --- |
| 1 — Shared tokens and role contracts | DS-06, DS-10, DS-09, DS-32, DS-33, DS-36; TYPE/SPACE semantic maps | L | One active semantic palette; measured light/dark text/control pairs; explicit roles; minima and native scaling preserved. |
| 2 — Shared geometry and containment | DS-01, DS-07, DS-02, DS-11, DS-16, DS-05 | M/L | Short-wide recoverable rail; economical320 header; full unbroken identity; one inset owner; nested margins belong to parent. |
| 3 — Chat and populated inbox | DS-03, DS-04, DS-20, DS-21, DS-22 | M | No lost long message content or offscreen Send; readable full-name disclosure; input/keyboard and target budgets remain. |
| 4 — Responsive copy rows, directory and profile | DS-08, DS-13, DS-14, DS-18, DS-19, DS-17, DS-23, DS-24 | L | Measure actual card/column widths; primary identity before tools; no forced tiny labels; wide scanning and compact disclosure. |
| 5 — Live/create, moderation, activity, account/onboarding | DS-27, DS-15, DS-26, DS-28, DS-12, DS-29, DS-30 and remaining P3 items | M/L | One status owner; error recovery spacing; declared native evidence follow-up; meaningful activity/helper hierarchy and contextual navigation. |
| 6 — Evidence follow-up, not a code-only closure | All DS IDs, especially native/keyboard/source-only subcases | L | Complete375/430/768 and coherent dark sweeps; native iOS/Android/font-scale/IME/device-safe-area audits only under separate controlled authorization. |

Stage shared contracts before screen work, but do not delay the small P1 chat-input fix while a large theme migration is designed. Changes to camera/live transport, account security, providers or production data are outside this design repair scope. Preserve prior account-generation fences, async state guards and authorization paths. Reuse this register for approved patches and keep all native/provider/save gaps explicit.

## 8. Coverage and limits

### What was actually rendered

The saved primary manifest now contains all22 requested route files, so the earlier in-progress gaps for Live, Moderation, OAuth, Onboarding, Person and Updates are superseded **for the primary320/390/1280 light matrix only**. Member/owner Circle and unlinked security captures are present. Guest captures load actual public data through guarded same-origin GETs; guest chat/activity private identifiers render gates only. No public real live session was returned, so live-session media coverage is synthetic error/joining/awaiting-lease UI, not an active real broadcast.

Synthetic signed-in fixtures terminate every API request locally and fabricate actor/content/roles/readiness, with `.invalid` values and clearly labelled placeholder media. Normal, long-name/count/URL and independent empty states are source-rendered layouts, not database fixtures or real-account journeys. Local dialogs/tab selections were exercised without invoking mutations. Some guests remained loading; some requested-dark entries had unresolved theme markers; failed selectors/hydration attempts are retained and not product defects or successful state coverage.

| Primary viewport / scheme | Primary scenes | Status |
| --- | --- | --- |
| 320×568 light | 70 | Rendered; initial and available bottom companions. |
| 390×844 light | 70 | Rendered; initial and available bottom companions. |
| 1280×800 light | 50 | Rendered; initial and available bottom companions. |
| 375×667 light | 0 in manifest | Requested but not delivered in the global sweep. |
| 430×932 light | 0 in manifest | Requested but not delivered in the global sweep. |
| 768×1024 light | 0 in manifest | Requested but not delivered in the global sweep. |
| 390×844 dark | Not in primary count | Scoped reviewer supplemental probes; not a uniform all-state matrix. |
| 900×568 /1280×568 light | Supplemental shared-chrome probes | Direct proof of short-wide rail recovery failure. |

The existing `capture/verification.json` is an earlier264-entry snapshot covering13 routes, whereas the final saved manifest has452 entries/22 routes. This report does **not** reuse that stale `ok:true` as a final full-matrix verification. The consolidation independently checked all452 referenced PNG/JSON paths are present and aggregated190 primary metric files; no new browser assertions were run. Supplemental records have mixed accepted subsets and preserved failures, recorded separately in the register. Their counts are not summed into one inflated total.

### Not covered

No native iOS/Android rendering, physical device, OS Dynamic Type/font scaling, actual native Yoga/font fallback, real notch/landscape safe areas, real IME/keyboard, VoiceOver/TalkBack speech, native touch propagation or release build was tested. There was no real sign-in/signup/account creation, follow/join/post/send/upload, password operation, email delivery, provider exchange, successful camera/microphone/WebRTC/TURN/host/viewer lease, production data change or publication. Loading/error/retained-pagination/success states and unvisited tabs/dialogs are not comprehensively rendered; each area ledger identifies its exact gaps.

Full-page PNGs do not reveal an entire React Native internal ScrollView. Initial and bottom snapshots are positional companions; mid-list or collapsed/virtualized content can be absent. Metrics are candidate signals, not certification: document overflow zero can coexist with clipping, badge overlaps can be intentional, cursor inheritance can make nested glyphs look like undersized targets, and image/gradient contrast is deliberately excluded. The app itself and its already-running Metro/API were untouched during this consolidation.

## Appendix A. De-duplication and evidence decisions

Every reviewer local_id is retained as an area-prefixed alias in the JSON/register; aliases are not additional findings. No delivered local observation was silently dropped. The consolidation decisions are as follows.

| Decision | Reason |
| --- | --- |
| All four P1 mechanisms retained | The saved screenshots were opened directly and source lines checked. Rail creation is absent with no scrolling surface; PostCard name clips; chat messages lose ends; Send extends offscreen. |
| ACC-03 P2→P3, merged with HF-08/ACC-04 | Visible text and targets remain usable. The common omission is child textAlign:center inside a centered container; alignment polish does not warrant major-severity counting. |
| Control boundaries:07-02 P3 joins ACC-02/ONB-02 P2 | One decorative C.border token drives faint fields/outlined actions/unchecked indicators. Canonical severity reflects meaningful controls, not a claim every decorative border must pass3:1. |
| Native07-04 retained source-only;07-05 source-only within duplicate-status pattern | Concrete simultaneous source branches/insets support the observations, but no native preview/finalizing execution is invented. |
| SC-06 +SC-07 combined atP2 | One missing root frame/inset contract creates rendered gutter inconsistency and conditional native intrusion risk. Zero-inset web pictures cannot establish actual notch clipping. |
| Repeated dark findings combined; MOD-05 reclassified | Missing scheme response is a theme-consistency issue. It does not certify low contrast on light surfaces. Theme Lab local preview is explicitly excluded. |
| Row-pressure observations combined with subcases | The same side-by-side copy/action/metadata pattern lacks a readable-width budget. Source paths and different thresholds remain recorded for every consumer. |
| Own-profile action staircase merged with detached avatar | Both follow from the same preceding management-stack composition. Consistent widths are part of a subordinate action-group repair. |
| UPD-05 remains separate from P1 author clipping | Vertical centering of a tall wrapped identity and unbounded horizontal min-content are independent mechanisms, even though both live in PostCard. |
| Intentional metric flags rejected as defects | Avatar/ring/badge overlays, scroll strips, deliberate previews, root-bounded internal clipping candidates, icon font sizes and inherited target children are not blanket overlap/small-copy/target findings. |
| Fixture@@ handle spelling excluded | Fixture handles include a leading@, whereas server normalization removes it; this is fabricated-data shape, not confirmed production rendering defect. |
| No historical regressions asserted | Incomplete newer-route mapping and residual density are new/incomplete design cases, not proof that an earlier repaired mechanism regressed. |

### Complete alias map

| Original area-prefixed local ID | Canonical ID |
| --- | --- |
| 01-home-feed:HF-01 | DS-02 |
| 01-home-feed:HF-02 | DS-17 |
| 01-home-feed:HF-03 | DS-07 |
| 01-home-feed:HF-04 | DS-08 |
| 01-home-feed:HF-05 | DS-06 |
| 01-home-feed:HF-06 | DS-33 |
| 01-home-feed:HF-07 | DS-34 |
| 01-home-feed:HF-08 | DS-36 |
| 02-discover:DISC-01 | DS-07 |
| 02-discover:DISC-02 | DS-08 |
| 02-discover:DISC-03 | DS-02 |
| 02-discover:DISC-04 | DS-31 |
| 02-discover:DISC-05 | DS-06 |
| 02-discover:DISC-06 | DS-33 |
| 02-discover:DISC-07 | DS-32 |
| 03-circles-tab:C03-01 | DS-07 |
| 03-circles-tab:C03-02 | DS-13 |
| 03-circles-tab:C03-03 | DS-37 |
| 03-circles-tab:C03-04 | DS-14 |
| 03-circles-tab:C03-05 | DS-06 |
| 03-circles-tab:C03-06 | DS-32 |
| 04-circle-page:CIRCLE-01 | DS-02 |
| 04-circle-page:CIRCLE-02 | DS-07 |
| 04-circle-page:CIRCLE-03 | DS-18 |
| 04-circle-page:CIRCLE-04 | DS-19 |
| 04-circle-page:CIRCLE-05 | DS-08 |
| 04-circle-page:CIRCLE-06 | DS-06 |
| 05-messages-chat:05-01 | DS-04 |
| 05-messages-chat:05-02 | DS-03 |
| 05-messages-chat:05-03 | DS-07 |
| 05-messages-chat:05-04 | DS-20 |
| 05-messages-chat:05-05 | DS-21 |
| 05-messages-chat:05-06 | DS-39 |
| 05-messages-chat:05-07 | DS-22 |
| 05-messages-chat:05-08 | DS-06 |
| 06-profiles:06-PRO-01 | DS-23 |
| 06-profiles:06-PRO-02 | DS-23 |
| 06-profiles:06-PRO-03 | DS-24 |
| 06-profiles:06-PRO-04 | DS-33 |
| 06-profiles:06-PRO-05 | DS-06 |
| 06-profiles:06-PRO-06 | DS-32 |
| 07-create:07-01 | DS-25 |
| 07-create:07-02 | DS-10 |
| 07-create:07-03 | DS-38 |
| 07-create:07-04 | DS-26 |
| 07-create:07-05 | DS-15 |
| 07-create:07-06 | DS-06 |
| 08-live:08-live-01 | DS-27 |
| 08-live:08-live-02 | DS-15 |
| 08-live:08-live-03 | DS-08 |
| 08-live:08-live-04 | DS-33 |
| 08-live:08-live-05 | DS-06 |
| 08-live:08-live-06 | DS-40 |
| 09-moderation:MOD-01 | DS-28 |
| 09-moderation:MOD-02 | DS-16 |
| 09-moderation:MOD-03 | DS-08 |
| 09-moderation:MOD-04 | DS-41 |
| 09-moderation:MOD-05 | DS-06 |
| 09-moderation:MOD-06 | DS-42 |
| 10-updates:UPD-01 | DS-07 |
| 10-updates:UPD-02 | DS-08 |
| 10-updates:UPD-03 | DS-12 |
| 10-updates:UPD-04 | DS-12 |
| 10-updates:UPD-05 | DS-11 |
| 10-updates:UPD-06 | DS-06 |
| 10-updates:UPD-07 | DS-32 |
| 11-account:ACC-01 | DS-08 |
| 11-account:ACC-02 | DS-10 |
| 11-account:ACC-03 | DS-36 |
| 11-account:ACC-04 | DS-36 |
| 11-account:ACC-05 | DS-35 |
| 11-account:ACC-06 | DS-06 |
| 11-account:ACC-07 | DS-30 |
| 11-account:ACC-08 | DS-45 |
| 12-onboarding:ONB-01 | DS-08 |
| 12-onboarding:ONB-02 | DS-10 |
| 12-onboarding:ONB-03 | DS-29 |
| 12-onboarding:ONB-04 | DS-43 |
| 12-onboarding:ONB-05 | DS-09 |
| 12-onboarding:ONB-06 | DS-06 |
| 12-onboarding:ONB-07 | DS-44 |
| 12-onboarding:ONB-08 | DS-32 |
| 13-shared-chrome-type:SC-01 | DS-01 |
| 13-shared-chrome-type:SC-02 | DS-07 |
| 13-shared-chrome-type:SC-03 | DS-08 |
| 13-shared-chrome-type:SC-04 | DS-06 |
| 13-shared-chrome-type:SC-05 | DS-32 |
| 13-shared-chrome-type:SC-06 | DS-05 |
| 13-shared-chrome-type:SC-07 | DS-05 |

## Appendix B. Deliverables and validation

The full canonical findings JSON preserves every alias, screen, source location, observation, expected behavior, fix and image reference. The [design register](design-register.json) records exact coverage and open source outcomes. Typography/spacing aggregates and consolidation evidence decisions make the counting and P1 checks reproducible.

The register uses the validator’s actual accepted evidence kinds/statuses (`web_synthetic`, `source_contract`, `metadata_only`; `passed`/`failed`), rather than the illustrative `rendered_web`/`completed` labels, which this validator does not accept. A passed inspection/capture run does not mean a repaired finding. All DS outcomes remain `open`. The command used is `python3 -B the register validator design-register.json`, without `--require-source-complete`. Validator output is saved separately after generation and is metadata validation only.

### Actual register validator result

The required validator exited successfully: 45 canonical rows, all 89 aliases retained, zero metadata errors, and zero source outcomes marked repaired. Its exact output follows. This validates the register metadata only, not implementation, native behavior or live readiness.

```json
{
  "valid": true,
  "errors": [],
  "summary": {
    "expected_canonical": 45,
    "aliases": 89,
    "rows": 45,
    "source_repaired": 0,
    "recorded_runs": 19,
    "passed_by_kind": {
      "ci": 0,
      "container": 0,
      "http_provider_mock": 0,
      "live_provider": 0,
      "metadata_only": 2,
      "mocked_unit": 0,
      "native_device": 0,
      "source_contract": 1,
      "sql_fixture": 0,
      "unit_mixed": 0,
      "web_synthetic": 12
    },
    "note": "Metadata validation only; no test execution, native verification, live readiness or checkpoint inferred."
  }
}
```

The output is also saved as register-validator-output.json. Final checks found no missing image/report links or register source paths. The report contains 12 embedded original screenshots.

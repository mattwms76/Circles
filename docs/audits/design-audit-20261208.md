# Circles — all-screen design audit

**Date:** 8 December 2026 (Europe/London)  
**Pinned source:** `165118f787356728473c33d59da74ca415823e76`  
**Tree:** `abeb3d80ddf7a4b9dd0ef4f3a2575c0f635feb16`  
**Status:** Read-only audit. No product code was changed for this report.  
**Identity preserved:** warm editorial Circles palette (coral / cream / sage), light-only.

## Method

- Source review of every production route under `app/` plus shared shell, chrome, overlays and primary screen components.
- Criteria: visual consistency with `components/circles-ui.tsx`, `lib/circles-theme.ts`, `lib/ui-scales.ts` and `components/app-shell.tsx`; gutters and safe-area ownership; typography floors (≥12px reading text; form inputs 16px); touch frames ≥44px; long-text resilience; token contrast; loading / empty / error / pending / success branches; keyboard and overlay clearance; control labels.
- Guest browser capture was attempted at 390×844 and 1440×1000 against local Metro (`scripts/capture-design-audit.py` and a warm re-pass). Metro SSR repeatedly surfaced `Requiring unknown module "909"` / blank white frames, so **no rendered conformance claim** is made. Where the DOM did settle, document width matched the viewport and no sub-44px interactive frames were measured.
- Evidence classes: **source-confirmed** (defect visible in source), **conditional** (likely under locale / fontScale / device keyboard), **untested-runtime** (needs signed-in or native exercise).

Non-production `app/dev/theme-lab.tsx` is excluded.

## Screen coverage

| Surface | Route | Evidence |
|---|---|---|
| Home feed | `app/(tabs)/index.tsx` | source; guest capture attempted |
| Discover | `app/(tabs)/discover.tsx` | source; guest capture attempted |
| Circles browse | `app/(tabs)/circles.tsx` | source; guest capture attempted |
| Messages inbox | `app/(tabs)/messages.tsx` | source; guest capture attempted |
| Own profile | `app/(tabs)/profile.tsx` | source; guest capture attempted |
| Circle detail | `app/circle/[id].tsx` | source |
| Chat | `app/chat/[id].tsx` | source |
| Compose | `app/create.tsx` | source; guest capture attempted |
| Live lobby | `app/live/index.tsx` | source; guest capture attempted |
| Live session | `app/live/[id].tsx` | source |
| Person profile | `app/person/[id].tsx` | source; guest capture attempted |
| Post detail | `app/post/[id].tsx` | source |
| Stories viewer | `app/stories/[authorId].tsx` | source |
| Connections | `app/connections/[id].tsx` | source |
| Onboarding | `app/onboarding.tsx` | source |
| OAuth callback | `app/oauth/callback.tsx` | source; guest capture attempted |
| Account email | `app/account/email.tsx` | source |
| Account confirmed | `app/account/confirmed.tsx` | source |
| Account reset | `app/account/reset.tsx` | source |
| Account security | `app/account/security.tsx` | source |
| Account graduation | `app/account/graduation.tsx` | source |
| Updates inbox | `app/updates/index.tsx` | source |
| Update detail | `app/updates/[id].tsx` | source |
| Updates preferences | `app/updates/preferences.tsx` | source |
| Moderation workspace | `app/moderation/[circleId].tsx` | source |
| Shared shell / tabs / overlays | `components/app-shell.tsx`, `app/(tabs)/_layout.tsx`, login / welcome | source |

**25 production routes + shared chrome.** Prior October 2026 audits covered 12–19 routes; this pass includes the later account, updates, stories, connections and moderation surfaces.

## Executive summary

Shared primitives are mostly in good shape: `TYPE` floors at 12px, shared `Button` / `IconButton` / `Pill` aim at 44–48px frames, chat bubbles wrap long tokens, live lobby thumbs use 16:9, and OAuth missing-parameter recovery still has a return action.

The remaining defects cluster in four places:

1. **Cover / placeholder contrast and empty media** on circle cards and circle detail.
2. **Keyboard and overflow** on live chat, chat search, reply previews and comment sheets.
3. **Safe-area ownership** on the signed-out welcome and account recovery frames (double top inset under `AppShell`).
4. **Status / recovery gaps** on graduation load failure, crossed password/logout request state, and a few error surfaces that skip `StatusMessage`.

**Deduplicated register:** **34 findings** — **12 high**, **20 medium**, **2 low**.  
**0 high findings were observed as rendered browser defects** (guest capture was blocked). All highs are source-confirmed.

Sampled token contrast (sRGB relative luminance):

| Pair | Ratio | Note |
|---|---|---|
| `C.ink` on `C.soft` | 13.46:1 | Passes AA/AAA for body |
| `C.action` on `C.paper` | 6.61:1 | Passes AA |
| `C.coral` on `C.paper` | 3.30:1 | Fails AA for body/error text |
| `C.onInk` on `C.soft` | 1.11:1 | Fails (cover initial) |
| `C.onInk` on `C.sage` | 1.18:1 | Fails (cover initial) |
| `C.bg` on `C.paper` | 1.06:1 | Control fill without border is nearly invisible |

## Prioritized findings

### High

| ID | Screen | Evidence | Problem | Repair |
|---|---|---|---|---|
| D26-01 | Circles browse / Discover (`CircleCard`) | source-confirmed | Cover-less placeholder paints `C.onInk` (#FFF) on `circle.color \|\| C.soft` / sage (~1.1:1). | Choose ink from background luminance (`C.ink` on light fills). |
| D26-02 | Circle detail cover | source-confirmed | `CircleCover` always mounts `Image` with `uri: group.image`, including empty string; cards already use a colour+initial placeholder. | Gate media like `CircleCard`; show placeholder when image is empty. |
| D26-03 | Circle detail CTAs | source-confirmed | Joined state forces three `flex: 1` buttons in a non-wrapping row; `narrowActions` exists for manage rows but not these CTAs. | Stack or wrap when narrow (same pattern as manage actions). |
| D26-04 | Live session composer | source-confirmed | Live chat `TextInput` sits inside the page `ScrollView` without keyboard-aware pinning (chat already pins its composer). | Pin the composer outside the transcript scroller. |
| D26-05 | Chat search | source-confirmed | Search hits render in a non-scrolling `View` (up to 30 rows) and can clip under the composer. | Use a flex `FlatList` / `ScrollView` for results. |
| D26-06 | Chat reply preview | source-confirmed | Reply preview shows full text with no clamp while drafts allow large bodies. | Clamp to 1–2 lines with ellipsis. |
| D26-07 | Messages inbox a11y | source-confirmed | Unread `accessibilityValue` hardcodes English `"N unread message(s)"` while the zero case uses `t()`. | Localize through catalog keys. |
| D26-08 | Signed-out welcome | source-confirmed | Full-screen welcome uses fixed vertical padding and no safe-area insets. | Apply safe-area insets (or SafeAreaView edges). |
| D26-09 | Account reset / confirmed / security frame | source-confirmed | `EmailRecoveryFrame` adds `paddingTop: insets.top + 12` while `AppShell` already owns top inset → double clearance. | Own top inset in one layer only. |
| D26-10 | Account email | source-confirmed | Standalone `EmailAuthForm` repeats the same double top-inset pattern under `AppShell`. | Drop inset-based top padding when mounted under the shell. |
| D26-11 | Account security | source-confirmed | Password change and “sign out everywhere” share one `useEmailRecoveryRequest`; a leftover password error contaminates logout copy. | Separate request/error state per action. |
| D26-12 | Account graduation | source-confirmed | Load-error `Empty` has title/text only—no Try again action. | Wire `action` / `onAction` to `status.refetch()`. |

### Medium

| ID | Screen | Evidence | Problem | Repair |
|---|---|---|---|---|
| D26-13 | Tab roots via AppShell | source-confirmed | Tab bar and shell scroll content both add bottom safe-area padding. | Smaller content bottom inset on tab routes. |
| D26-14 | Home / post comments sheet | conditional | Comment composer sits inside the sheet `ScrollView` under `KeyboardAvoidingView`. | Pin composer below the scroll region. |
| D26-15 | Discover people header | source-confirmed | “People to know” row has no wrap / `minWidth: 0` / ellipsis. | Allow wrap or clamp the title. |
| D26-16 | Post captions | conditional | Card `overflow: "hidden"` plus caption without identity overflow wrap can clip long tokens (esp. web). | Apply shared overflow wrap to caption body. |
| D26-17 | Circle / card covers | source-confirmed | Cover `Image`s omit unavailable/fallback labels on load failure. | Pass unavailable label or fall back to colour+initial. |
| D26-18 | Live chat field | source-confirmed | No `controlBorder`; `C.bg` on `C.paper` is ~1.06:1 so the control edge disappears. | Match chat composer border tokens. |
| D26-19 | Live chat field | source-confirmed | No `maxLength` on live chat input. | Cap consistently with messaging limits. |
| D26-20 | Create media preview | source-confirmed | Selected photo uses fixed height 210, not shared `aspectRatio: 1.38`. | Use width 100% + aspect ratio 1.38. |
| D26-21 | Create video preview | source-confirmed | Local video preview uses fixed height 260. | Prefer shared aspect-ratio frame. |
| D26-22 | Profile / person cover | source-confirmed | Cover fixed height 150; extreme wide-crop on large widths. | Responsive aspect ratio (keep avatar overlap). |
| D26-23 | Live schedule panels | source-confirmed | Upcoming/circle schedule queries have no loading/error UI. | Show Loading / retry Empty. |
| D26-24 | Messages timestamp column | conditional | Hard `width: 44` can clip localized relative times at larger fontScale. | `minWidth` + ellipsis/flex. |
| D26-25 | Connections remove | source-confirmed | Remove uses `disabled` while pending but never `loading`. | Set `loading` on the in-flight row. |
| D26-26 | Live chat rows / errors | source-confirmed | Long tokens lack chat wrap discipline; admin/schedule errors use `C.coral` (~3.3:1) instead of `StatusMessage` / `C.action`. | Shared wrap + StatusMessage error tone. |
| D26-27 | Chat in-bubble quotes | source-confirmed | Reply quotes are uncapped inside bubbles. | Clamp to 2–3 lines. |
| D26-28 | Update detail appeal | source-confirmed | Appeal field bypasses shared `Input`; failure is plain secondary text. | Shared `Input` + `StatusMessage tone="error"`. |
| D26-29 | Moderation note input | source-confirmed | Note input `fontSize: 15` below shared form 16px contract. | Use 16 / shared form metrics. |
| D26-30 | Updates / moderation / login scrim | source-confirmed | Editorial hex colours and login scrim bypass palette tokens. | Map to `C.*` or extend the palette once. |
| D26-31 | Account confirmed / graduation chrome | source-confirmed | Success/idle confirmed and graduation lack in-content back/continue; `/account` omitted from shell escape routes. | Explicit return CTA or shell escape. |
| D26-32 | Push permission card | source-confirmed | Enable path has no catch/error UI. | StatusMessage + retry on register failure. |

### Low

| ID | Screen | Evidence | Problem | Repair |
|---|---|---|---|---|
| D26-33 | Stories viewer chrome | source-confirmed | Route `contentStyle` hardcodes `#171A18` while the stage uses `C.ink`. | Align with one stage token. |
| D26-34 | Stories author header / circle events form | source-confirmed / conditional | Author copy lacks `minWidth: 0` / ellipsis; events form relies only on shell keyboard insets. | Clamp author text; scroll focused field into view. |

## What is already solid

- Shared type scale floors reading text at 12px (`lib/ui-scales.ts` `textMetrics`).
- Shared `IconButton` / primary buttons keep ≥44–48px frames in the primitive layer.
- Chat composer is pinned and keyboard-aware; OAuth missing-parameter state still offers recovery.
- Live lobby thumbnails use 16:9; post media cards share aspect ratio 1.38 in the post-card path.
- Circle directory cards already avoid empty-uri covers (detail cover does not yet).
- Updates inbox gates and most moderation empty/error paths include retry actions.
- Guest captures that did paint showed **no document-level horizontal overflow** and **no measured sub-44px controls**.

## Coverage gaps (explicit)

- Authenticated populated feed, inbox, chat, live host/viewer, moderation queue and profile editor — **untested-runtime**.
- Physical iOS/Android keyboard, notch safe areas, VoiceOver/TalkBack order, and `fontScale` ≥1.3 — **untested-runtime**.
- Stable guest browser screenshots — **blocked** by Metro SSR `unknown module "909"` / blank frames in this environment. Raw capture artifacts were kept outside Git under `/tmp/circles-design-audit-20261208*`.
- Formal full-palette WCAG sweep beyond the sampled pairs above was not run.
- Spanish / large-copy locales beyond the conditional rows above were not exercised.

## Recommended repair order

1. **Contrast and media:** D26-01, D26-02, D26-17, D26-18, D26-26 (token/error contrast).  
2. **Narrow layout crush:** D26-03, D26-06, D26-15, D26-27.  
3. **Keyboard / overflow:** D26-04, D26-05, D26-14, D26-19.  
4. **Safe-area ownership:** D26-08, D26-09, D26-10, D26-13.  
5. **Status / recovery / a11y:** D26-07, D26-11, D26-12, D26-28–D26-32.  
6. **Media geometry consistency:** D26-20–D26-22.  
7. **Low polish:** D26-33, D26-34.

No production fixtures, logins, provider activation or publication were part of this audit.

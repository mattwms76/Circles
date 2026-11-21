# Circles design fixes, grouped into phases

All 45 issues from the 11 Nov 2026 design audit, ordered as the report's repair batches. Every issue appears exactly once. The two issues the batches didn't place (DS-25 and DS-31) and the unplaced P3 items have been assigned to the closest matching phase. Batch 5 is split into three smaller phases (5–7).

P1 = serious (content or an action is lost), P2 = moderate, P3 = polish. Effort: S ≈ half a day, M ≈ 1–2 days, L ≈ 3–5 days. Phases 5–7 have rough estimates of my own; the rest come from the report's batches.

The four P1s are geometry fixes that don't depend on phase 1. DS-04 (chat Send) can ship right away.

## Phase 1 — Shared colours, type and spacing tokens (L)

This phase also adds the type scale and spacing scale proposed in section 2 of the report, so later phases can use them.

| ID | Severity | Issue | Where |
| --- | --- | --- | --- |
| DS-06 | P2 | Dark mode is detected, but the app keeps the light colours | All screens |
| DS-09 | P2 | Disabled main buttons look stronger than enabled ones | Most screens with actions |
| DS-10 | P2 | Input and control borders use a faint decorative colour | Create, account, onboarding, Discover, Circles, Messages, Chat, profile, circle page |
| DS-31 | P2 | Live-card titles are body-text size instead of card-title size | Discover |
| DS-32 | P3 | Desktop menu copyright uses a faint old text colour | Most screens (desktop) |
| DS-33 | P3 | The "LIVE" label on avatars is only 7px | Wherever avatars show live status |
| DS-34 | P3 | Comment timestamps pick up the name's bold weight and wrap onto their own line | Wherever posts appear |
| DS-36 | P3 | Centred containers don't centre their wrapped text | Home, account email |

## Phase 2 — Shared layout and containment (M/L)

| ID | Severity | Issue | Where |
| --- | --- | --- | --- |
| DS-01 | P1 | On short, wide desktop windows the left menu can't scroll, so "Share a moment" is hidden | Most screens (desktop) |
| DS-02 | P1 | Long unbroken author names run out of the post card and get cut off | Wherever posts appear |
| DS-05 | P2 | Maintenance banner ignores the app frame and safe areas | All screens |
| DS-07 | P2 | Signed-in header takes two uneven rows on small phones | Most signed-in screens |
| DS-11 | P2 | Long author blocks misalign the avatar and the options button | Wherever posts appear |
| DS-16 | P2 | Post cards placed inside other pages keep their feed margin (double spacing) | Moderation, circle page |

## Phase 3 — Chat and inbox (M)

| ID | Severity | Issue | Where |
| --- | --- | --- | --- |
| DS-03 | P1 | Long messages spill out of their bubble, losing the start or end | Chat |
| DS-04 | P1 | Chat input pushes Send partly off-screen at 320px | Chat |
| DS-20 | P2 | A long chat title turns the fixed thread header into a large card | Chat |
| DS-21 | P2 | Large unread counts are cramped inside their badge | Messages |
| DS-22 | P2 | The inbox intro takes more space than the conversation list on short phones | Messages |
| DS-39 | P3 | Received-message avatars line up with timestamps instead of the bubble | Chat |

## Phase 4 — Home, directory, circle page and profile (L)

| ID | Severity | Issue | Where |
| --- | --- | --- | --- |
| DS-08 | P2 | Text-and-button rows have no minimum text width, so copy gets squashed | Most screens |
| DS-13 | P2 | Full-width 16:9 cover images dominate the wide directory | Circles, Discover |
| DS-14 | P2 | Long circle names with the same start lose the part that tells them apart | Circles, Discover |
| DS-17 | P2 | A long first name stretches a moment tile into a mostly empty half-screen | Home |
| DS-18 | P2 | On phones, the hero and intro push circle content too far down | Circle page |
| DS-19 | P2 | Circle section tabs run off the edge with no visible scroll cue | Circle page |
| DS-23 | P2 | Own-profile management buttons push the avatar and name aside | Own profile |
| DS-24 | P2 | Edit-profile dialog stretches almost full height with a large blank area | Own profile |
| DS-37 | P3 | Member count sits at the top of the card footer instead of beside the button | Circles, Discover |

## Phase 5 — Create and live (M)

| ID | Severity | Issue | Where |
| --- | --- | --- | --- |
| DS-15 | P2 | A single processing or error state shows two status panels | Live session, Create |
| DS-25 | P2 | Desktop composer header ignores the form column's margins | Create |
| DS-26 | P2 | Native video preview loses the recorder card's side margins (seen in code only) | Create |
| DS-27 | P2 | Compact player badge overlaps the centred status label | Live session |
| DS-38 | P3 | Web media guidance is repeated before the upload button | Create |
| DS-40 | P3 | Unavailable video still shows empty playback controls | Live session |

## Phase 6 — Moderation and activity (S/M)

| ID | Severity | Issue | Where |
| --- | --- | --- | --- |
| DS-12 | P2 | Activity text and setting descriptions are styled as small captions | Updates, update preferences, circle page |
| DS-28 | P2 | Decision buttons wrap into cramped two-line blocks on normal phones | Moderation |
| DS-41 | P3 | The "CIRCLE CARE" label is repeated in two adjacent headers | Moderation |
| DS-42 | P3 | Large report counts show without separators ("12345 reports" instead of "12,345") | Moderation |

## Phase 7 — Account and onboarding (M)

| ID | Severity | Issue | Where |
| --- | --- | --- | --- |
| DS-29 | P2 | On desktop, interest selection stays a tall phone-style list | Onboarding |
| DS-30 | P2 | Account security doesn't highlight Profile in the desktop menu (email connection does) | Account security |
| DS-35 | P3 | Required password rules are styled like fine print | Account email, password reset, sign-in dialog |
| DS-43 | P3 | Repeated category subtitles add an unneeded second line to interest rows | Onboarding |
| DS-44 | P3 | Empty recommendations offer two buttons that do the same thing, styled differently | Onboarding |
| DS-45 | P3 | The confirmation page unexpectedly switches to a three-column social layout | Account confirmation |

## Phase 8 — Verification follow-up (no new issues)

- Capture the widths that weren't covered: 375, 430 and 768px.
- Run a full dark-mode sweep once DS-06 is fixed.
- Re-run the capture tool after each phase to confirm its fixes (`tools/capture.py` in the audit folder).
- Check native iOS and Android with system font scaling, the keyboard and real safe areas. This needs separate approval.

## Totals

| Phase | P1 | P2 | P3 | Total |
| --- | --- | --- | --- | --- |
| 1 — Tokens and type | 0 | 4 | 4 | 8 |
| 2 — Shared layout | 2 | 4 | 0 | 6 |
| 3 — Chat and inbox | 2 | 3 | 1 | 6 |
| 4 — Home, directory, circle, profile | 0 | 8 | 1 | 9 |
| 5 — Create and live | 0 | 4 | 2 | 6 |
| 6 — Moderation and activity | 0 | 2 | 2 | 4 |
| 7 — Account and onboarding | 0 | 2 | 4 | 6 |
| **All** | **4** | **27** | **14** | **45** |

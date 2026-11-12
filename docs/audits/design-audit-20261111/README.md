# Design audit, 11 November 2026

This folder holds the design and layout audit of the Circles app and the record of its remediation.

| File | Contents |
| --- | --- |
| [circles-design-audit.md](circles-design-audit.md) | The full audit: 45 findings (DS-01 to DS-45) across all 22 routes at six widths, with evidence, expected behaviour and the repair record |
| [design-fix-phases.md](design-fix-phases.md) | The findings grouped into the eight remediation phases |
| [design-register.json](design-register.json) | The machine-readable register: each finding's screens, evidence, fix and verification status |

## Colour scheme update, 12 November 2026

At the owner's request, the original Circles colour scheme from `main@98587dd` was restored in commit `2eae511`. The colour parts of **DS-06** (dark mode), **DS-09** (disabled primary buttons), **DS-10** (control border token) and **DS-32** (wide-rail copyright colour) were withdrawn, and the app is light-only again. The audit and register below still describe those repairs as they were originally made; `TODO.md` records them as withdrawn. All layout, typography, spacing and accessibility-label repairs are kept.

## What is not committed

The audit's screenshots and per-area working reports (about 148 MB) stayed in the working sandbox. Where the report referred to them, the reference is kept as plain text, marked "Screenshot not committed". Paths such as `capture/...` and `areas/...` in the register name those uncommitted files.

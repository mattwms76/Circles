# Circles backlog phases 1–6: implementation and verification report

12 November 2026 · Branch `the previous platform/backlog-phases-2026-11-12` · PR [#8](https://github.com/mattwms76/Circles/pull/8), stacked on design PR #7

## Outcome

All work in phases 1–6 that can be done in source, in tests or in rehearsals is finished. It was verified together as one source tree, both locally and in hosted CI. Every remaining item needs an owner credential, an owner approval for a live database change, or a host or provider choice. **No new migration has been applied to the live database.** Migrations 0028–0032 exist only as reviewed files, rehearsed on disposable PostgreSQL 17.

Integration also found and fixed a **production-relevant OAuth defect**. The OAuth pending-state cleanup used `FOR UPDATE SKIP LOCKED`, which requires an UPDATE grant that the live runtime role does not have. As a result, every the previous platform OAuth start failed with SQLSTATE 42501 and returned HTTP 503. The pre-sync Preview reproduced the 503. After the sync, Preview returns 302 to the previous platform sign-in. `main` and PR #7 still contain the defect until PR #8 is merged and deployed.

## Verification

| Check | Result |
| --- | --- |
| Serial, credential-cleared gates on a clean worktree at `d414243`, the final PR #8 head including the colour restore (Node 22.23.4, pnpm 9.12.0, PostgreSQL 17) | **40 of 40 passed**: format, env contract, TypeScript, zero-warning ESLint, Vitest with one worker (288 files and 1,844 tests passed; 3 files and 12 tests skipped), DB remediation contracts, every CI PG17 drill and HTTP E2E, the database-policy drill (18 checks, 26 drift refusals), the upload runner, multi-instance OAuth, API build, local coturn (15 cases over UDP/TCP/TLS), published web build with 15 deep links, and an audit count of exactly 3 |
| Earlier gate runs | Run 1 (`30e83a0`) and run 2 (`e4798aa`) found three cross-branch defects that the per-branch checks missed: a missing env-contract entry, CI lint globals plus an unused import, and lint picking up the generated `dist-web`. All three are fixed. Run 3 (`97246ff`) passed 40 of 40 before the colour restore was merged. |
| Hosted CI, PR #8 at `d414243` | Circles CI succeeded (environment/TypeScript/tests/API build, and the Android, iOS and web bundles). API container validation succeeded. Design PR #7 at `2eae511` also passed both workflows. |
| Preview after sync (Preview `main` at `19937a1`, then `e3fd131` for the colour restore) | `/api/health` 200, `/api/ready` 200, `/api/auth/me` 401 when signed out, OAuth start 302 (was 503), 22 routes, home page 200, web bundle 200. After the colour restore, the bundle carries the original colours and Home, Circles and Live render in the original scheme. Auto-publish remains off and nothing was published. |

## Item status

| Phase | Item | Status | What remains |
| --- | --- | --- | --- |
| 1 | 25 finished items | Closed with evidence in `TODO.md` | None |
| 2 | B14, B25 dependencies | Advisories reduced from 28 to 3 | Three advisories (zod via Expo CLI; decode-uri-component via Expo Router) and ESLint 9 end of life have no compatible SDK fix yet. They are documented, not suppressed. |
| 2 | B61 upload lifecycle | Implemented and tested | Reclamation needs migration 0029 live. Until then the runtime accepts the current schema and reclamation stays off. |
| 3 | B06, B07 credentials | Owner action | Revoke the exposed GitHub token and Supabase PAT, and keep the backup recovery key off GitHub. Rotate the database password and update the Preview, Circles-backups and Circles-Admin secrets. |
| 4 | B13, B36, B38, B41 | Closed from read-only live evidence | None |
| 4 | B29, B37, B33, B30, B35 | Prepared migrations 0028, 0030, 0031, 0032 with an owner runbook; rehearsed on PG17 | Exact owner approval for each migration, a fresh live preflight, and a matching Circles-backups catalog update first. Without that update, backups fail closed. |
| 5 | B08, B02 relay and OAuth | coturn deployment kit plus verifier; multi-instance OAuth proven and added to CI | Choose the TURN host and deploy it. Scalable live streaming (SFU) is still undecided. |
| 5 | B15 upload deletion | Deletion path built; fails safe without a key | Owner-issued storage deletion key and an approved provider plugin |
| 5 | B60 hosting | Publish build contract and docs | Choose a hosting mode and production origin, then authorize publishing |
| 5 | B18, B24 admin interoperability | Circles-Admin branch `the previous platform/admin-interop-2026-11-12` pushed; shared-DB drill 7/7 | Admin deployment, MFA acceptance and real-account/device checks |
| 6 | B11, B64, B12 backups | Circles-Backups branch `the previous platform/backup-hardening-2026-11-12` pushed; 169 passed, 3 skipped | Scheduled backups have failed daily since 30 Oct because the database secret is invalid. After the secret is repaired, run and review a manual backup and an isolated restore. |

## Migration hashes awaiting approval (SHA-256)

| Migration | Hash |
| --- | --- |
| 0028 legacy public privacy | `cfb8a364b6d207fce6158354d8f568fb3231cb487da70fa07039b1147f4c8861` |
| 0029 upload reclamation | `c3e8d7808c6efc5764ff7b217eeeeb8a39844bccdf828f303f9f2f189191502c` |
| 0030 security retention | `2367c1b65db314a4ee8241b6110222c2cced74615e289360f3691652b7153b04` |
| 0031 live-history policy | `9c8275e3664ff0a979a7ea87b41047a67f4f3ec95fdae734d770ee1e3ac31d0a` |
| 0032 app-login activation | `a98090427252f7a03337b03492061b59d2b8f2f959ee66946c1334a785c883ef` |

Evidence: per-workstream summaries in [workstreams/](workstreams/); owner runbook at `operations/remediation/dbpolicy-owner-runbook.md`; item-level status in `TODO.md`. The raw gate logs for all four runs stayed in the working sandbox and are not committed.

## Colour scheme, 12 November 2026

After phases 1–6 were verified, the owner asked for the original colour scheme back. Commit `2eae511` on the design branch restores the light palette from `main@98587dd` and withdraws the colour parts of DS-06, DS-09, DS-10 and DS-32. It was merged into this branch as `d414243`, and the final gate run and hosted CI above were taken on that commit.

# Fix-before-launch plans

Source: [user-facing feature audit, 2026-12-03](../docs/audits/2026-12-03-user-features/README.md). Statuses refreshed **11 December 2026** against current source. Run each remaining plan's drift check before starting.

| #   | Finding                                                                            | Plan                                                           | Status | Notes                                                                 |
| --- | ---------------------------------------------------------------------------------- | -------------------------------------------------------------- | ------ | --------------------------------------------------------------------- |
| 001 | MSG-01 Live room ends the stream when one list refetch fails                       | not written                                                    | DONE   | Live room tolerates transient poll failures without ending the stream |
| 002 | MSG-02 Host back gesture / tab / app switch ends the stream; "Rejoin" does nothing | not written                                                    | TODO   | Verify native background/rejoin behavior on physical builds           |
| 003 | ONB-01 iPhone number pad cannot type the date-of-birth hyphens                     | none (fixed directly)                                          | DONE   | Auto-formatting DOB input landed on `main`                            |
| 004 | FEED-01 End-of-feed copy shows "example content… starts with sign-in"              | not written                                                    | DONE   | Signed-out visitors see `SignedOutWelcome`; feed copy updated         |
| 005 | MSG-03 Chat and inbox replaced by "unavailable" after one failed poll              | not written                                                    | DONE   | Cached thread/inbox rows remain visible across transient poll errors  |
| 006 | FEED-02 Post report has no reason picker                                           | not written                                                    | DONE   | Structured safety report reason picker landed                         |
| 007 | FEED-05 Stories cannot be reported from the viewer                                 | not written                                                    | DONE   | Story reporting wired in `stories-viewer`                             |
| 008 | CIR-03 "Remove member" bans without confirmation                                   | [008-confirm-remove-and-ban.md](008-confirm-remove-and-ban.md) | DONE   | Explicit remove-and-ban confirmation added                            |
| 009 | FEED-03 Post delete has no confirmation                                            | not written                                                    | DONE   | Post deletion confirmation added                                      |
| 010 | FEED-09 Composer discards a draft without warning                                  | not written                                                    | DONE   | Scoped composer drafts persist and warn before discard                |
| 011 | ONB-03 Partial Spanish is auto-selected from the device language                   | [011-gate-partial-spanish.md](011-gate-partial-spanish.md)     | DONE   | `LOCALES.es.autoSelect = false` enforced by `tests/i18n-runtime.test.ts` |
| 012 | ONB-02 Age gate has no sign out / check again / suspended next step                | not written                                                    | DONE   | Sign-out, retry, and suspension actions rendered on `AgeGateScreen`   |

Statuses: TODO, IN PROGRESS, DONE, BLOCKED, REJECTED.

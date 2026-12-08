# Fix-before-launch plans

Source: [user-facing feature audit, 2026-12-03](../docs/audits/2026-12-03-user-features/README.md). All plans were written against `main` at `9a05fa4`. Run each plan's drift check before you start.

Work was paused partway through. Rows marked "not written" have no plan file yet.

| #   | Finding                                                                            | Plan                                                           | Status      | Notes                                              |
| --- | ---------------------------------------------------------------------------------- | -------------------------------------------------------------- | ----------- | -------------------------------------------------- |
| 001 | MSG-01 Live room ends the stream when one list refetch fails                       | not written                                                    | TODO        | Fix planned directly; not started                  |
| 002 | MSG-02 Host back gesture / tab / app switch ends the stream; "Rejoin" does nothing | not written                                                    | TODO        | After 001                                          |
| 003 | ONB-01 iPhone number pad cannot type the date-of-birth hyphens                     | none (fixed directly)                                          | IN PROGRESS | Branch `fix/dob-input-autoformat`, awaiting review |
| 004 | FEED-01 End-of-feed copy shows "example content… starts with sign-in"              | not written                                                    | TODO        |                                                    |
| 005 | MSG-03 Chat and inbox replaced by "unavailable" after one failed poll              | not written                                                    | TODO        |                                                    |
| 006 | FEED-02 Post report has no reason picker                                           | not written                                                    | TODO        |                                                    |
| 007 | FEED-05 Stories cannot be reported from the viewer                                 | not written                                                    | TODO        |                                                    |
| 008 | CIR-03 "Remove member" bans without confirmation                                   | [008-confirm-remove-and-ban.md](008-confirm-remove-and-ban.md) | DONE        | Confirm, ban label, and lift-ban note              |
| 009 | FEED-03 Post delete has no confirmation                                            | not written                                                    | TODO        |                                                    |
| 010 | FEED-09 Composer discards a draft without warning                                  | not written                                                    | TODO        |                                                    |
| 011 | ONB-03 Partial Spanish is auto-selected from the device language                   | [011-gate-partial-spanish.md](011-gate-partial-spanish.md)     | DONE        | Beta only; not chosen from the device language     |
| 012 | ONB-02 Age gate has no sign out / check again / suspended next step                | not written                                                    | TODO        | After 003; run drift check                         |

Statuses: TODO, IN PROGRESS, DONE, BLOCKED, REJECTED.

# Migration order

Migrations run in filename order. Two numbers are used twice in installed history. Do not renumber
them, because that would change the recorded order.

| Number | Files (in run order)                                                       |
| ------ | -------------------------------------------------------------------------- |
| 0016   | `0016_audit_remediation.sql`, then `0016_circles_validate_constraints.sql` |
| 0017   | `0017_circles_dedicated_app_login.sql`, then `0017_member_features.sql`    |

`0060` to `0062` were prepared as `0052` to `0054` on 30 Nov 2026 and renumbered on 3 Dec 2026,
before any of them ran, because main had already used `0052` to `0059` for other files.
On 3 Dec 2026, `0061` to `0063` were applied live and `0060` was retired without being applied,
because live already had an index on each of its columns. On the same day, every older file
that was already live had its header updated to say so.

`0015`, `0016`, `0024`, `0025` and `0028` to `0033` are also live, but their headers still say
prepared only. Their exact bytes are pinned by SHA-256 hashes in rollout manifests, recovery scopes
and approval records, so they were left unchanged. Live versions, where live migration history has
a row: `0016` 20261027133915, `0024` 20261029144837, `0025` 20261029144846, `0028` 20261201051653,
`0029` 20261201051654, `0030` 20261201051656 and `0031` 20261201051658. `0015`, `0032` and `0033`
are live outside the tracked history, confirmed in the live catalog on 3 Dec 2026.

Rules for new migrations:

- Take the next free number after the highest one in this folder. Never reuse a number.
- Start each prepared-only file with a `PREPARED ONLY` header, and each retired file with `RETIRED`.
- Once a file is applied live, change its header to `APPLIED live on <date> as migration version
<version>`, using the version from live migration history. Change only comments, never the SQL.
- If a file is live but has no row in live migration history, use `APPLIED live outside the tracked
migration history: confirmed in the live catalog on <date>` instead.
- Every change to live data needs `SET circles.dbpolicy_approval = 'DBPOLICY_OWNER_APPROVED_V1'`
  in the owner session and a `session_user = 'postgres'` check.
- `tests/migration-static-contracts.test.ts` enforces the numbering, header, and approval rules.

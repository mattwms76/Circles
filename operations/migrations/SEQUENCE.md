# Migration order

Migrations run in filename order. Two numbers are used twice in installed history. Do not renumber
them, because that would change the recorded order.

| Number | Files (in run order) |
|--------|----------------------|
| 0016 | `0016_audit_remediation.sql`, then `0016_circles_validate_constraints.sql` |
| 0017 | `0017_circles_dedicated_app_login.sql`, then `0017_member_features.sql` |

`0060` to `0062` were prepared as `0052` to `0054` on 30 Nov 2026 and renumbered on 3 Dec 2026,
before any of them ran, because main had already used `0052` to `0059` for other files.

Rules for new migrations:

- Take the next free number after the highest one in this folder. Never reuse a number.
- Start each prepared-only file with a `PREPARED ONLY` header, and each retired file with `RETIRED`.
- Every change to live data needs `SET circles.dbpolicy_approval = 'DBPOLICY_OWNER_APPROVED_V1'`
  in the owner session and a `session_user = 'postgres'` check.
- `tests/migration-static-contracts.test.ts` enforces the numbering, header, and approval rules.

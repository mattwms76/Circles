# Push ownership rollout runbook

Ship as a release, never as a background change. Each step has a gate; do not skip one.

## Preconditions
1. The owner approves migration `operations/migrations/0051_circles_push_installation_ownership.sql`
   in writing. The migration refuses to run without `circles.dbpolicy_approval = 'DBPOLICY_OWNER_APPROVED_V1'`
   in a `postgres` session.
2. Verified on a disposable PostgreSQL 17 cluster: refuses without approval, adds both columns with
   the stated defaults, and is idempotent on rerun.

## Order
0. **Check schema readiness.** Export the target database catalog with the read-only query in
   `scripts/check-schema-readiness.mjs` and run `pnpm check:schema --catalog <export.json>`. It must
   print `ready` for `push-installation-ownership`. The release attestation must carry
   `schema.catalogCheck: "passed"` and the current `requirementsSha256`, or the release is blocked.
1. **Apply the migration** to the target database with the approved session. Gate: both columns exist;
   no existing row changed; `pushEnabled` defaults to false.
2. **Deploy the server** from the release commit (`fix/audit-remediation` after this change).
   Gate: `GET /api/ready` reports the devicePushTokens inventory as present.
3. **Ship the app build** that persists the installation credential before registering.
   Old app builds cannot enable push; they receive an update-required error and keep working without it.
4. **Confirm delivery** with an internal account: register, receive the generic wakeup, sign out,
   sign in as a second account, and confirm the first account no longer receives sends.

## Rollback
- Do not roll back the server to a build that ignores installation ownership while push is enabled.
  It would deliver to tokens it no longer owns.
- Safe rollback: disable push at the server (stop sends) rather than reverting code. Columns and
  disabled rows stay in place.

## Known limits (not fixed by this release)
- Notifications already accepted by Expo cannot be recalled. Queued previews sent by old server
  versions before step 2 remain outside this change.
- Offline sign-out cannot detach the backend immediately; the handover takes effect on the next
  authenticated registration.
- Installation proof is trust-on-first-registration, not hardware attestation.

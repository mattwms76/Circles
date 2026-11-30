# App, admin panel, and database parity matrix

Measured on 30 Nov 2026 against the pinned admin build (`preview/circles-admin`, committed in the
self repo) and this repository at `16fbe6d`. This is an evidence record, not a claim of full parity.

## Database to ORM

- Drizzle models load 51 tables across `circles_app`, `circles_media`, `circles_publish`, and
  `circles_stories`.
- The SQL migrations (`drizzle/postgres`, `operations/migrations`) create 56 tables.
- Every Drizzle table exists in SQL. No model points at a missing table.
- Five SQL tables have no Drizzle model, each intentionally:
  - `circles_auth.oauth_pending_states`: OAuth transient state, reached through raw SQL.
  - `circles_identity.provider_links`: provider mapping, reached through raw SQL.
  - `circles_ops.health_runs`: operations health history, admin-only.
  - `circles_retention.holds`: retention holds, reached through raw SQL.
  - `circles_publish.devicePushTokens`: legacy table, superseded by `circles_app.devicePushTokens`
    (migration 0041). Documented in `drizzle/member-features-schema.ts`.

## Admin panel to app

The admin panel's routes are Overview, Users, Circles, Content, Reports, Live streams, Analytics,
Admin team, Audit log, Settings, and Data & schema.

Its mutations are `user.status`, `circle.status`, `post.status`, and `report.resolve`. It reads and
writes through `/api/admin/*` REST routes with its own Supabase-based sign-in.

- **Not served by this API.** No file in `server/`, `lib/`, or `scripts/` implements `/api/admin/*`.
  The admin panel cannot call this backend today, whatever its data model.
- **Equivalent app procedures exist** (`server/safety-router.ts`, `adminProcedure`, gated by
  `users.role = 'admin'`):
  - `user.status` maps to `adminSuspend` and `adminUnsuspend`.
  - `post.status` maps to `adminTakedown` and `adminRestore`.
  - `report.resolve` maps to `adminResolve` (dismiss, takedown, or suspend).
- **No source field for `circle.status`.** The `circles` table has no status or pause column, so the
  admin's circle status control has nothing to write. Plan.md forbids inventing it.
- **Admin-only surfaces with no app counterpart, by design:** Analytics, Admin team, Audit export,
  Settings, Data & schema, and admin live-stream controls. Plan.md keeps these in a separate
  administrator control plane. They are not ordinary-member features.

## Gaps and next steps

1. Admin-to-API interoperability needs the `/api/admin/*` control plane. It is pending the separate
   administrator authentication activation and is not built here.
2. `circle.status` needs an owner decision and a schema change before it can be matched.
3. The app's admin procedures should be checked against the admin panel's exact request shapes
   once the control plane exists, not before.

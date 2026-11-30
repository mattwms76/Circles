# Taking Circles off the previous host

This note is for the current owner handing the app to a buyer, and for the buyer standing it up on their own accounts. Nothing in this repository rotates live secrets or writes to production. Apply the database step yourself, against a backup, only when you are ready to deploy the matching API.

The filename of this document keeps the previous host's name so it is easy to find. Application code does not call that host.

## What changed in the app

- Sign-in is Supabase Auth email and password. Production refuses to boot unless `CIRCLES_EMAIL_AUTH_ENABLED=true` and the Supabase Auth URL and publishable key are set. The login screen no longer starts the previous OAuth flow.
- Sessions are still application JWTs. The signing secret and the media encryption key both come from `CIRCLES_SESSION_SECRET`. The key derivation is unchanged: SHA-256 of the secret plus the suffix `circles-media-v1`, then AES-256-GCM.
- New media URLs use the prefix `/media/`. Readers still accept the historical prefix so unmigrated rows keep working. New story rows must match the `/media/` check, so apply migration `0047` before serving the new API.
- Object storage is Supabase Storage (`CIRCLES_STORAGE_URL`, `CIRCLES_STORAGE_SECRET`, bucket `circles-media` by default). When those are unset and `CIRCLES_PRIVATE_MEDIA_STORE=database`, ciphertext stays in Postgres as before.
- Owner notifications are an optional HTTPS webhook (`CIRCLES_OWNER_NOTIFY_URL` and optional `CIRCLES_OWNER_NOTIFY_TOKEN`). Leave them unset to disable the notification.
- The package name is `circles`. The placeholder bundle id is `com.circlesapp.circles` and the URL scheme is `circles`. Change both before any store submission. The logo is `assets/images/circles-logo.png`. Starter photographs are in `public/starter/` and are served by the API at `/starter/`.
- Native binaries are built with EAS Build. The API is a container (`Dockerfile`) that must answer `GET /api/health` and `GET /api/ready`.

## Copy these values; do not rotate them

If existing sessions or encrypted uploads must keep working, copy the previous values into the new names. Generating a new secret makes existing ciphertext and session cookies unreadable.

| Previous name | New name | Notes |
| --- | --- | --- |
| `MANUS_JWT_SECRET` | `CIRCLES_SESSION_SECRET` | Copy the exact string. At least 32 characters. |
| `MANUS_PROJECT_ID` | `CIRCLES_APP_ID` | Session tokens are bound to this id. A new id logs every existing session out. |
| `BUILT_IN_FORGE_API_URL` | `CIRCLES_STORAGE_URL` | Replace with the Supabase project origin, not the old Forge URL. |
| `BUILT_IN_FORGE_API_KEY` | `CIRCLES_STORAGE_SECRET` | Use the Supabase service-role key. Server only. Never ship it in the client. |
| `OAUTH_SERVER_URL` | `CIRCLES_OAUTH_API_URL` | Leave blank. Email sign-in does not use it. |
| `VITE_OAUTH_PORTAL_URL` | `CIRCLES_OAUTH_PORTAL_URL` | Leave blank. |

`JWT_SECRET` is accepted only outside production, and only when `CIRCLES_SESSION_SECRET` is unset. Production ignores it.

Set `CIRCLES_STORAGE_OBJECT_ORIGINS` to the Supabase project origin (comma-separated if you add a CDN later). Signed download URLs whose host is not on this list are rejected.

If the database is not the historical `eu-west-1` project, set `SUPABASE_POOLER_HOST` to that project's session pooler host. The historical direct host still rewrites to `aws-0-eu-west-1.pooler.supabase.com`.

## Supabase Auth

1. In the Supabase project, enable email/password. Turn off public sign-up if the buyer wants invite-only accounts.
2. Set `SUPABASE_AUTH_URL` to `https://<project-ref>.supabase.co` and `SUPABASE_AUTH_PUBLISHABLE_KEY` to the publishable key (it must match `sb_publishable_...`). Do not put the service-role key in this variable.
3. Set `CIRCLES_EMAIL_AUTH_ENABLED=true`.
4. Add `<origin>/account/confirmed` and `<origin>/account/reset` to the Auth redirect allow-list. Set `FRONTEND_ORIGIN` to that exact origin.
5. Configure custom SMTP. The default Supabase mailer is not a production mail path.
6. Set `EXPO_PUBLIC_API_BASE_URL` to the public API origin and `EXPO_PUBLIC_SUPABASE_AUTH_URL` to the same Auth origin the server uses.

## Supabase Storage

1. Create a private bucket named `circles-media` (or set `CIRCLES_STORAGE_BUCKET` to another name matching `^[a-z0-9][a-z0-9-]{1,62}$`).
2. Do not make the bucket public. The API uploads with the service-role key and returns short-lived signed URLs.
3. Keep `CIRCLES_STORAGE_OPERATOR_KEY` separate if you use the operator delete plugin. The runtime upload key must not be granted delete.
4. Confirm `GET /api/ready` is healthy after the bucket exists. A missing object origin fails readiness closed.

## Database

Apply `operations/migrations/0047_circles_media_prefix.sql` as the `postgres` role, in a session where `circles.dbpolicy_approval` is `DBPOLICY_OWNER_APPROVED_V1`, after `0046`. Take a backup first. The script is idempotent and is not automatically applied to a configured or remote database. Tests that need the post-migration contract apply it only to disposable loopback PostgreSQL fixtures using the fixture's explicit owner-approval session.

Until `0047` is applied to a deployed database:

- New story inserts fail the old `stories_media_check`, which still requires the historical prefix.
- Story readiness stays failed for the same reason.
- Existing rows still render, because the API reads both prefixes.

The script also rewrites `circles_admin.sessions.auth_provider` from `manus` to `email` and replaces the insert/update policies, when that table exists. The checked-in authorization snapshots still record the live policy text, including that provider name, so a drift check against the current database keeps passing. After you apply this migration, refresh those snapshots or the next drift check will report the new policy text as a change. The snapshot files are:

- `scripts/fixtures/current-authorization-contract.json`
- `scripts/circles-database-security-contract.mjs`
- `operations/recovery/database-recovery-manifest.json`

Do not edit `operations/migrations/0033_circles_stories.sql`. It is the historical migration that created the old check.

## Existing people

People who only had an account on the previous OAuth host cannot sign in. The API no longer asks that host to recreate a missing user. An operator has to:

1. Create a Supabase Auth user for their email (or have them sign up, which creates a new Circles user and does not inherit memberships).
2. Link that Supabase subject to the existing Circles user in `circles_identity.provider_links` using the same subject format email sign-in already writes.

Until that link exists, their posts, memberships, and messages stay in the database but the person cannot open a session as that user. Signing up with the same email creates a second Circles user.

Session cookie names changed (`__Host-circles_session_…`, `circles_local_session_…`). Every browser is signed out once and must sign in again. Encrypted media is unaffected if `CIRCLES_SESSION_SECRET` is the copied secret.

The URL scheme change (`circles:///…`) and the new bundle id mean previously installed native builds cannot complete a deep link into this build. Ship a new binary with EAS Build.

## Hosting

- Web: export the Expo web bundle and serve it as a single-page app. Route `/api/*` and `/starter/*` to the API container. Set `FRONTEND_ORIGIN` to the public origin.
- API: run the container with `PORT` set. `GET /api/health` should be 200. `GET /api/ready` is 503 until the database, email auth, and storage configuration are valid.
- iOS and Android: `eas build -p ios` and `eas build -p android` after replacing `com.circlesapp.circles` in `app.config.ts` and `shared/oauth-redirect-contract.ts`.

## Strings that still say the previous host

These stay on purpose. Removing them would reject or mis-read data that is already stored:

- `shared/media.ts` — `LEGACY_MANAGED_MEDIA_URL_PREFIX` (`/manus-storage/`), so existing media URLs still resolve.
- `shared/legacy-starter-media.ts` — the nine historical starter photograph URLs, so existing rows still count as trusted starter media.
- `operations/migrations/0033_circles_stories.sql` — the check constraint as it was applied.
- `operations/migrations/0047_circles_media_prefix.sql` — the values this migration rewrites.
- `scripts/fixtures/current-authorization-contract.json`, `scripts/circles-database-security-contract.mjs`, and `operations/recovery/database-recovery-manifest.json` — the captured live `circles_admin.sessions` policy text. Refresh them after applying `0047`.
- This file.

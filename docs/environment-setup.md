# Environment setup

Circles uses Expo/Metro on **8081** and its Express API on **3000**. Local API development loads a protected project-root `.env` before eager backend configuration is evaluated. Existing process values, including explicitly empty values, take precedence over placeholders in `.env`. Do not paste service credentials into source, build logs, or CI variables that are exposed to bundles.

## Start locally

```sh
umask 077
cp .env.example .env
chmod 600 .env
# Populate only authorized runtime values; the blank template is not a ready backend.
node scripts/check-env.mjs --mode ci
# In an authorized configured runtime, also run --mode runtime before starting.
pnpm dev
```

Use Node.js **22** and the pinned pnpm version. `pnpm dev` / `pnpm dev:supervised` run a foreground **Linux/procfs** supervisor, not an always-on deployment manager. They refuse busy ports and own only their API/Metro children. The API child uses `server/_core/local-dev.ts`, which reads only the project-root `.env` (not an arbitrary `DOTENV_CONFIG_PATH`) before dynamically importing the actual API entrypoint. The file must be owned by the launching user, a non-symlink regular file with no group/other permissions, and at most 64 KiB. Missing `.env` is valid when settings are already injected; unsafe files fail closed without printing their contents. Both injected and file-supplied `DATABASE_URL` / `DRIZZLE_DATABASE_URL` are excluded from local API development.

For direct development without the supervisor's Linux process ownership, telemetry or restart policy, use Node.js 22 on a POSIX host and run `pnpm dev:server` and `pnpm dev:metro` in separate terminals. The direct API command uses the same protected bootstrap; tsx watch is only a source watcher. Production `pnpm build` / `pnpm start` continue to use `server/_core/index.ts` and the injected runtime environment; they do not load a local `.env`. A successful checker subprocess does not inject settings into later commands and neither CI nor runtime validation proves backend readiness.

The checked-in template intentionally contains **blank private placeholders**. Its only concrete endpoints are browser-safe local development values:

- `EXPO_PUBLIC_API_BASE_URL=http://localhost:3000`
- `EXPO_PACKAGER_PROXY_URL=http://localhost:8081`
- `EXPO_WEB_PREVIEW_URL=http://localhost:8081`

Those values are for a browser on the development machine. On a physical device, `localhost` means the device, not the computer running Metro/API. Before device testing, point `EXPO_PUBLIC_API_BASE_URL` at the computer's reachable LAN address, for example `http://192.168.x.x:3000`; keep it out of version control. Native API calls do not send a browser `Origin` header.

`app.config.ts` serializes only browser-safe application/OAuth endpoints and the app ID into Expo `extra`. It never serializes the signing secret, database URL, or storage credentials.

## Canonical runtime variables

The following variables are required by `node scripts/check-env.mjs --mode runtime`. Sign-in is Supabase email/password. Object storage is Supabase Storage. Leave the optional legacy token-exchange URLs blank.

| Variable                         | Used by                                             | Handling                                                                                                                                |
| -------------------------------- | --------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `CIRCLES_APP_ID`                 | Session app binding                                 | Stable identifier. Copy the previous value when taking over an existing database.                                                       |
| `CIRCLES_SESSION_SECRET`         | Session signing and media encryption key derivation | **Private.** At least 32 characters. Copy the previous secret unchanged if existing sessions or encrypted uploads must remain readable. |
| `CIRCLES_EMAIL_AUTH_ENABLED`     | Email/password sign-in                              | Set to `true` in production.                                                                                                            |
| `SUPABASE_AUTH_URL`              | Supabase Auth origin                                | Exact `https://<project-ref>.supabase.co`.                                                                                              |
| `SUPABASE_AUTH_PUBLISHABLE_KEY`  | Supabase Auth                                       | Publishable key only. Never a service-role key.                                                                                         |
| `SUPABASE_DATABASE_URL`          | Private PostgreSQL                                  | **Private server-only.** Session pooler, `circles_app_login`, certificate-verified TLS.                                                 |
| `CIRCLES_STORAGE_URL`            | Supabase Storage API origin                         | **Server-only.** Usually the same project origin as Auth.                                                                               |
| `CIRCLES_STORAGE_SECRET`         | Supabase Storage uploads and signed downloads       | **Private server-only service-role key.**                                                                                               |
| `CIRCLES_STORAGE_OBJECT_ORIGINS` | Allowed signed-object hosts                         | Must include the storage origin before media transfers succeed.                                                                         |
| `EXPO_PUBLIC_API_BASE_URL`       | Native API base                                     | Browser-safe HTTP(S) API base. Use local port 3000 only for local development.                                                          |

`DATABASE_URL` is a legacy administrative MySQL transfer/rollback source, not the current app datastore. `DRIZZLE_DATABASE_URL` is likewise not an API runtime setting. Do not supply either to the API, rerun migrations/seed as setup, or point development tests at the shared selected database.

The runtime check confirms only presence and safe shape where relevant; it does not make database calls, retrieve secrets, or call OAuth/storage services. For `CIRCLES_SESSION_SECRET`, it enforces a **32 Unicode-character minimum**. It cannot prove randomness, so generate and protect the value in the deployment secret store.

For Expo Web, configure at least one exact trusted frontend origin. Local development supplies both `EXPO_PACKAGER_PROXY_URL` and `EXPO_WEB_PREVIEW_URL`; a custom deployment may use one of `FRONTEND_ORIGIN`, `WEB_ORIGIN`, `EXPO_PUBLIC_WEB_URL`, or `PUBLIC_URL` instead. Origins must be scheme + host + optional port only—no path, query, fragment, or credentials. OAuth callback approval additionally consumes `OAUTH_CALLBACK_ORIGIN`, `API_ORIGIN`, `API_BASE_URL`, and `EXPO_PUBLIC_API_BASE_URL`; the preview origins can derive the paired API origin.

## Universal Links and App Links

Native builds claim `https://<host>/circle/…`, `/live/…` and `/chat/…` links for one host. `app.config.ts` reads it from `EXPO_PUBLIC_APP_LINK_HOST` at build time: unset means `vibie.social`; an empty value builds without associated domains or an https intent filter; any other value must be a bare host name (no scheme, path, port or wildcard) or the config fails. Android gets two intent filters: the custom `circles://` scheme (not verified) and an `autoVerify` filter holding only `https` + the link host, so the app never claims https on other hosts.

Verification needs two files on that host, served as JSON with no redirect:

| File                                      | Built from                                                                                                                      |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `/.well-known/apple-app-site-association` | `APPLE_TEAM_ID` (10 characters) + `APPLE_BUNDLE_ID` (default `com.circlesapp.circles`); paths `/circle/*`, `/live/*`, `/chat/*` |
| `/.well-known/assetlinks.json`            | `ANDROID_PACKAGE_NAME` (default `com.circlesapp.circles`) + `ANDROID_CERT_SHA256` (comma-separated SHA-256 fingerprints)        |

The API serves both (`server/_core/well-known.ts`) and answers 404 for a file whose values are missing or invalid, never a partial file. `scripts/build-published-web.sh` also writes them into `dist-web/.well-known/` for hosts that serve the web origin from static files (`scripts/write-well-known.mjs`). These are server/build-time settings, not secrets, but keep them out of `EXPO_PUBLIC_*`. Include the Play App Signing certificate fingerprint in `ANDROID_CERT_SHA256`, and keep the bundle id and package in step with `app.config.ts`. See [published-hosting.md](published-hosting.md) for routing.

## Optional metadata and compatibility aliases

`OWNER_OPEN_ID` is optional server-side ownership metadata. `OWNER_NAME`, `EXPO_PUBLIC_OWNER_OPEN_ID`, and `EXPO_PUBLIC_OWNER_NAME` are optional display metadata. They do not replace server-side authorization.

The values below are **already consumed as legacy fallbacks** by the current code. Keep them only for existing environments while migrating to the canonical names above; do not add new provider-specific fields.

| Canonical setting                | Consumed legacy/public compatibility aliases                                                                                                                                   |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `CIRCLES_APP_ID`                 | `VITE_APP_ID`, `EXPO_PUBLIC_APP_ID`                                                                                                                                            |
| `CIRCLES_SESSION_SECRET`         | `JWT_SECRET` for legacy server cookie handling only; social media encryption intentionally reads canonical `CIRCLES_SESSION_SECRET` directly.                                  |
| `CIRCLES_OAUTH_PORTAL_URL`       | `OAUTH_PORTAL_URL`, `VITE_OAUTH_PORTAL_URL`, `EXPO_PUBLIC_OAUTH_PORTAL_URL`                                                                                                    |
| `CIRCLES_OAUTH_API_URL`          | `OAUTH_SERVER_URL`, `EXPO_PUBLIC_OAUTH_SERVER_URL`                                                                                                                             |
| Browser/API origin configuration | `EXPO_PACKAGER_PROXY_URL`, `EXPO_WEB_PREVIEW_URL`, `FRONTEND_ORIGIN`, `WEB_ORIGIN`, `EXPO_PUBLIC_WEB_URL`, `PUBLIC_URL`, `OAUTH_CALLBACK_ORIGIN`, `API_ORIGIN`, `API_BASE_URL` |

`.env.example` lists every currently consumed variable—including optional origins and aliases—and `--mode template` compares it with explicit source references. `NODE_ENV`, `PORT`, and `EXPO_OS` are process/framework-managed rather than template settings.

## Checks and CI

```sh
# Safe with an empty environment: verifies only optional browser-safe URL shapes.
node scripts/check-env.mjs --mode ci

# Ensures .env.example and the source environment contract stay synchronized.
node scripts/check-env.mjs --mode template

# Use only in an authorized runtime with canonical OAuth, database, and storage values.
node scripts/check-env.mjs --mode runtime
```

CI should use `--mode ci` before TypeScript/tests/build checks. That mode requires **no production secret, database, OAuth account, storage credential, or network call**; empty public configuration compiles with the app's local/default fallbacks. The focused environment tests likewise make no Auth, database, or network request.

A plain CI build does **not** validate live email sign-in or object storage. Those features need the operator's Supabase project and the runtime variables above.

## Email/password authentication v1

Supabase Auth is the password provider. Enable the server with `CIRCLES_EMAIL_AUTH_ENABLED=true`, the existing exact `SUPABASE_AUTH_URL`, and its server-only `SUPABASE_AUTH_PUBLISHABLE_KEY` (a publishable key, never a service-role key). See [email-auth-v1.md](email-auth-v1.md) for provider setup, custom SMTP requirements and release limitations.

`CIRCLES_EMAIL_REDIRECT_ORIGIN` is optional and must be an exact HTTP(S) web origin with no path, trailing slash, query, fragment, credentials or normalization aliases. When present, it is the confirmation/reset link origin. Otherwise a web request uses its validated trusted `Origin`; a native request uses the single configured non-loopback trusted frontend origin, if unambiguous. With no unambiguous choice, the server omits `redirect_to` and Supabase uses its Site URL. Request `Host` and forwarded-host headers never select link destinations. Allow both `<origin>/account/confirmed` and `<origin>/account/reset` in Supabase Redirect URLs for production and Preview.

Sign-up mirrors the existing first-user registration gate: an inactive optional platform-settings integration does not restrict registration; an active integration rejects closed registration with `REGISTRATION_CLOSED` (403), and missing, malformed or unavailable settings readers fail closed with `UNAVAILABLE` (503), before any password-provider call. Existing-user sign-in remains unchanged by that setting. Password update and all-device logout use a permanently revoked watermark row in the existing session table, requiring no DDL. Sessions retain the fixed 12-hour lifetime.

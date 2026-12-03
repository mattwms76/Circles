# Published hosting

Circles publishes as a static web frontend and a container API on the same origin. Run the API container on any host that can reach Supabase (a VM, Fly, Cloud Run, or a similar container service). Build native binaries with EAS Build, not with a hosted dashboard.

## Shape

Circles publishes as a static web frontend plus a container API on the same origin.

| Part         | Source                                         | Notes                                                                                                                      |
| ------------ | ---------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| Web frontend | `scripts/build-published-web.sh` → `dist-web/` | Installs the committed lockfile with pnpm 9.12.0, then runs `expo export --platform web` with `CIRCLES_WEB_OUTPUT=single`. |
| API          | `Dockerfile`                                   | Unchanged: Node 22.23.4 (digest-pinned), `node dist/index.js`, honours `PORT`, health check on `/api/ready`.               |
| Routing      | Project config `routes`                        | `/api/*` and `/.well-known/*` → server; `/*` → static with SPA fallback.                                                   |

The published build uses Expo's single-page output because the hosting layer answers unknown page paths with the root `index.html`. Static output writes literal files such as `circle/[id].html`, which a host cannot match to `/circle/42`. Preview and local development keep `static` output; only the publish build sets `CIRCLES_WEB_OUTPUT=single`, and any other value fails the build. The web client already calls the API at `window.location.origin`, so the same-origin `/api/*` rule needs no client change.

## Local verification (12 Nov 2026)

A clean copy of the checkout with an empty pnpm store built in 43 seconds (1,278 packages downloaded in 7.2 seconds; web bundle 30.7 seconds with a warm Metro cache, about 2 minutes uncached), well within the 5-minute static build budget. The output was `dist-web/index.html`, `_expo/`, `assets/`, `favicon.ico` and `app-routes.json` (7.6 MB). A local server with SPA fallback returned 200 and rendered the correct screen for 15 routes, including the dynamic `/circle/:id`, `/chat/:id`, `/live/:id`, `/person/:id`, `/updates/:id` and `/moderation/:circleId` pages, with no page errors; a missing asset returned 404 rather than the app shell. `tests/published-web-build.test.ts` covers the output setting and the build script.

## Owner steps before the first publish

1. Set the container environment from `.env.example`: `CIRCLES_APP_ID`, `CIRCLES_SESSION_SECRET`, `SUPABASE_DATABASE_URL`, `SUPABASE_AUTH_URL`, `SUPABASE_AUTH_PUBLISHABLE_KEY`, `CIRCLES_EMAIL_AUTH_ENABLED=true`, and the Supabase Storage settings.
2. Put the web export and the API behind one origin. Route `/api/*`, `/starter/*` and `/.well-known/*` to the container and every other path to `index.html`. The container serves the Universal Links / App Links files with `application/json` and answers 404 until `APPLE_TEAM_ID` / `ANDROID_CERT_SHA256` are set (docs/environment-setup.md). If the host cannot route `/.well-known/*` to the container, the web build also writes the files into `dist-web/.well-known/`; then make sure the host serves `apple-app-site-association` (no extension) as `application/json` without a redirect, and note that an unconfigured file falls back to `index.html` instead of 404.
3. After the domain is known, set `FRONTEND_ORIGIN` to that exact origin.
4. Add `<origin>/account/confirmed` and `<origin>/account/reset` to the Supabase Auth redirect allow-list, and configure custom SMTP.
5. Confirm `/api/ready` returns 200 and that email sign-in, a circle page, and a media upload work on the published domain.
6. For iOS and Android, run EAS Build after changing `com.circlesapp.circles` to the buyer's bundle id.

Native app builds are separate and are not covered by web publication.

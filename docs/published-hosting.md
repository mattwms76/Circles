# Published hosting (B60)

Preview runs inside a Manus sandbox, which can be suspended or replaced, so it is not an always-on service. Circles becomes always-on only when it is published on Manus hosting with a hosting mode the owner selects. This document describes the publication contract that is now declared and what still needs the owner.

## Shape

Circles publishes as a static web frontend plus a container API on the same origin.

| Part         | Source                                         | Notes                                                                                                                      |
| ------------ | ---------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| Web frontend | `scripts/build-published-web.sh` → `dist-web/` | Installs the committed lockfile with pnpm 9.12.0, then runs `expo export --platform web` with `CIRCLES_WEB_OUTPUT=single`. |
| API          | `Dockerfile`                                   | Unchanged: Node 22.23.4 (digest-pinned), `node dist/index.js`, honours `PORT`, health check on `/api/ready`.               |
| Routing      | Project config `routes`                        | `/api/*` → server; `/*` → static with SPA fallback.                                                                        |

The published build uses Expo's single-page output because the hosting layer answers unknown page paths with the root `index.html`. Static output writes literal files such as `circle/[id].html`, which a host cannot match to `/circle/42`. Preview and local development keep `static` output; only the publish build sets `CIRCLES_WEB_OUTPUT=single`, and any other value fails the build. The web client already calls the API at `window.location.origin`, so the same-origin `/api/*` rule needs no client change.

## Local verification (12 Nov 2026)

A clean copy of the checkout with an empty pnpm store built in 43 seconds (1,278 packages downloaded in 7.2 seconds; web bundle 30.7 seconds with a warm Metro cache, about 2 minutes uncached), well within the 5-minute static build budget. The output was `dist-web/index.html`, `_expo/`, `assets/`, `favicon.ico` and `manus-routes.json` (7.6 MB). A local server with SPA fallback returned 200 and rendered the correct screen for 15 routes, including the dynamic `/circle/:id`, `/chat/:id`, `/live/:id`, `/person/:id`, `/updates/:id` and `/moderation/:circleId` pages, with no page errors; a missing asset returned 404 rather than the app shell. `tests/published-web-build.test.ts` covers the output setting and the build script.

## Owner steps before the first publish

1. Rotate the database password and give the new connection string to the project (B07); publishing with the exposed password would carry it into production.
2. Choose a hosting mode. Reserved (`always_on`) keeps one instance running and needs the owner's confirmation in the Manus dashboard; Autoscale (`on_demand`) can scale to zero and has cold starts.
3. After the domain is known, set `FRONTEND_ORIGIN` to the exact published origin. CORS, email sign-in redirects and the Manus sign-in callback all use it.
4. Add `<origin>/account/confirmed` and `<origin>/account/reset` to the Supabase Auth redirect allow-list.
5. Publish, then confirm `/api/ready` returns 200 and that sign-in, a circle page and a deep link load on the published domain.

Native app builds are separate and are not covered by web publication.

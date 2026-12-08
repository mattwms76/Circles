# Circles

A mobile social app for iOS, Android and the web, built around joinable interest communities called circles.

## Screenshots

These were taken from the web build at a 390×844 phone size, running against the Circles Supabase backend. They show a throwaway demo account with sample data ("Sunday Hikers (demo)"), not real members. The demo account and its data were deleted afterwards.

| Welcome | Home feed | Circle page | Interests |
| --- | --- | --- | --- |
| <img src="docs/screenshots/01-welcome.png" width="200" alt="Signed-out welcome screen"> | <img src="docs/screenshots/02-home-feed.png" width="200" alt="Home feed showing a demo post"> | <img src="docs/screenshots/03-circle-page.png" width="200" alt="Demo circle page, Feed tab"> | <img src="docs/screenshots/04-interests-onboarding.png" width="200" alt="Optional interests set-up"> |
| Signed-out welcome, with a built-in example circle | Home feed with one demo post | A private demo circle, Feed tab | Optional interests step after sign-in |

## What it is

Circles is an Expo / React Native / TypeScript app. People post photos, videos and text, find other people and circles that share their interests, and talk in private, group and circle chats. Circle owners and moderators look after their own communities, and live video lets a host broadcast to an audience with live chat.

The interface uses a coral-and-porcelain design with an overlapping-ring logo.

Signed-out visitors only see the sign-in screen. Inside the app, Teen Space (16–17) and Adult Space (18+) are kept separate, and under-16s cannot use Circles.

## Key features

- **Home feed and posts.** A photo-led feed of posts from people and joined circles. Members can create text, photo and video posts, with reactions, comments, sharing and reporting. Video posts show a poster frame and only load the video when played.
- **Circles.** Create, discover, join and leave public or private circles. Each circle has its own feed and a Home section with a welcome message, rules and one pinned post. The creator is the owner and can appoint moderators. Joining a private circle sends a request for approval.
- **Messaging.** Private direct messages and group or circle conversations, with sent and read states. Messages are stored on the server and refreshed by short-interval polling; they are not end-to-end encrypted.
- **Stories.** 24-hour Stories (text, photo or video) opened from the portrait row on Home, with watched or unread rings.
- **Live video.** Real WebRTC live broadcasts with audience chat. The server picks the transport: a LiveKit SFU when it is configured, otherwise a peer-to-peer fallback that needs a TURN relay in production. There are no simulated or prerecorded "live" streams.
- **Discover and onboarding.** Search across people, circles, posts and live streams. An optional setup flow lets new members choose interests and see matching public circles.
- **Updates.** An activity inbox for comments on your posts and approvals of your circle requests, with per-category preferences.
- **Safety and moderation.** Member reporting, a Reports workspace for circle owners and moderators (keep or remove a reported post, reporter identities hidden), and push notifications through Expo.

## Built with Grok

Circles was built mainly with Grok and Grok Build. Nearly all of the commits on `main` are authored by Grok, covering the app, the API, the database migrations, the tests and the documentation. README updates have also been committed by Matthew Williams.

Some earlier work used other tools. `Co-authored-by` trailers on `main` credit Perplexity and Manus, and Cursor appears in earlier commits. One example is the announcements change, first committed by Cursor Agent and then recorded on `main` under the Grok author with the same tree. This note does not rewrite that history.

### How Grok was used

Grok's commits add and change the Expo app, the Express and tRPC API, the PostgreSQL migrations, the tests and the docs. The app does not call the xAI API. This repository does not store Grok Build session links.

**Grok Build session links**

Matthew: paste Grok Build session links in the list below.

- (none added yet)

The separate admin console lives in [mattwms76/Circles-Admin](https://github.com/mattwms76/Circles-Admin).

## Tech stack

| Layer | Technology |
| --- | --- |
| Mobile and web client | Expo (SDK 58), React Native 0.88, React 19, Expo Router, NativeWind (Tailwind CSS) |
| API | Node.js 22, Express, tRPC 11, Zod, Drizzle ORM |
| Database | Supabase PostgreSQL, private schema `circles_app`, accessed through a restricted runtime role |
| Authentication | Supabase email and password, with durable server-side sessions (maximum 12 hours) |
| Media | Supabase Storage; user uploads are encrypted with authenticated encryption before storage and served only after access checks |
| Live video | WebRTC through the LiveKit fork `@livekit/react-native-webrtc`, with `@config-plugins/react-native-webrtc`, a LiveKit SFU, and a TURN relay fallback |
| Push notifications | Expo Notifications |
| Tooling | pnpm, Vitest, ESLint, GitHub Actions, Docker, EAS Build for native binaries |

## Architecture

```
Expo app (iOS / Android / web)
        │  tRPC + REST, session cookie or bearer token
        ▼
Express API (Node.js 22)  ──────►  Supabase Storage (encrypted media)
        │
        ▼
Supabase PostgreSQL: circles_app schema (social and live data)
                     circles_admin schema (settings and announcements read by the app)
        ▲
        │  separate restricted login
Circles Admin console (separate repo and deployment)
```

- The published web build is a static Expo web export served from the same origin as the containerised API (`/api/*` goes to the API, everything else to the web app).
- The API connects with the server-only `SUPABASE_DATABASE_URL` and a least-privileged database role. Production refuses the `postgres` superuser.
- **Circles Admin** is a separate web console for operators. It shares the same Supabase database but runs on its own origin with its own server, operator identities and restricted database login. The app reads platform settings and announcements from the admin schema through dedicated database functions.

## Getting started

Requirements: Node.js 22.12 or later (22.23.4 is pinned in `.nvmrc`) and pnpm 9.12.0, as pinned in `package.json`.

```sh
git clone https://github.com/mattwms76/Circles.git
cd Circles
pnpm install --frozen-lockfile

umask 077
cp .env.example .env
chmod 600 .env
# Fill in the runtime values you are authorised to use, then:
pnpm check:env --mode runtime
```

Start the API (port 3000) and Metro (port 8081):

```sh
# Linux: one supervised process for both
pnpm dev

# macOS or other POSIX systems: two terminals
pnpm dev:server
pnpm dev:metro
```

See the [environment setup guide](docs/environment-setup.md) for public versus private settings and native-device API addresses. The existing database has already been migrated; do not run `db:push` or seed it as part of setup.

### Checks

```sh
pnpm verify        # format, environment template, types, lint, tests, API build
pnpm verify:quick  # format, types and lint only
```

GitHub Actions CI runs the same checks on pushes and pull requests, then compiles the web, iOS and Android Expo bundles. These bundles are not signed store builds.

## Project status

Circles is in active development and has not been released to the App Store or Google Play. Still open, according to the repository's own notes:

- End-to-end testing on physical iOS and Android devices, including camera and microphone.
- A production TURN relay or scalable streaming setup for Live on restrictive networks.
- Signed store builds and store submission. The application ID `com.circlesapp.circles` is a placeholder.
- Starter images in `public/starter/` are original abstract illustrations drawn for this repository. They are not photographs. The named sample creators are fictional. Replace the files with your own community images before a commercial launch if you want real photography.

There is no public deployment of Circles yet. See [Getting started](#getting-started) to run it locally.

## Licence

Copyright (c) 2026 Matthew Williams. All rights reserved.

The source in this repository is published for viewing only. No permission is granted to use, copy, modify, distribute or sublicense it without prior written permission. See [LICENSE](LICENSE).

## Documentation

- [Documentation index and guides](docs/)
- [Published hosting](docs/published-hosting.md)
- [Continuous integration](docs/continuous-integration.md)
- [Live media: LiveKit SFU and TURN fallback](docs/livekit-sfu-deployment.md)
- [Release readiness](docs/release-readiness.md)

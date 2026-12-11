# Circles

Circles is an Expo / React Native / TypeScript mobile social app for iOS and Android, with a responsive Expo Web preview. Its coral-and-porcelain interface combines a photo-led feed, people discovery, joinable circles, member feeds, group conversations, private messaging and actual peer-to-peer live video.

## Built with Grok

I (Matthew Williams) built Circles mainly with Grok and Grok Build, with some work from Cursor Agent and from other tools the history still names.

Most commits on `main` are authored by Grok (`noreply@x.ai`). Many later commits include a `Co-authored-by: Grok` or `Co-authored-by: Grokbuild` trailer, and Cursor Agent authored some commits. A `.mailmap` file keeps the maintainer name consistent. Git history is the record; this section does not quote commit counts.

## How Grok was used

Grok Build agents wrote code via pull requests. I directed that work and reviewed it before it landed on `main`. Session notes are not in the repository (`.grok/` and `GROK.md` are gitignored).

### Work a reviewer can open

Grok for Builders asks for a public repository and links to the work. These are the public ones:

- Repository: https://github.com/mattwms76/Circles
- Project page: https://mattwms76.github.io/Circles/
- Companion console: https://github.com/mattwms76/Circles-Admin
- Licence: [MIT](LICENSE)

There is no separate public session-log URL. `.grok/` and `GROK.md` stay gitignored. The pull requests on this repository are the build record.

## Running the app

The app uses Metro on port **8081** and the API on **3000**. Sign-in is Supabase email and password. Media bytes go to Supabase Storage, or to the optional database ciphertext store when object storage is not configured. See the operator notes at the repository root before taking over an existing database.

The primary datastore is Supabase PostgreSQL, private schema `circles_app`. The API uses the server-only `SUPABASE_DATABASE_URL` with the `circles_app_login` session-pooler principal (production refuses the `postgres` superuser), certificate-verified TLS, then sets the restricted `circles_app_runtime` role per connection. Owner migrations and ops scripts may use separate privileged credentials; do not pass legacy `DATABASE_URL` (MySQL) or the superuser URL to the API. Numeric user IDs and durable session revocation are retained.

```sh
pnpm dev
```

This default is a Node.js 22 foreground supervisor requiring Linux/procfs, owning only its API and Metro children and refusing busy ports. It is not a deployment/service manager. For direct Node.js 22 POSIX development, run `pnpm dev:server` and `pnpm dev:metro` in separate terminals; those commands do not provide supervisor ownership or health-based restarts. Both local API paths load an owned, non-symlink, mode-0600 project-root `.env` (maximum 64 KiB) before eager backend imports, preserve existing process values including empty values, and strip legacy administrative database URLs. Production build/start still require injected settings and do not load local files.

The private schema and original app data have already been migrated. Do not rerun schema-push commands, archived MySQL migrations or seeding as setup or recovery; use `pnpm db:check` to validate offline Drizzle artifacts. The original managed `DATABASE_URL` remains only an administrative transfer/rollback source and must not be passed to the API. See [the migration guide](docs/private-supabase-migration.md) and [applied cutover record](docs/supabase-cutover-confirmation.md). Development and published API instances use the same selected database; test writes affect stored data. Personal actions require Supabase email/password sign-in.

## Environment configuration and GitHub CI

For an independent clone, use Node.js 22 and the `pnpm@9.12.0` version pinned in `package.json`. Set `umask 077`, copy `.env.example` to `.env`, enforce `chmod 600 .env`, fill only authorized runtime values, and run `pnpm check:env --mode runtime` before starting the API. The checker alone neither injects settings into later processes nor proves readiness. The [environment setup guide](docs/environment-setup.md) explains public versus private settings, native-device API addresses, OAuth origins, and encrypted-media key handling. Real environment files are ignored by Git. In the managed app, platform-injected values retain priority over local placeholders.

The [GitHub CI workflow](.github/workflows/ci.yml) runs on `main` pushes, pull requests, and manual dispatches. It verifies the environment contract, dependency security advisories, TypeScript and regression tests, then compiles the API and web/iOS/Android Expo bundles without production credentials or database writes. Read [continuous-integration.md](docs/continuous-integration.md) for build artifacts and local reproduction. Bundle compilation is not a signed native release. Use EAS Build for Android and iOS binaries. The placeholder application id is `com.circlesapp.circles`; replace it in `app.config.ts` and `shared/oauth-redirect-contract.ts` before a store submission.

## Durable sessions and API recovery

Authentication requires a durable session row bound to the user, application and expiry. The session identifier is random, only its fingerprint is stored, and the maximum lifetime is 12 hours. Missing/revoked/expired rows or unavailable storage fail closed. REST and tRPC logout revoke every valid credential presented in that request; client logout captures the native bearer before clearing local credentials and account caches. Remote revocation failure is reported honestly after local cleanup. `auth.logoutAll` revokes every active Circles session for the account via the session watermark.

The applied PostgreSQL baseline includes the private durable-session table and indexes; original MySQL migrations are archived provenance, not PostgreSQL instructions. Existing stateless credentials must sign in again. Keep `CIRCLES_MEDIA_ENCRYPTION_KEY` (and the session signing secret when legacy key derivation is in use) stable across deploys so existing ciphertext remains decryptable. Do not rotate keys as a logout workaround, and do not run unrelated historical remediation migrations over this source.

The [API recovery guide](docs/api-recovery.md) documents `pnpm recover:api`, including guarded local-manager dry-run/apply and DB-free `--verify-only` after an operator runtime refresh. The utility discovers **50** source-derived query procedures, never invokes mutations to fabricate test context and fails strict mode on missing real authentication, existing IDs or viewer context. Example public verification (replace the origin with the current configured result):

```sh
pnpm recover:api --verify-only --project-dir /absolute/path/to/Circles \
  --api-base-url https://current-api-origin.example --strict
```

The versioned [Expo/tRPC Recovery and Security skill](skills/expo-trpc-recovery-security/SKILL.md) contains the reusable workflow, tested utility wrapper and safe manifest template. Install the skill from its SKILL.md when adapting the workflow to another checkout; saving the source folder is not an account-installation claim. Its bundled script delegates to `scripts/recover-api.mjs` and needs an explicit current app `--project-dir` and reviewed definitions if adapted to another app.

## Product areas

`app/(tabs)/` contains Home, Discover, Circles, Messages and Profile. `app/circle/[id].tsx` connects circle feeds, membership and governance. `app/chat/[id].tsx` connects private and group conversations. `app/create.tsx` handles text/photo/video/multi-photo posts, stories, circle creation and broadcast setup. `app/live/` contains actual live discovery, LiveKit SFU / WebRTC P2P video, scheduled streams and audience chat.

Reusable native primitives and responsive layout live in `components/`. The public types live in `shared/social.ts`. The social API is `server/social-router.ts`, which delegates to focused modules (`social-core.ts` for shared permission helpers, `social-circles.ts`, `social-posts.ts`, `social-comments.ts`, `social-messages.ts`, `social-profiles.ts`, `social-feed.ts`; `social-service.ts` is only an index). Age-space (Teen/Adult) rules are in `age-space.ts` and `age-gate.ts`; live signaling and room management live in `server/live-router.ts` and `server/livekit-rooms.ts`. `drizzle/*schema.ts` defines durable social, live, stories, safety and moderation state. Media bytes use managed object storage, with database-backed ownership and protected upload requests.

Circle creators are owners. Only owners can appoint or demote moderators. Owners and moderators can approve private membership requests, manage permitted members and remove group content, but cannot remove the owner. Private circles and conversations are checked server-side. Joining a private circle creates a pending request until approved. Messaging and group chat combine authenticated SSE routing notifications (`/api/realtime/events`) with short-interval polling fallback and persistent records, with sent/read states; they do not claim end-to-end encryption. Phones can receive push alerts through Expo: the device registers once after sign-in (`push.register`) and unregisters on sign-out (`push.unregister`); a failed send is logged and never blocks the action.

User-uploaded attachments are encrypted with authenticated AES-256-GCM encryption before they enter object storage. The underlying stable storage object contains ciphertext, not publicly readable private media. The app reads the original media through `/api/media/` only after current resource-access checks; native clients send their validated Bearer session and web clients use their application session cookie. Everything requires a signed-in session, including public profiles, circle covers and public posts and their media; signed-out visitors only see the sign-in screen. Within the signed-in app, Teen Space (16-17) and Adult Space (18+) content stays separate. Private posts and conversation attachments require their current membership or participant permissions. This is server-managed encryption, not end-to-end messaging encryption. Armed/production deployments require an explicit 32+ character `CIRCLES_MEDIA_ENCRYPTION_KEY`; rotating that key requires a media-key re-encryption migration (`operations/recovery/`) to preserve decryptability.

## Native and live-video requirements

Expo Web previews the common React Native UI. Expo Go can preview ordinary social screens but cannot load `@livekit/react-native-webrtc`. Live video on native devices requires a **development or release build** containing the LiveKit WebRTC native modules and Expo config plugin. Produce that binary with EAS Build (`eas build -p android` or `eas build -p ios`) after replacing the placeholder bundle id. No store release artifact is implied by a source checkpoint.

Circles supports two real live-video transports selected by server configuration: **LiveKit SFU** (`LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`, preferred for production rooms up to `LIVE_SFU_VIEWER_LIMIT`, default 200 viewers; see [docs/livekit-sfu-deployment.md](docs/livekit-sfu-deployment.md)) and an authenticated **WebRTC P2P** fallback backed by Cloudflare Realtime TURN or self-hosted coturn (`operations/relay/` or `operations/coturn/`). Signaling, room tokens, viewer membership and chat are authenticated. Physical-device / multi-network verification remains a launch requirement. There are no simulated or prerecorded “live” broadcasts.

Streams and viewers have short heartbeat leases. A broadcast becomes discoverable to other people only after camera capture is ready; an interrupted or expired host cannot leave a permanent live listing. Normal cleanup ends a host stream or leaves a viewer session, while leases cover crashes and forced termination. Native broadcasting is blocked before stream creation in unsupported Expo Go.

Uploads accept JPEG, PNG, WebP and MP4 up to 20 MB. Other native media formats require conversion before upload. In development and release builds the app re-encodes picked and recorded videos on the device to roughly 720p H.264 MP4 (about 2 Mbps) before upload, and keeps the original when the encode is not smaller or fails; web and Expo Go upload the original. Video posts also upload one small poster frame (JPEG, at most 1280 px and 1 MB after server re-encoding) so feeds show the still and only fetch the video when a member presses play; see [docs/video-posters.md](docs/video-posters.md). Posters need prepared migration 0058; until it is applied, video posts publish without one. User-generated content moderation is provided through member controls and reporting records; automated abuse detection, server-side video transcoding, commercial ranking infrastructure and store submission are not claimed.

## Checks

Run the local merge gate before every push or merge. It runs the main CI job's checks in order and stops at the first failure:

```sh
pnpm verify          # format, env template, types, zero-warning lint, tests, remediation contracts, API build
pnpm verify:quick    # format, types and lint only
pnpm hooks:install   # once per clone: runs verify:quick before every git push
```

With PostgreSQL 16 and 17 and the `age` CLI installed locally (as CI installs them), `pnpm verify` runs `test:ci`, so PostgreSQL-backed suites must run rather than skip. `.npmrc` sets `engine-strict`, so installs refuse Node older than the `engines` floor. While GitHub Actions is unavailable, `pnpm verify` is the only merge gate; CI does not replace it.

The native launcher, splash, adaptive icon and monochrome assets use the Circles ring identity. Platform logo metadata is separate from bundled native assets.

## Photography

Starter community photography was collected through image search for mountain landscapes, café moments and portrait studies. The named sample creators are fictional and are not endorsements or identities of the photographed people. Source results include The Photo Hikes for mountain images, Pexels café photography and portrait photography examples. The images are used as replaceable starter content; confirm usage rights and replace with your own licensed community imagery before a commercial launch.

## License

MIT. See [LICENSE](LICENSE).

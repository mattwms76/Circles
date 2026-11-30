# Circles API and native release handoff

The API-only multi-stage Dockerfile uses Node **22.23.4**, pinned to the verified official multi-platform manifest, and pnpm **9.12.0** with frozen lockfile installs. It compiles without database, OAuth or storage credentials and runs as nonroot UID10001 on port3000. No container or signed native artifact is claimed merely by this source configuration.

`/api/health` is process liveness. `/api/ready` is the deployment health route: it checks the restricted `circles_app_runtime` connection, the 27-table application-contract inventory, and the private forced-RLS OAuth store with its exact backend policy/privileges. It returns only the sanitized, no-store booleans `{ ok, liveRelay, liveReady }`. `ok` controls the HTTP `200`/`503` core-backend status; `liveRelay` reports whether a server-only, production-grade live media transport passed local safety validation (LiveKit SFU settings, or a TURN relay for the P2P fallback); and `liveReady` is exactly `ok && liveRelay`. Missing/unsafe production relay setup disables live operations rather than taking down unrelated feed, authentication and DM routes. A live-enabled deployment policy must require `liveReady: true`, then separately complete its real authenticated relay/network verification; this endpoint neither contacts nor proves a relay.

## Managed configuration

Preserve the fixed mobile ports and existing features. The container declaration is:

```json
{ "deploy": { "dockerfilePath": "Dockerfile", "healthPath": "/api/ready" } }
```

The frontend/Metro remains8081 and the API remains3000. Keep auto-publish off. Publication is separate and requires the release owner's approval and an accepted canonical checkpoint; do not submit store builds or publish merely to make an attestation pass.

## Native profiles

`eas.json` contains an internal standalone `preview` profile and a `store` profile. Android preview is an APK; Android store is an AAB, and iOS uses its corresponding internal/store archive. Preserve app scheme, bundle/package IDs and the native WebRTC plugin. This does not add a development-client dependency or make ExpoGo capable of WebRTC.

The owner must configure the release account/signing path through the Dashboard, provide Android/Apple enrollment and signing access, and set the public API base to the actual stable deployed HTTPS origin before a store build. Never use an ephemeral Preview origin in a store binary. Do not put private keys, tokens or environment values in EAS JSON, images or Git.

## Readiness evidence

Before a release, the target database must pass `pnpm check:schema --catalog <export.json>` for the current `deployment/schema-requirements.json`. The release attestation records `schema.catalogCheck: "passed"` and that file's SHA-256; a missing, failed, or stale value blocks the release.

Run `node scripts/check-release-readiness.mjs --input deployment/release-readiness.example.json`. The example intentionally remains blocked. This checker validates value-free operator attestations; it is not a Docker build, provider request, signed-build verification or physical-device test by itself. Record real provenance only after the operation occurred. Synthetic tests, unsigned JS bundles, browser Preview and ExpoGo do not close signed/native release outcomes.

For native device evidence, copy `deployment/native-evidence.example.json` to a private file outside the Git tree (mode `0600`, owner-only directory), fill it in after a real run on a physical device with an installed `development-build`, `internal-distribution-build` or `release-build`, set each check to `passed`, `failed` or `blocked`, then run `pnpm verify:native -- --evidence-file <path> --project-dir .`. The source-contract half of that check runs without evidence.

A production live-enabled release additionally needs a live media transport. Real host/viewer checks across networks remain mandatory before live compatibility is claimed.

## Live media: LiveKit SFU (preferred) and TURN

Full guide: [docs/livekit-sfu-deployment.md](../docs/livekit-sfu-deployment.md).

1. **LiveKit Cloud account:** create a project at [cloud.livekit.io](https://cloud.livekit.io), then create an API key under **Settings → API keys**.
2. **Server-only secrets on the API service:** `LIVEKIT_URL=wss://<project>.livekit.cloud`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET` (at least 32 bytes in production), and optionally `LIVE_SFU_VIEWER_LIMIT` (default 200). Never put them in `EXPO_PUBLIC_*`, EAS JSON, images or Git.
3. **Webhook:** under **Settings → Webhooks**, add `https://<api-origin>/api/livekit/webhook` and sign it with the same API key. The endpoint verifies each signature and returns `404` while LiveKit is unset.
4. **TURN for the SFU:** LiveKit Cloud includes TURN. If you self-host LiveKit, enable its `turn:` section (TLS 5349/443, UDP 3478).
5. **TURN for the P2P fallback:** with LiveKit unset, production fails `pnpm check:env` and `/api/ready` (`liveRelay: false`) unless exactly one relay is configured: managed Cloudflare Realtime TURN (`CLOUDFLARE_TURN_KEY_ID`, `CLOUDFLARE_TURN_KEY_API_TOKEN`) or coturn TURN REST (`TURN_SERVER_URLS`, `TURN_SHARED_SECRET`, see [docs/turn-relay-deployment.md](../docs/turn-relay-deployment.md)). Credentials are minted per join and expire after 10 minutes.
6. **Native:** rebuild with EAS. `@livekit/react-native-webrtc` and `@livekit/react-native-expo-plugin` replace `react-native-webrtc`.
7. **Attestation:** set `live.transport` to `"sfu"` in the release-readiness input, then record `evidence.liveSfu`.

Protected media/key continuity has a separate manual guide under `operations/recovery/`. The private `circles_auth` helper migration must be applied before serving the changed OAuth code; recreate it empty during recovery rather than replaying old pending OAuth state.

Sources for the runtime pin: [Node22 security release](https://nodejs.org/en/blog/release/v22.23.4), [security advisory](https://nodejs.org/en/blog/vulnerability/october-2026-security-releases), and [official image manifest](https://hub.docker.com/v2/repositories/library/node/tags/22.23.4-bookworm-slim).

## Credential-free container runner validation

`container-validation.yml` is manual-only, uses a standard runner with contents:read and does not publish or upload artifacts. It builds the pinned Node22.23.4/pnpm9.12 image, validates the pinned public Supabase CA under the nonroot runtime user, then checks liveness while deliberately expecting503private-data/OAuth readiness without database credentials. Its temporary signing value is generated only for the disposable container, never used for accounts/data and discarded. A passing run proves this image-build/filesystem/startup/fail-closed boundary, not a deployed production API, valid signing/provider configuration or native-device test. The final image must retain `server/certificates/supabase-root-2021.crt`; removing that runtime copy breaks verified TLS connections even if liveness passes.

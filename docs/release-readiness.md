# Release readiness

The value-free attestation at `deployment/release-readiness.example.json` is the source for the release checker. It records evidence references and pass/fail outcomes only; never place secrets, account data, private URLs or signing credentials in it.

Run `pnpm check:release -- --input deployment/release-readiness.example.json`. Core store readiness and Live readiness are reported separately. A store release can be ready while Live remains unavailable; when `live.enabled` is false, missing TURN, native WebRTC, camera, microphone, host/viewer, teardown, or network evidence does not block the core release. If Live is explicitly requested, its checks gate the checker’s exit code. `live.availability` is `available` only when both core and Live checks pass.

## Store release gates

For each required platform, record a real native store build with `signing: "signed"`, its SHA-256 artifact digest, a non-secret build-provenance reference and a signing-evidence reference. Record physical-device core acceptance (not simulator-only) for native modules, sign-in, deep links, secure storage and private reads. Camera, microphone, host/viewer operation and teardown are additional Live-only checks.

Record real account-flow acceptance for existing-account sign-in, first-time account creation, durable session restore, logout revocation and account recovery. Record encrypted-backup acceptance for an encrypted artifact, checksum verification and reviewed backup scope. Separately record an isolated restore, verified data integrity and confirmation that the rehearsal made no production writes. Each checklist must have `status: "passed"`, `source: "real"`, a non-secret `evidenceRef`, and every named check set to `true`.

## Optional Live activation gates

Keep `live.enabled` false until the release owner has reviewed the real Live evidence. To make it available, set it true only after the TURN provider and both server settings are configured and attested, and the real Live checklist passes: authenticated TURN credentials, forced-relay media, a host and viewer on different networks, and acceptance on physical iOS and Android devices.

Production still fails closed unless `CIRCLES_LIVE_RELEASE_ACCEPTED=true`, `CIRCLES_PLATFORM_SETTINGS_ENABLED=true`, the admin Live flag is enabled, and valid TURN configuration is present. `/api/ready` reports `liveReady: false` until the explicit production acceptance switch, platform-settings integration, database-backed admin flag and TURN configuration all pass. The public platform status also keeps Live unavailable when the admin flag or relay configuration is missing. Keep `CIRCLES_LIVE_RELEASE_ACCEPTED=false` otherwise.

## Live media transport

Set `live.transport` to `"sfu"` when production uses LiveKit, or to `"p2p"` (the default when the field is absent) for the TURN-backed fallback. For `sfu`, declare a `livekit-sfu` provider with `LIVEKIT_URL`, `LIVEKIT_API_KEY` and `LIVEKIT_API_SECRET`, and record `evidence.liveSfu` with `sfuTokens`, `subscribeOnlyViewers`, `adaptiveSimulcast`, `reconnect`, `hostViewerDifferentNetworks`, `iosPhysicalDevice` and `androidPhysicalDevice`. A TURN relay is not required for `sfu`. For `p2p`, the `turn-relay` provider can declare either `TURN_SERVER_URLS` and `TURN_SHARED_SECRET` (coturn) or `CLOUDFLARE_TURN_KEY_ID` and `CLOUDFLARE_TURN_KEY_API_TOKEN` (Cloudflare Realtime TURN), together with the existing `evidence.liveRelay` checklist.

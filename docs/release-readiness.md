# Release readiness

The value-free attestation at `deployment/release-readiness.example.json` is the source for the release checker. It records evidence references and pass/fail outcomes only; never place secrets, account data, private URLs or signing credentials in it.

Store gating additionally requires the closed phases1–9 `phaseAcceptance` evidence object generated from `deployment/phases-1-9-acceptance.template.json`, exact source commit/tree binding, current native identities and correct recent observation boundaries. See `docs/current-release-regressions.md` and `docs/phases-1-9-device-acceptance.md`. The template deliberately contains only `pending`/null evidence and cannot pass. Fixtures do not close schema/provider/device/hosting/store observations.

Run `node scripts/check-release-readiness.mjs --input /private/release-readiness.json --artifacts-dir /private/artifacts`. The CLI hashes actual local native artifact bytes and refuses missing, changed or symlinked files. Signature/identity/device/provider/store statements remain owner attestations requiring independently retained real records; byte hashing alone does not prove signing or execution. Run the dedicated phase gate as well. The value-free example is expected to remain blocked/pending.

Core and Live lanes remain separately reported. `live.enabled: false` keeps activation unavailable and does not let the Live runtime bypass its existing provider/device gates. Full phases1–9 acceptance still requires its explicit scoped observations, even if the owner leaves Live disabled after acceptance. `live.availability` is `available` only when both core and Live lanes pass.

## Store release gates

For each required platform, record a real native store build with `signing: "signed"`, its SHA-256 artifact digest, a non-secret build-provenance reference and a signing-evidence reference. Record physical-device core acceptance (not simulator-only) for native modules, sign-in, deep links, secure storage and private reads. Camera, microphone, host/viewer operation and teardown are additional Live-only checks.

Record real account-flow acceptance for existing-account sign-in, first-time account creation, durable session restore, logout revocation and account recovery. Record encrypted-backup acceptance for an encrypted artifact, checksum verification and reviewed backup scope. Separately record an isolated restore, verified data integrity and confirmation that the rehearsal made no production writes. Each checklist must have `status: "passed"`, `source: "real"`, a non-secret `evidenceRef`, and every named check set to `true`.

## Optional Live activation gates

Keep `live.enabled` false until the release owner has reviewed the real Live evidence. To make it available, set it true only after the TURN provider and both server settings are configured and attested, and the real Live checklist passes: authenticated TURN credentials, forced-relay media, a host and viewer on different networks, and acceptance on physical iOS and Android devices.

Production still fails closed unless `CIRCLES_LIVE_RELEASE_ACCEPTED=true`, `CIRCLES_PLATFORM_SETTINGS_ENABLED=true`, the admin Live flag is enabled, and valid TURN configuration is present. `/api/ready` reports `liveReady: false` until the explicit production acceptance switch, platform-settings integration, database-backed admin flag and TURN configuration all pass. The public platform status also keeps Live unavailable when the admin flag or relay configuration is missing. Keep `CIRCLES_LIVE_RELEASE_ACCEPTED=false` otherwise.

## Live media transport

Set `live.transport` to `"sfu"` when production uses LiveKit, or to `"p2p"` (the default when the field is absent) for the TURN-backed fallback. For `sfu`, declare a `livekit-sfu` provider with `LIVEKIT_URL`, `LIVEKIT_API_KEY` and `LIVEKIT_API_SECRET`, and record `evidence.liveSfu` with `sfuTokens`, `subscribeOnlyViewers`, `adaptiveSimulcast`, `reconnect`, `hostViewerDifferentNetworks`, `iosPhysicalDevice` and `androidPhysicalDevice`. A TURN relay is not required for `sfu`. For `p2p`, the `turn-relay` provider can declare either `TURN_SERVER_URLS` and `TURN_SHARED_SECRET` (coturn) or `CLOUDFLARE_TURN_KEY_ID` and `CLOUDFLARE_TURN_KEY_API_TOKEN` (Cloudflare Realtime TURN), together with the existing `evidence.liveRelay` checklist.

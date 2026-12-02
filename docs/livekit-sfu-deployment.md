# Live media: LiveKit SFU and the TURN-backed P2P fallback

Circles Live has two media transports. The **server** selects one for every join; the client never chooses.

| Transport | Selected when                                                     | Fan-out                                   | Viewer cap                                      | NAT traversal                                                                   |
| --------- | ----------------------------------------------------------------- | ----------------------------------------- | ----------------------------------------------- | ------------------------------------------------------------------------------- |
| `sfu`     | `LIVEKIT_URL`, `LIVEKIT_API_KEY` and `LIVEKIT_API_SECRET` are set | Host publishes once; LiveKit forwards     | `LIVE_SFU_VIEWER_LIMIT` (default 200, max 5000) | LiveKit's own ICE/TURN                                                          |
| `p2p`     | LiveKit is entirely unset                                         | Host sends one copy per viewer (P2P star) | 4 (`P2P_VIEWER_LIMIT`)                          | Required TURN relay in production: Cloudflare Realtime TURN or coturn TURN REST |

Production should run `sfu`. `pnpm check:env` warns when production has no LiveKit settings, and in that case fails unless a TURN relay is configured, so P2P never silently degrades to STUN-only media. A partial LiveKit configuration is an error, never a quiet fallback to P2P.

## What the server enforces

LiveKit tokens are minted only inside the existing `live.join` flow, after every existing check passes: the age gate and Teen/Adult space procedure, circle membership and visibility, blocks and takedowns, the host lease, and capacity. The token is returned in the join response as `sfu: { url, token, room, identity, hostIdentity, expiresAt }` and is valid for 10 minutes. LiveKit refreshes it itself while a participant stays connected.

- Room: `circles-live-<streamId>`. Identity: `circles-user-<userId>`. Both come from database ids, never from titles or client input.
- Host grant: `canPublish` for camera and microphone only, `canSubscribe: false`, `canPublishData: false`, no room admin or create rights.
- Viewer grant: hidden, subscribe-only (`canPublish: false`, `canPublishData: false`).
- Each token carries `circles.role` and `circles.generation` attributes so departures and reconciliation are bound to the join generation that the database authorized.
- `live.end` deletes the LiveKit room; `live.leave` removes that participant. Host heartbeats reconcile the room at most every 15 seconds and remove any identity that the database no longer authorizes (a viewer who left, was blocked, lost membership, or was replaced by a newer generation, or an identity that Circles did not mint).
- `liveViewers` stays the presence and count source, so viewer heartbeats, counts, moderation and the realtime push work unchanged.
- In `sfu` mode the database signalling rows and `live.relay` are unused (`live.relay` returns `CONFLICT`).

The API secret is server-only. It is never sent to clients, logged, or included in errors.

## LiveKit Cloud setup (recommended)

1. Create a project at [LiveKit Cloud](https://cloud.livekit.io). Choose a region close to your users, and review the pricing and data-residency terms.
2. In **Settings → API keys**, create a key for the Circles API. Note the key, the secret and the project URL (`wss://<project>.livekit.cloud`).
3. Set these as server-only secrets on the API service (never in `EXPO_PUBLIC_*`, EAS JSON, images or Git):

   ```bash
   LIVEKIT_URL=wss://<project>.livekit.cloud
   LIVEKIT_API_KEY=<key>
   LIVEKIT_API_SECRET=<secret>      # production requires at least 32 bytes
   LIVE_SFU_VIEWER_LIMIT=200        # optional; 1–5000
   ```

4. Webhook (recommended): in **Settings → Webhooks → Create new webhook**, set the URL to `https://<your-api-origin>/api/livekit/webhook` and pick the same API key as **Signing API key**. Use **Send a test event** to confirm that the endpoint answers `200`. The endpoint verifies every request with `WebhookReceiver` (a JWT signed with your key plus a SHA-256 hash of the body) and returns `401` otherwise. A verified `participant_left` for the current generation marks a viewer as left, or ends the stream when the host's current session leaves and has not already reconnected. Without the webhook, heartbeat leases still end the stream; the webhook just makes it faster. The route returns `404` when LiveKit is not configured.
5. TURN: LiveKit Cloud includes TURN/TLS on 443 for restrictive networks, so no Circles TURN settings are needed for `sfu`. You can leave `TURN_*`/`CLOUDFLARE_TURN_*` set as a rollback path.
6. Run `pnpm check:env` with the production environment, deploy, and confirm that `/api/ready` reports `liveRelay: true`. In `/api/ready`, `liveRelay` means "a production-grade media transport is configured" (LiveKit, or P2P with TURN).

## Self-hosted LiveKit

Follow LiveKit's self-hosting guide. Circles needs only:

- A TLS `wss://` URL for clients and the Twirp API on the same origin (the API calls it over `https://`).
- An API key and a secret of at least 32 bytes in `keys:`.
- **TURN enabled** in `livekit.yaml`, so viewers behind restrictive NATs and firewalls can connect:

  ```yaml
  turn:
    enabled: true
    domain: turn.<your-domain>
    tls_port: 5349 # or 443 behind a TLS-terminating load balancer
    udp_port: 3478
  webhook:
    api_key: <the key Circles uses>
    urls:
      - https://<your-api-origin>/api/livekit/webhook
  ```

- Open the RTC UDP port range and TCP fallback ports that the guide specifies, then load-test the room size you intend to allow before raising `LIVE_SFU_VIEWER_LIMIT`.

## Local development

```bash
# https://github.com/livekit/livekit/releases
livekit-server --dev            # API key "devkey", secret "secret", ws://127.0.0.1:7880
LIVEKIT_URL=ws://127.0.0.1:7880 LIVEKIT_API_KEY=devkey LIVEKIT_API_SECRET=secret pnpm dev
```

Plain `ws:` is accepted only for a loopback URL outside production.

## P2P fallback: always-on TURN

When LiveKit is not configured, production requires one TURN provider. Credentials are minted per join (and per relay refresh) with a 10-minute lifetime. Long-lived secrets never reach a client.

- **Cloudflare Realtime TURN (managed):** create a TURN key in the Cloudflare dashboard (Realtime → TURN), then set `CLOUDFLARE_TURN_KEY_ID` and `CLOUDFLARE_TURN_KEY_API_TOKEN`. The API calls `POST https://rtc.live.cloudflare.com/v1/turn/keys/<id>/credentials/generate-ice-servers` with a short `ttl`, keeps only the authenticated `turn:`/`turns:` URLs (dropping STUN and the browser-blocked alternate port 53), and returns those credentials to the client. Provider errors fail the join without echoing the response body or the token.
- **coturn (self-hosted TURN REST):** set `TURN_SERVER_URLS` and `TURN_SHARED_SECRET` as described in [turn-relay-deployment.md](turn-relay-deployment.md). The API derives `username = <expiry>:user-<id>` and `credential = base64(HMAC-SHA1(secret, username))`.

Configure exactly one of these. Setting both is a configuration error.

## Rollout

1. Deploy with LiveKit unset: behavior is unchanged (`p2p`, 4 viewers, TURN required in production).
2. Set the LiveKit variables (and the webhook) in staging, then run host and viewer tests on different networks, including iOS and Android physical devices. Record the result as `evidence.liveSfu` in the release-readiness attestation with `live.transport: "sfu"` (see [release-readiness.md](release-readiness.md)).
3. Set the same variables on every production API instance in one deploy, ideally when no stream is live. The transport is read per join, not stored per stream, so a stream that started on one transport is not migrated: after a switch, end any stream that is still live (or let its host restart it) so that the host and viewers use the same transport. Do not run instances with different transport settings behind the same load balancer.
4. Roll back by removing the three LiveKit variables in the same way. Joins return to `p2p`, so keep a TURN provider configured until the SFU is proven.

Native builds need a new EAS development or store build, because `@livekit/react-native-webrtc` replaces `react-native-webrtc` and adds the `@livekit/react-native-expo-plugin` config plugin. Expo Go cannot load either module.

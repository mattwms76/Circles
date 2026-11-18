# Live video: TURN provisioning decision pack (13 November 2026)

## Where things stand

- The code side is **done and verified**: short-lived TURN credential issuance
  (`server/turn-config.ts`), web/native refresh and production fail-closed guards are
  implemented; the owner-rendered coturn kit sits in `operations/relay/` with a
  step-by-step guide (`docs/turn-relay-deployment.md`) and a real Allocate verifier
  (`scripts/verify-turn-relay.mjs`). TURN tests pass (11/11 in the turn/coturn suites).
- The accepted architecture decision (`docs/live-scaling-options.md`) is: **keep the
  small-room P2P implementation (four-viewer admission), deploy coturn for
  connectivity, do not buy an SFU now.** LiveKit Cloud is the named candidate only for
  a future large-public-launch track.
- What is missing is **not code**: it is infrastructure only the owner can supply —
  a host, a public address/DNS name, and (for a hosted provider) a paid account.
  Owner deferred coturn setup on 23 October 2026; no paid service may be provisioned
  without authorization.

## The decision needed (pick one)

| Option | What it involves | Cost shape |
| --- | --- | --- |
| **A. Self-hosted coturn (recommended by the accepted decision)** | A small VPS with a public IP, DNS name (e.g. `turn.<domain>`), TLS certificate, UDP relay ports opened per the kit; set `TURN_SERVER_URLS` + `TURN_SHARED_SECRET` in the API environment; run `scripts/verify-turn-relay.mjs` and a forced-relay two-device call to prove it. | VPS only (small, flat monthly). |
| **B. Hosted TURN provider** | Account with a TURN provider; requires a separate backend credential adapter (a provider API key must **not** be put in `TURN_SHARED_SECRET`); then the same verify + forced-relay proof. | Metered by GB/minute; needs the adapter built first. |
| **C. Defer again** | Live stays STUN-only: most home networks connect; symmetric-NAT/corporate viewers may fail. Nothing else changes. | £0. |

## After the choice

1. Owner supplies the host/DNS (A) or provider account (B).
2. Deploy with the kit, set the two server env values, restart the API.
3. Verify: `verify-turn-relay.mjs` Allocate success + a real forced-relay host/viewer
   call on two networks. Only then is "production TURN" claimed.

## SFU note

An SFU (LiveKit/mediasoup) is a new media architecture — room/access-token adapter,
publish/subscribe grants, webhook reconciliation, native SDK transport — estimated in
the scaling doc as a deliberate project, not a configuration change. It is **not**
implemented here; it should only start as its own authorized project when audience
sizes actually exceed the four-viewer P2P design.

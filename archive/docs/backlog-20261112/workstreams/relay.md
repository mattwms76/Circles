# TURN relay kit and multi-instance sign-in (B08, B02) — summary

Branch `backlog/relay` (18 files), later merged into `the previous platform/backlog-phases-2026-11-12`. No relay was deployed and no production system was touched.

## Delivered

The owner deployment kit lives in `operations/relay/`: `turnserver.conf` (REST ephemeral credentials, TLS on 5349, UDP/TCP on 3478, a bounded relay port range, quotas, and denial of private, loopback, metadata and mapped-IPv6 peers), a host-networked read-only `compose.yaml`, `circles-coturn.service`, `firewall.nft` and `deploy-certificate.sh`. `docs/turn-relay-deployment.md` is the provisioning, DNS, firewall, TLS, renewal, rotation and verification runbook, and `docs/live-scaling-options.md` compares the current four-viewer peer-to-peer star with LiveKit and mediasoup options (no SFU is implemented). `scripts/verify-turn-relay.mjs` performs real authenticated TURN allocations over UDP, TCP and TLS using the app's own credential minter; `scripts/rehearse-turn-relay.mjs` runs that against a local coturn.

For B02, `scripts/run-oauth-multi-instance-pg17.mjs` with `tests/oauth-multi-instance-pg17.test.ts` starts independent API processes against a disposable PostgreSQL 17 database and exercises sign-in that starts on one instance and completes on another.

## Bug found and fixed

The multi-instance drill exposed a real defect: `server/_core/oauth-pending-state.ts` selected cleanup candidates with `FOR UPDATE SKIP LOCKED`, which needs an UPDATE grant that the private runtime role deliberately lacks. On a real database every OAuth start returned 503 (SQLSTATE 42501). The candidate row lock was removed rather than widening privileges; cleanup stays capped at 32 rows and the atomic callback `DELETE ... RETURNING` is unchanged. Pre-fix evidence is in `oauth-drill-pre-fix.log`.

## Verification

The local coturn rehearsal passed 15 checks (app credentials accepted over UDP, TCP and TLS; private-peer permission, wrong secret and expired credentials all rejected). The OAuth drill passed 12 scenarios, including cross-instance completion, replay and wrong-binding rejection, cross-process logout and fail-closed behaviour when the table is missing. `pnpm check`, `lint`, `format:check` and `build` pass; the affected tests pass (39), and after the parallel full-suite runs hit 5-second timeouts under sandbox load, the timed-out tests plus the affected tests pass when run alone (9 files, 37 tests, `isolated-timeouts-and-affected.log`). The full suite is rerun once more on the integrated branch.

Docker and nftables are not available in the sandbox, so the Compose runtime and firewall load were not rehearsed.

## Owner gates

An approved public IPv4 host and DNS name, the coturn image digest, provider and host firewall rules, a trusted certificate with observed renewal, private distribution of `TURN_SERVER_URLS` and `TURN_SHARED_SECRET` to every API instance, external allocation tests, forced-relay native host/viewer media across real networks, deployed multi-instance acceptance, and a choice of SFU path. Live streaming should stay fail-closed until these pass.

# Optional Live provider and local-network acceptance

This is a reproducible **procedure and evidence contract**, not an executed provider test. The implementation task makes no provider calls, provisions no provider project, deploys no service, issues no real credentials, and enables no production feature. Synthetic Room/API doubles and local HTTP/PostgreSQL checks are separate evidence layers.

## Source-only and synthetic checks

Run `node scripts/run-live-scheduling-e2e.mjs` with Node 22.23.4. It requires actual PostgreSQL 16 and 17, creates private temporary clusters and an ephemeral loopback HTTP fixture, and checks typed `live.scheduleStream`, `live.upcomingScheduledStreams`, `live.cancelScheduledStream` and `live.create` against the real router/service/restricted-role queries. Authentication is a harness-only synthetic actor context, not OAuth/session proof. Provider push is a double; P2P configuration is synthetic and no media is connected. The reduced historical schema fixture is not a full cron/health/production migration rehearsal.

`node scripts/run-live-cleanup-e2e.mjs` is the existing independent cleanup fixture. Its real local PostgreSQL plus provider-double coverage must not be called LiveKit acceptance. Ordinary unit and mounted React renderer tests likewise do not prove browser, physical device, TURN or provider behavior.

## Operator prerequisites — all pending until observed

Use a separately owner-authorized isolated environment, never the production application/provider/DB. Record the exact accepted Git tree (`git rev-parse HEAD^{tree}`), custom/signed application artifact SHA-256, API source tree, actual provider version and actual fixture PostgreSQL major. Apply the approved current private schema in that environment, including live generation/cleanup relations and scheduled-stream permissions; retain the schema/readiness gates. Use protected configuration and normal Circles authentication with synthetic consenting fixture accounts. Do not add a testing account, localhost authorization bypass, public DB policy or production auth flag.

A provider/network activation run needs an operator-owned isolated LiveKit instance/project, real configured endpoints and credentials, reachable trusted application origin, and owner-authorized relay infrastructure. Do not guess domains or keys. Keep API 3000/Metro 8081 and native identifiers unchanged; use the existing service owner. Missing configuration means **unavailable**, not acceptance. Keep one host publisher, zero viewer publishers and the four-viewer P2P limit. Google/provider sign-in and remote push are separate activation work.

## Deterministic scenario order

Start every scenario with a fresh synthetic stream and record its numeric stream/host/viewer IDs and server-returned generations. Save only redacted identities and measurements, not provider JWTs, bearer tokens, cookies, TURN credentials, DSNs or account emails. Provider identities must be exactly `circles-{host|viewer}-{streamId}-{userId}-{generation}`; room names use the admitted host generation. Never infer a cleanup target from the actor's latest generation.

1. **delayed-old-leave**: join viewer N, pause its post-commit provider removal using an isolated harness barrier, join the same viewer N+1 and observe it connected, then release removal N. Observe N absent and N+1 still connected. Record both actual identities and that cleanup used its captured target.
2. **snapshot-list-replacement**: pause between current DB authority snapshot/provider list and removal, connect the replacement generation, then release the barrier. Observe old-target removal cannot disconnect the replacement. Re-run for a different viewer joining after the snapshot; it must not be classified from an invented generation.
3. **host-generation-replacement**: explicitly reopen/rejoin a host to allocate the current generation. Observe the old generation room closed, the new room connected, and viewer recovery consulting current application authority before rejoining. Confirm exactly one host publisher and no viewer publication. A provider room-deleted event alone is not proof the whole stream ended.
4. **revoked-viewer**: revoke a synthetic viewer by the normal authorized block/removal/moderation path. Observe application denial and provider disconnection for its exact generation. Measure from authoritative revocation commit to disconnection. The evidence gate's healthy-provider target is 90 seconds; this is an acceptance budget, not a promise during provider/network outage.
5. **heartbeat-loss**: stop successful host heartbeats without calling the ordinary client end path. Observe independent application lease expiry and independent room cleanup. Measure the same healthy-provider 90-second target. Test API/DB outage separately; do not claim instantaneous provider shutdown while its control plane is unreachable.
6. **failed-delete-retry**: induce a provider-control failure after an end commit, verify the durable pending cleanup row and attempt state with bounded read-only synthetic queries, restore provider connectivity, and observe retry plus room absence. Measure recovery-to-cleanup against 3,615,000 ms (maximum one-hour backoff plus the 15-second worker interval). An outage that never recovered cannot be marked passed.
7. **udp-blocked-relay**: in an authorized local network namespace or test network, block UDP only for the consenting fixture device/path, leaving a configured TCP/TLS relay reachable. Connect actual media, inspect the selected ICE candidate pair, and record `relay` plus `tcp` or `tls`. A configuration URL or candidate string alone is not media-path evidence. Restore the firewall/network change in the scenario's `finally` cleanup.

End each stream through normal authenticated actions; confirm provider room/participant absence, pending cleanup resolution and local tracks/timers stopped. Stop only this test's services/network namespace/fixture clusters. Keep failed run evidence and actual elapsed time; do not re-label skipped or failed scenarios as observed.

## Evidence contract

Place a JSON manifest and redacted local artifacts in an owner-controlled directory. `node scripts/check-live-acceptance.mjs /absolute/path/evidence.json` performs **no network calls**. It requires all seven scenarios, exact source/build digests and matching local artifact hashes. Passing proves contract/hash consistency of operator-supplied evidence, not independent authenticity or provider execution. No valid observed-pass report is pre-generated by the repository.

Top-level fields are `version: 1`, `kind: "provider-network"`, `observed: true`, `sourceTree` (40 lowercase hex), `buildSha256` (64 lowercase hex), `fixture: {production:false, ownerAuthorized:true, syntheticAccounts:true, provider:"livekit", providerVersion:<actual>, postgresMajor:16|17}`, `artifacts: [{path:<relative local file>, sha256:<digest>}]`, and `scenarios`.

Each scenario is `{name, status:"observed-pass", startedAt:<ISO>, endedAt:<ISO>, artifacts:[<declared relative paths>], observations:{...}}`. Required observations are:

| Scenario                                     | Required observations                                                                                                                                          |
| -------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| delayed-old-leave, snapshot-list-replacement | `oldIdentity`, `replacementIdentity`, `oldRemoved:true`, `replacementStillConnected:true`, `cleanupUsedCapturedIdentity:true`                                  |
| host-generation-replacement                  | same identity pair, `oldRoomClosed:true`, `newRoomConnected:true`, `viewerRejoinedByCurrentAuthority:true`, `hostPublishers:1`, `viewerPublishers:0`           |
| revoked-viewer, heartbeat-loss               | `removedIdentity`, `applicationDenied:true`, `providerDisconnected:true`, integer `removalMs` within budget                                                    |
| failed-delete-retry                          | `failureObserved:true`, `pendingJobObserved:true`, `retryAfterRecoveryObserved:true`, `roomAbsentAfterRetry:true`, integer `recoveryToCleanupMs` within budget |
| udp-blocked-relay                            | `udpBlocked:true`, `mediaConnected:true`, `selectedCandidateType:"relay"`, `relayProtocol:"tcp"                                                                | "tls"` |

Relative artifacts may not escape the evidence directory, be symlinks, exceed 100 MiB each, or have mismatched digests. Manifest size is bounded. Do not attach real credentials or unredacted provider logs. Native observations have their separate contract in `native-e2e/live-device-evidence.md`.

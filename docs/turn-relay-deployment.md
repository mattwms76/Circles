# Deploy the Circles coturn relay

> TURN is needed only for the **P2P fallback** transport. With LiveKit configured, Live uses the SFU and LiveKit's own TURN (see [livekit-sfu-deployment.md](livekit-sfu-deployment.md)). Instead of running coturn, you can use managed Cloudflare Realtime TURN by setting `CLOUDFLARE_TURN_KEY_ID` and `CLOUDFLARE_TURN_KEY_API_TOKEN`. The API then mints short-lived credentials per join through Cloudflare's key API. Configure only one of the two providers.

This is a ready-to-render kit, not a production deployment. B08 remains owner/device-gated: no host was bought, no production relay configured, and no cross-network/native media acceptance claimed. Keep production live fail-closed until the owner completes the gates below. The API image in the root Dockerfile is **not** a TURN server; run coturn separately.

## 1. Approve a dedicated host and DNS

Rent an owner-approved Linux VM with a stable, directly assigned public IPv4 address, inbound/outbound UDP support, a public TCP listener and a bandwidth/egress allowance appropriate to video. Start with roughly 2 vCPU/2 GB RAM for a small-room pilot, then size from measured simultaneous allocations, bitrate, packet loss and egress rather than promising a viewer count. Do not use an HTTP-only platform, CDN proxy, shared app host, sandbox forwarding URL or serverless request container. Prefer a host without private-network routes or cloud workload credentials; disable cloud instance metadata where the provider permits it.

Create a dedicated DNS **A** record pointing directly to that public IPv4. Disable HTTP/CDN proxying. Do not publish AAAA: this kit's firewall and rehearsed deployment are IPv4-only, although the template also denies IPv6 private/mapped peer ranges. Dual-stack needs its own addressing, firewall, allocation and native checks. If the provider supplies only 1:1 NAT, explicitly configure coturn's `external-ip` public/private mapping and port-preserving forwarding, and rehearse it separately; the supplied template assumes the IP is assigned to the host. [1]

Keep the API and PostgreSQL elsewhere. Public peers must not be able to access services on the relay host: the template also denies its own public address as a peer. Add other local/public management addresses to the deny list if the host has any.

## 2. Review ports and firewall before starting

Review `operations/relay/firewall.nft` with console access and a second SSH session open. Replace `__ADMIN_IPV4__`, validate with `sudo nft --check --file firewall.nft`, then integrate the dedicated table with the host's existing nftables configuration. Never flush an existing firewall or mix independent UFW/nftables managers blindly. Make the table persistent using the distribution's nftables service only after testing rollback through the provider console. The file is not an unattended firewall installer.

Mirror these inbound rules in the provider security group:

- UDP and TCP 3478: TURN client transports.
- TCP 5349: certificate-verified TURN over TLS. DTLS is disabled, so do not open UDP 5349.
- UDP 49160–49259: the **same** bounded relay range as coturn's `min-port`/`max-port`.
- TCP 80: Certbot HTTP-01 issuance **and automatic renewal**. Alternatively choose a supported automated DNS-01 plugin and remove this rule.
- TCP 22: operator address only. Do not expose CLI 5766, web admin 8080, metrics, Docker daemon, PostgreSQL, or an app API from this host.

Peers use arbitrary public UDP destination ports; allow public egress and return traffic, not just egress to 3478. The supplied output guard blocks private/metadata destinations for packets originating in the UDP relay range. Coturn's permission checks are the primary peer restriction for both directions. Keep no `allowed-peer-ip` exceptions, `allow-loopback-peers`, `server-relay` or anonymous auth. The UDP peer relay is used even when a client reaches the server over TCP/TLS; `no-tcp-relay` disables RFC6062 TCP peer relays, **not** TCP client access. [1]

## 3. Render the private configuration

Install a supported, security-patched coturn package or select an approved current container image pinned by digest. The sandbox rehearsal used Ubuntu coturn 4.6.1; that is compatibility evidence, not a recommendation to ignore later security patches. Re-run the drill after changing the version.

Create the dedicated `turnserver` system account/group. Stop/disable any distribution-created coturn service before choosing the custom unit or Compose; never run both supervisors. Create `/etc/coturn` root-owned with group `turnserver` and mode 0750. Copy `operations/relay/turnserver.conf` to `/etc/coturn/turnserver.conf`, root-owned/group-readable mode 0640. Use a protected editor or secret-management renderer to replace all `__PLACEHOLDER__` tokens. Coturn **does not** substitute environment variables in this file.

Generate at least 32 random bytes for the shared secret into a private secret store/file; never place it in command-line arguments, shell history, tickets, Git or logs. The exact UTF-8 secret in `static-auth-secret` must match the API's server-only setting, without added whitespace. The realm/server name is the relay DNS name. Replace both listener/relay addresses and the own-host denied-peer address with the directly assigned public IPv4. No plaintext long-term `user=` entries are used. [1]

The 100-port range, 80 total allocation quota, 12 allocations per REST username, 2 MB/s per-session directional limit and 100 MB/s server directional capacity are **pilot guardrails**, not a capacity guarantee. Each username includes its expiry, so per-user quota is not a durable account-wide abuse limit across refreshes. The total quota/bandwidth caps and authenticated app authorization still matter. Monitor rejected allocations/egress and enforce provider spend alerts. Retain the API's four-viewer P2P limit.

## 4. Obtain and renew trusted TLS

Install Certbot according to the host OS. Verify the A record resolves publicly and TCP 80 reaches the host. For standalone HTTP-01, with nothing else listening on TCP 80, run:

```sh
sudo certbot certonly --standalone --cert-name YOUR_RELAY_DNS_NAME -d YOUR_RELAY_DNS_NAME
```

Use an owner-approved contact address when prompted. Do not put a self-signed certificate on the public relay. Certbot needs inbound TCP 80 for each renewal as well as issuance. [2]

Render `__TURN_DNS_NAME__` in `operations/relay/deploy-certificate.sh`; install it root-owned mode 0700 as `/etc/letsencrypt/renewal-hooks/deploy/50-circles-relay`. It copies the certificate/key into group-readable `/etc/coturn/tls`, preserving private-key restrictions on the original Certbot tree. Initialize those copies before the first service start:

```sh
sudo install -d -o root -g turnserver -m 0750 /etc/coturn/tls
sudo install -o root -g turnserver -m 0640 /etc/letsencrypt/live/YOUR_RELAY_DNS_NAME/fullchain.pem /etc/coturn/tls/fullchain.pem
sudo install -o root -g turnserver -m 0640 /etc/letsencrypt/live/YOUR_RELAY_DNS_NAME/privkey.pem /etc/coturn/tls/privkey.pem
```

Verify the chosen service account can read the staged certificate/key but unrelated users cannot. Keep the certificate directory mounted as a directory in Docker so atomic file replacement is visible. Confirm the Certbot renewal timer exists/enabled, then run `sudo certbot renew --dry-run`. Test the deploy hook separately using the already-issued production lineage; a dry run does not run deploy hooks by default. The hook restarts the selected supervisor after renewal; coturn allocations are interrupted, so announce a maintenance window and test app recovery. Observe the new certificate serial/expiry on the listener after a real renewal. [2]

## 5. Choose exactly one supervisor

**Systemd alternative:** verify the installed executable is `/usr/bin/turnserver` or adjust the unit. Copy `circles-coturn.service` to `/etc/systemd/system/`, then run `systemctl daemon-reload`, `systemctl enable --now circles-coturn`. It runs foreground as `turnserver`, needs no root network capabilities for these high ports, and writes only its runtime PID directory. Inspect `journalctl -u circles-coturn` privately for startup errors, TLS/certificate loading and allocation rejection. Do not enable verbose credential/user traffic logs for routine operations.

**Docker alternative:** place `compose.yaml` in `/opt/circles-relay`. Resolve a current approved image digest and store the non-secret image reference under the name `COTURN_IMAGE` in `/etc/coturn/image.env`. Match `user` and tmpfs UID/GID with `id turnserver`; the example IDs are not portable. Verify `turnserver` exists in the image's PATH, run `docker compose --env-file /etc/coturn/image.env -f compose.yaml config --quiet`, then `up -d`. Linux `network_mode: host` is intentional: port publishing is not a substitute, and host-network services must be constrained by the host/provider firewall. Never mount the Docker socket or the Certbot account directory in coturn. Run the container as the dedicated numeric UID/GID and keep the secret-bearing config read-only. The deployment hook uses this same path/env file.

Test owned-host reboot recovery and renewal restart recovery after authorization. Compose/systemd were supplied as alternatives; only the actual foreground local coturn executable was rehearsed in the sandbox, not either public-host supervisor.

## 6. Supply app configuration privately

Give the API operator only these **server-only setting names**, with actual values delivered out of band:

- `TURN_SERVER_URLS`
- `TURN_SHARED_SECRET`

`TURN_SERVER_URLS` contains one to four comma-separated explicit-port TURN URLs. Include UDP and TCP client access on 3478 and TLS/TCP on 5349 for the approved DNS name. No embedded credentials, spaces, path, fragment or additional query parameters. `TURN_URLS` is accepted **only by the verification script** as an operator convenience; it is not an app environment key. `TURN_CREDENTIAL_TTL_SECONDS` is currently a 600-second exported **code constant**, not a configurable environment key. The username is expiry-in-Unix-seconds followed by `:user-<positive actor id>`; the password is Base64 HMAC-SHA1 of that username with the shared secret. Never configure Expo public variables, app config or client bundles with the secret. [1]

All API instances must receive the same approved relay configuration. Shared sign-in also requires the existing shared private database, consistent app ID/session-signing key and exact callback/frontend-origin allowlists. Only setting relay configuration makes `/api/ready` report the configuration-derived relay flag; it does **not** prove network health. Preserve the core/database readiness behavior and production live-operation guards.

## 7. Verify allocation, then actual media

From a controlled checkout with Node 22 and existing dev dependencies, inject the two server-only settings through the secret manager (never inline values in the command) and run:

```sh
node scripts/verify-turn-relay.mjs
```

The verifier imports the app's actual credential minter, authenticates with a real TURN Allocate, validates the success response MESSAGE-INTEGRITY, and releases the allocation. It reports only endpoint indices, transport and value-free failure categories, exiting nonzero if **any** URL fails. It supports TURN/UDP, TURN/TCP and TURNS/TCP with normal CA and hostname verification; DTLS is intentionally unsupported. Do not disable TLS validation. Run it from each approved external network; a TURN socket or STUN Binding response is insufficient. A checkout is required because `tsx` is a dev dependency; the slim production API image does not contain this operator tool.

The repeatable sandbox drills are explicit opt-in, with inherited credentials removed:

```sh
env -i HOME="$HOME" PATH="$PATH" LANG=C.UTF-8 CIRCLES_TURN_LOCAL_REHEARSAL=1 node scripts/rehearse-turn-relay.mjs
env -i HOME="$HOME" PATH="$PATH" LANG=C.UTF-8 CIRCLES_OAUTH_LOCAL_PG17=1 node scripts/run-oauth-multi-instance-pg17.mjs
# Or use the opt-in Vitest wrapper for the OAuth drill:
env -i HOME="$HOME" PATH="$PATH" LANG=C.UTF-8 CIRCLES_OAUTH_LOCAL_PG17=1 pnpm exec vitest run tests/oauth-multi-instance-pg17.test.ts
```

Finally use approved host/viewer accounts and exact standalone iOS/Android builds on **different networks**. In a test build force `iceTransportPolicy: 'relay'`; confirm the selected candidate pair is relay and media bytes/audio/video progress, not merely that ICE candidates appear. Test all intended UDP/TCP/TLS paths, background/rejoin, Wi-Fi/cellular changes, and at least two credential refresh periods beyond ten minutes. Verify old/wrong credentials fail for fresh allocations and private-peer permissions are refused. Record redacted build/OS/network, transport, duration, certificate expiry, packet-loss/RTT and media outcomes. Remove test-only forcing afterward unless the owner explicitly selects relay-only policy. This kit does not modify that client policy or claim physical-device proof.

## 8. Operate, rotate, and rollback safely

Monitor allocation count, quota failures, egress, CPU, UDP loss, certificate lifetime and renewal/restart failures. Keep logs restricted and short-lived; usernames reveal actor IDs even though the shared secret is not printed. Keep NTP healthy on APIs and relay: credential expiry uses wall-clock seconds. Back up configuration encrypted; exclude credentials from Git.

For a single-secret rotation, schedule a live maintenance window: stop new live admission using the approved app policy, drain sessions, generate/store a new secret, update coturn and **all** API instances consistently, restart the chosen supervisor, and rerun positive/wrong/expired/TLS and media gates before reopening live. Do not assume old and new single static secrets overlap. Rollback keeps production live unavailable rather than setting anonymous credentials, raising P2P capacity or bypassing readiness. Restore the prior protected configuration/certificate only under owner approval. Authentication/feed operations must remain independent of a missing relay.

## Local evidence and remaining gates

The local rehearsal renders this exact template with a fresh random secret, localhost listeners on random high ports, a temporary SAN-matched self-signed certificate trusted only by its test child, and unchanged private-peer restrictions. It proves authenticated allocation, actual private CreatePermission denial, wrong-secret/expired rejection on UDP/TCP/TLS and clean shutdown. It does **not** prove peer media forwarding, public routing/NAT, provider firewall, public certificate issuance/renewal, supervisor reboot, real OAuth provider behavior, deployed multi-instance load balancing or native media. Those remain owner acceptance gates; B02/B08 must not be marked fully closed by this kit alone.

## References

[1]: https://github.com/coturn/coturn/blob/4.6.1/examples/etc/turnserver.conf "coturn configuration reference and REST authentication"
[2]: https://eff-certbot.readthedocs.io/en/stable/using.html "Certbot standalone validation and renewal hooks"

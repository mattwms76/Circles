# Live scaling: owner decision before large broadcasts

> **Update (December 2026):** the LiveKit SFU route recommended below is now implemented. When `LIVEKIT_URL`/`LIVEKIT_API_KEY`/`LIVEKIT_API_SECRET` are configured, the server selects the `sfu` transport, the host publishes once, and the audience cap is `LIVE_SFU_VIEWER_LIMIT` (default 200). The P2P star described here remains the fallback, capped at four viewers and requiring TURN in production. See [livekit-sfu-deployment.md](livekit-sfu-deployment.md). The rest of this document is the original decision record.

**Recommendation:** keep the existing small-room P2P implementation and deploy the separately approved coturn kit for connectivity. Do not raise the four-viewer admission limit to advertise large broadcasts. For a large-public-launch track, select LiveKit Cloud unless data residency/control or a capable operations team requires self-hosted LiveKit. Treat mediasoup as a deliberate custom-media engineering project, not a drop-in relay change. No SFU is implemented or purchased by this work.

## What Circles supports now

`server/live-router.ts` sets `P2P_VIEWER_LIMIT = 4` and enforces authenticated/authorized joins, bounded database-backed signaling and host/viewer lifecycle. The host fans out a separate WebRTC peer connection/media copy per viewer; this is a one-host P2P star, not a fully interconnected multi-publisher mesh. A future multi-party mesh has the same small-room motivation but is not the current product. Browser/native clients consume short-lived coturn credentials and refresh using `lib/live-ice.ts` and the live hooks. Production live fails closed when relay configuration is absent. Readiness reflects configuration validity, not a live packet probe.

TURN relays packets through restrictive networks; it does not remove the publisher's per-viewer bandwidth/encoding work. At one encoded stream bitrate B and N viewers, approximate host upload is N × B before protocol overhead. More coturn capacity cannot turn this into scalable broadcasting. Keep the present limit until the architecture and native network evidence change.

OAuth pending web/native state already lives in `circles_auth.oauth_pending_states`, with fingerprinted bindings and single-use `DELETE ... RETURNING`; application sessions are also durable. The new opt-in PG17 drill uses separate API child processes, starts on A, stops A, finishes on B, and validates B's session on a newly started A. It also covers web cookies, replay, expiry, concurrent consumption and cross-process revocation. A real restricted-role drill exposed an OAuth cleanup `FOR UPDATE` permission mismatch; removing the candidate row lock fixes it without adding grants. Cleanup still caps candidate deletion at 32; concurrent cleaners may wait/recheck the same candidates, rather than skip them. This is not a production load-balancer or real-provider proof.

## Small rooms: P2P plus TURN

This preserves the current implementation and avoids a new media service, room-token issuer and native SDK integration. Coturn requires public UDP/TCP addressing, TLS/renewal, quotas, egress monitoring and forced-relay device acceptance. The four-viewer cap remains appropriate as an explicit product boundary, not a tested bandwidth guarantee. The host device remains the scaling bottleneck. This is the lowest-change pilot path, not the large-broadcast solution.

## Larger rooms: LiveKit self-hosted

An SFU receives a publisher stream and selectively forwards it to subscribers, moving fan-out to server infrastructure. LiveKit supplies room/client SDK abstractions; self-hosting gives the owner control over deployment and residency but requires media networking/TURN, TLS, capacity tests, observability, on-call ownership and upgrades. Distributed deployment still has room-placement constraints; do not infer an unlimited single room from horizontal API scaling. Recording/egress is a separately deployed service in the self-hosted architecture. [1]

Circles would need a reviewed SFU room/access-token adapter authorized by the existing actor/Circle/live membership rules, server-side host/publish grants and viewer subscribe-only grants, lifecycle/webhook reconciliation, revocation semantics and native/browser UI transport changes. Preserve moderation, privacy, live counts and reconnect semantics rather than replacing them with an unauthenticated room name. Existing database signaling does not automatically become LiveKit signaling. None of these changes are included now.

## Larger rooms: LiveKit Cloud

Cloud removes much of the relay/SFU fleet operation and provides a managed distribution/observability path. The owner must accept provider terms, residency, metered media transfer costs and external service dependency. It still requires the same Circles authorization, server-minted scoped tokens, webhook handling and native SDK integration; it is not activated by putting a provider API key in `TURN_SHARED_SECRET`. Obtain a capacity/cost estimate for the selected audience, video layers and regions; do not use marketing room limits as a Circles performance claim. [1]

This is the recommended initial SFU route if the owner values lower media-operations burden and has no conflicting residency requirement. Existing coturn can remain useful during the P2P transition; decide separately whether the selected LiveKit deployment uses its own managed/integrated TURN.

## Larger rooms: mediasoup

mediasoup is a low-level Node.js API with C/C++ media workers, not a turnkey room server. It provides transport, simulcast/SVC and congestion-control primitives but leaves application signaling, transport negotiation, room management, authorization, distribution and much of operations to Circles. [2] This offers control and application-specific optimizations at the highest engineering/test burden of these options. Choose it only for requirements that justify owning a custom media control plane and Expo/native integration.

## Decisions the owner must supply

Choose the pilot maximum host/viewer count, expected simultaneous broadcasts, target regions, upstream/downstream bitrate and latency target; distinguish interactive rooms from passive broadcast. Choose whether to keep a four-viewer pilot while building SFU support, then approve Cloud versus self-hosting, budget/egress ceiling, data residency, recording/retention policy, media operations owner and provider account/host. Approve the scoped implementation and device acceptance plan before any SDK/provider/SQL activation.

For truly large passive audiences, evaluate an SFU ingest/egress path to a CDN/HLS distribution layer if additional latency is acceptable; do not promise that an SFU alone meets an unspecified broadcast scale. Test one room and many concurrent rooms with the chosen media layers. Large launch remains blocked until architecture, real media capacity, forced-relay and native/device gates have evidence. See `docs/turn-relay-deployment.md` for the deployable pilot kit and explicit unproven gates.

## References

[1]: https://docs.livekit.io/transport/self-hosting/ "LiveKit self-hosting and Cloud comparison"
[2]: https://mediasoup.org/documentation/v3/mediasoup/design/ "mediasoup design and low-level API"

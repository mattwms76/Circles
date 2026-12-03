# Push installation ownership rollout

Source prepared only. Migration `0051_circles_push_installation_ownership.sql`
must receive separate owner approval and be applied before deploying this server.
No production SQL was applied as part of this fix. Do not roll back to an older
server that ignores ownership or the disabled flag while notifications are enabled.

Native apps persist a random 256-bit installation bearer credential in Expo
SecureStore with device-only keychain accessibility, before registering. The
server stores only a domain-separated SHA-256 hash. This credential and the last
confirmed bound account survive logout. They are not account/session credentials.
Registration and unregister operations are serialized on the installation.

A handover requires the secret and an atomic comparison against the previously
bound account. A stale request expecting account A cannot move a token back after
B has bound it. The actual installation may intentionally switch back using B as
its expected previous owner. Unregister additionally checks the authenticated
account, so stale A cleanup cannot disable B. Logout disables rather than deletes
the binding, retaining proof. Account deletion can delete its own binding under
the account's existing deletion rules.

Legacy rows have no ownership proof and default disabled. Only their currently
bound authenticated account may bootstrap proof. A different account cannot claim
them with a new secret; the device must sign in to the original account to upgrade.
Lost secure storage similarly fails closed for an established binding. Old clients,
including the deprecated `social.registerPushToken` alias, receive an explicit
update-required failure and cannot re-enable notifications. Ownership mismatches
return `CONFLICT`, not success. The app keeps working with push unavailable.

All account notifications intentionally deliver only a generic Circles wakeup:
no private message text, sender, moderation outcome, resource IDs, or event kinds.
The app must obtain actual content through authenticated APIs. This closes the
private-preview leak even when a push selected before handover is sent afterward.
Successful handover stops subsequent selection for the old account, but offline
logout cannot guarantee immediate backend detachment. Notifications already
accepted or queued by Expo cannot be recalled; historical previews queued by old
server versions remain outside this change's control. Generic alert timing itself
can still reveal that some activity occurred.

A new, never-bound Expo token is enrolled under the authenticated caller with
its generated credential. This is trust-on-first-registration, not Expo hardware
attestation. Legacy bootstrap also trusts the currently bound account session.
The credential proves continuity of that installation binding, not hardware
identity. Compromise of both the credential and current binding defeats handover
protection. Delayed lost registration acknowledgements or secure owner-receipt
write failures can leave push unavailable until the binding is recovered; they
do not silently authorize takeover.

Migration is additive/idempotent, preserving existing enabled proofs on rerun.
Existing table-level runtime grants cover the new columns. Runtime delivery
requires both `pushEnabled` and a non-null proof hash. Recovery inventory requires
the new columns, so a missing migration is not treated as ready. Catalog readiness
compares column sets, not ordinal positions; source fields nevertheless match the
ALTER TABLE append order. The bundled recovery skill inventory is updated too.

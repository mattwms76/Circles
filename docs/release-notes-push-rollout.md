# Release notes: push privacy fix

## What changed for users

- Push notifications no longer show private message previews on the lock screen. They show a
  generic "new activity" alert and open the app to the right place.

## What changed for operators

- Push tokens are bound to an installation. A device that signs out or switches accounts no longer
  receives pushes for the previous account.
- Migration `0051_circles_push_installation_ownership.sql` adds two columns. It refuses to run
  without the owner approval setting. Apply it before deploying the server.

## Required order

Follow `docs/push-rollout-runbook.md`. In short: apply the migration, deploy the server, then ship
the app build that persists the installation credential. Old app builds keep working but cannot
enable push until they update.

## Known limits

- Notifications already accepted by Expo cannot be recalled.
- Installation proof is trust-on-first-registration, not hardware attestation.

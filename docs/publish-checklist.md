# Publish checklist

Everything that must be true before Circles goes to the stores. Items marked **Owner** need the
account holder; the rest are done or tracked in a PR.

## Credentials and security

| Item | Who | State |
|---|---|---|
| Rotate the Supabase `sbp_` access token (it was pasted in a chat on 1 Dec 2026) | Owner | Open |
| Change the personal account password that was pasted in the same chat | Owner | Open |
| Enable GitHub code scanning (paid Advanced Security on a private repo) | Owner | Open |
| Set `CIRCLES_MEDIA_ENCRYPTION_KEY` on Render before the security-audit change ships | Done 2 Dec 2026 | Done |
| Resend key rotated to a sending-only key | Done 1 Dec 2026 | Done |
| Owner database password rotated | Done 1 Dec 2026 | Done |

## Database (live Supabase project)

| Item | State |
|---|---|
| 0028 to 0031, 0033 to 0059 (0052 is `live_mutes_and_schedules`) | Applied. 0043, 0044, 0056 and 0057 were applied on 3 Dec 2026, after a read-only catalog check found them missing while code depending on them was already on main. 0047 to 0050 were confirmed present in the live catalog the same day. |
| 0060 removed-content 90-day hold (`purgeAfter`/`purgedAt`, story purge keeps held stories) | Applied 7 Dec 2026 with owner approval (version 20261207185836). Do not run it again. |
| 0032 app login hardening | In effect: login on, no superuser or RLS bypass, runtime membership set-only, connection limit 20. The file itself cannot re-run because it checks the original password. |
| `drizzle/0005_content_space.sql` (security-audit change, #51) | Applied 2 Dec 2026 |
| 0064 circle category list | Applied 3 Dec 2026 with owner approval (version 20261203133444). Do not run it again. |
| 0065 membership request activity | Applied 7 Dec 2026 with owner approval (version 20261207185842). Do not run it again. New private-circle join requests now notify owners and moderators. |
| 0066 per-person circle chat mute | Applied 7 Dec 2026 with owner approval (version 20261207185843), plus `0067` (deny policy for anon/authenticated, version in the Supabase migration list). Do not run either again. |
| `circles_admin` schema for the admin panel | Needs the owner's TOTP enrolment and approved SQL bytes |

## Age policy

- Self-declared ages open Teen and Adult Space by default.
- Set `CIRCLES_REQUIRE_VERIFIED_AGE=true` only once a real verification provider is installed with
  `setAgeVerifier`; until then it would keep every new account out.

## Live

- Run `docs/device-test-plan.md` on an iPhone and an Android phone.
- Choose the transport (`sfu` or `p2p`) and configure its provider (LiveKit, or TURN).
- Only then set `CIRCLES_LIVE_RELEASE_ACCEPTED=true` and enable the admin Live flag.

## Store builds

Follow `docs/release-readiness.md`: signed native builds for each platform, artifact digests, and
`pnpm check:release` passing against the filled-in `deployment/release-readiness.json`.

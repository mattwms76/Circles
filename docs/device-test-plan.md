# Live video device test plan

Live video has only been tested as code. Nothing in CI can open a camera, cross a carrier
network or reconnect after a phone sleeps, so these checks need real phones. Record results
in `deployment/release-readiness.json` as the release-readiness doc describes; production Live
stays off until `CIRCLES_LIVE_RELEASE_ACCEPTED=true`.

## What you need

- One iPhone and one Android phone, both on signed native builds (not Expo Go).
- A third device or a browser for a second viewer.
- One phone able to switch between Wi-Fi and mobile data.
- Two test accounts in the same age space, both members of one private circle.

## Which path you are testing

Circles has two live transports. Check which one production uses before testing:

| Transport | When | Quality control |
|---|---|---|
| `sfu` (LiveKit) | `live.transport: "sfu"` | LiveKit simulcast, adaptive stream and dynacast. |
| `p2p` (TURN fallback) | default | Circles' own adaptive quality (`components/live-quality-policy.ts`). |

Adaptive quality in `live-quality-policy.ts` only runs on the `p2p` path. On `sfu`, LiveKit
does the equivalent work, so the bad-network checks below test LiveKit's behaviour instead.

## 1. Basic broadcast (both transports)

| # | Check | Pass when |
|---|---|---|
| 1.1 | iPhone hosts, Android watches | Video and audio arrive within 5 seconds |
| 1.2 | Android hosts, iPhone watches | Same |
| 1.3 | Host in a private circle, non-member tries the link | Told the room is not found |
| 1.4 | Viewer count on the lobby card | Matches the number of people watching |
| 1.5 | Host ends the stream | Viewers see it end within 10 seconds |

## 2. Chat moderation

| # | Check | Pass when |
|---|---|---|
| 2.1 | Host taps Remove on a viewer's message | Line disappears for everyone |
| 2.2 | Host taps Mute | That viewer's next message is refused; others can still chat |
| 2.3 | Host taps Unmute | The viewer can chat again |
| 2.4 | A viewer looks at the chat | Sees no Remove or Mute controls and no muted labels |

## 3. Weak networks

Use the phone's developer settings (Android: Network throttling; iPhone: Settings > Developer >
Network Link Conditioner) on the host.

| # | Profile | Pass when |
|---|---|---|
| 3.1 | 3G | Video gets softer but keeps moving; no freeze longer than 3 seconds |
| 3.2 | Very bad network (high loss) | Drops to low quality within about 6 seconds; audio continues |
| 3.3 | Back to Wi-Fi | Quality climbs back within about 15 seconds |
| 3.4 | Switch Wi-Fi to mobile data mid-stream | Stream recovers without the host restarting |
| 3.5 | Lock the host phone for 30 seconds | Viewers see a pause, then recovery or a clean end |

For the `p2p` path, these timings come from the policy: two bad samples (about 6 seconds)
step down one tier, a severe sample drops straight to the lowest, and three good samples
(about 9 seconds) step back up one tier.

## 4. Scheduling and reminders

| # | Check | Pass when |
|---|---|---|
| 4.1 | Schedule a stream "In 30 minutes" | Shows under Coming up with the right time |
| 4.2 | Wait 15 minutes | The host gets one push reminder |
| 4.3 | Cancel another schedule | It disappears and never sends a reminder |

## 5. Decisions after testing

- **Transport.** If `sfu` passes section 3 and `p2p` does not, keep production on `sfu`.
- **Native module versions.** The earlier hold-back on Expo and `react-native-webrtc` no longer
  applies as written: `main` is already on Expo 58.1 and uses `@livekit/react-native-webrtc`.
  Re-check any new Expo or LiveKit bump against sections 1 and 3 before merging it.
- **Release gate.** Only after sections 1 to 3 pass on both phones should the release owner set
  `CIRCLES_LIVE_RELEASE_ACCEPTED=true`.

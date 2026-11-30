# Live video device test plan

Live video is peer-to-peer WebRTC, so the automated suites (`pnpm test:live`, 64 tests) cover the
signaling and lease rules but not real cameras, networks, or backgrounding. This plan covers what
only a device can prove. Run it on a development build (EAS Build), not Expo Go.

## Devices and network

- One iOS and one Android device, each on a different network (home Wi-Fi and mobile data).
- One pair on the same Wi-Fi.
- A NAT that blocks direct connectivity, to confirm the production TURN relay is needed and works.
  TURN is still a launch requirement and is not provisioned here.

## Scenarios

| # | Scenario | Pass condition |
|---|----------|----------------|
| 1 | Host starts broadcast | Stream becomes discoverable only after camera is ready |
| 2 | Viewer joins | Video and audio play within 5 seconds on Wi-Fi |
| 3 | Two viewers join, one leaves | Remaining viewer keeps playing; leaver's lease ends |
| 4 | Viewer joins twice rapidly | Exactly one active viewer session |
| 5 | Host backgrounds the app for 30 seconds | Stream recovers or ends cleanly; no permanent live listing |
| 6 | Host force-quits | Lease expires; stream stops appearing as live after the lease window |
| 7 | Viewer switches account mid-stream | Old account's session ends; new account sees correct state |
| 8 | Network drop and return | Reconnects or shows an honest ended state |
| 9 | Audience chat during stream | Messages deliver; rate limit enforced |
| 10 | Permission denied for camera | Clear message; no broadcast created |

## Recording

Capture screen recordings of scenarios 1, 2, 5, and 6 for the release record. Note the device model,
OS version, and network for each run.

## Exit criteria

All ten scenarios pass on both platforms, or each failure has a filed issue with the device and
steps to reproduce. Live video stays off for general release until this plan passes.

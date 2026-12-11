# Circles — Active Launch Checklist

Historical phase delivery logs (October–December 2026) have been archived to [`docs/archive/TODO-history-2026.md`](docs/archive/TODO-history-2026.md) to keep the active checklist focused on open launch and operator gates.

## Delivered Core & Audit Baseline (Verified in Source & Automated Gates)

- [x] Cross-platform Expo / React Native app (iOS, Android, responsive Web) with Teen (16–17) and Adult (18+) age-space isolation, circle governance, multi-photo/video posts, 24-hour Stories, DMs, group chat, SSE realtime notifications, moderation/appeals, and GDPR export/deletion.
- [x] Private Supabase PostgreSQL (`circles_app`, `circles_auth`, `circles_media`, `circles_publish`, `circles_stories`, `circles_identity`, `circles_ops`) with restricted `circles_app_runtime` role, forced RLS, durable sessions, and AES-256-GCM encrypted media storage.
- [x] Dual live-video transport: LiveKit SFU (preferred for production rooms) and authenticated WebRTC P2P fallback with Cloudflare Realtime TURN or hardened self-hosted coturn (`operations/relay/` and `operations/coturn/`).
- [x] 11 December 2026 codebase audit cleanup: pruned unused NativeWind/Tailwind/`@expo/ngrok` (`-242` packages), resolved `css-what` advisories (`0` `pnpm audit` vulnerabilities), gated incomplete Member TOTP behind `CIRCLES_MEMBER_TOTP_ENABLED`, closed circle-cover IDOR and `postExtraMedia` lifecycle gaps, synced all `circles_app` Drizzle & GDPR export schemas, and hardened SSE/stream teardown.

## Open Operator, Device & Release Gates

- [ ] **Physical iOS and Android device verification:** Exercise SecureStore sessions, deep links (`/invite/`, `/account/`), camera/microphone permissions, video re-encoding, and two-party LiveKit SFU / TURN live broadcasting across separate networks (`pnpm verify:native` with real device evidence).
- [ ] **Real email & digest provider delivery:** Confirm production Supabase Auth custom SMTP + redirect allowlists for sign-up/password-reset journeys, and configure `RESEND_API_KEY` / `CIRCLES_DIGEST_FROM` when enabling weekly circle digests.
- [ ] **Prepared additive database migrations:** Apply owner-approved prepared migrations (`0066`–`0077`) in order after matching `Circles-backups` catalog coverage and read-only preflight checks.
- [ ] **Member TOTP sign-in enforcement (before enabling `CIRCLES_MEMBER_TOTP_ENABLED=true`):** Add a second-factor TOTP challenge step to `/api/auth/email/sign-in` and OAuth login completion, plus recovery codes, before exposing authenticator enrollment in production.
- [ ] **ESLint 10 upgrade gate (`B14` / `B25`):** Keep `eslint@9.39.5` pinned until `eslint-config-expo` and its React/import plugins ship verified ESLint 10 compatibility (see [`docs/dependency-security.md`](docs/dependency-security.md)).
- [ ] **Signed store release:** Replace placeholder `com.circlesapp.circles` bundle/package identifiers if needed, run signed EAS `store` builds, and complete App Store / Play Store review (`node scripts/check-release-readiness.mjs`).

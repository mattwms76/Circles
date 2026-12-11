# Circles — Architecture & Operational Plan

Historical migration and rollout narratives (October–November 2026) are archived in [`docs/archive/plan-history-2026.md`](docs/archive/plan-history-2026.md).

## Current Architecture Summary

- **Client (`app/`, `components/`, `hooks/`, `lib/`):** Expo SDK 58 / React Native 0.88 / Expo Router 58 light-mode editorial UI (`lib/circles-theme.ts`, `lib/ui-scales.ts`). Styling uses React Native `StyleSheet` tokens plus minimal web scrollbar CSS (`global.css`).
- **API (`server/`, `shared/`):** Express + tRPC on port `3000` (Metro on `8081`), bounded per-route transport admission, durable 12-hour sessions, Teen/Adult age-space enforcement (`server/age-space.ts`), SSE routing notifications (`/api/realtime/events`) over PostgreSQL `LISTEN/NOTIFY`, and `/api/media/` AES-256-GCM authorized media proxy.
- **Database (`drizzle/`, `operations/migrations/`):** Supabase PostgreSQL accessed exclusively via `SUPABASE_DATABASE_URL` and the `circles_app_runtime` role under forced RLS. `drizzle.config.ts` tracks all 15 `circles_app` schema modules; optional post-baseline schemas (`circles_stories`, `circles_publish`, `circles_media`) probe cleanly before querying.
- **Live Video (`server/live-router.ts`, `server/livekit-*.ts`, `operations/relay/`, `operations/coturn/`):** LiveKit SFU primary transport with authenticated webhook reconciliation, plus P2P WebRTC fallback using short-lived TURN REST or Cloudflare Realtime TURN credentials.

## Active Engineering Rules

1. **Database changes:** Never run `drizzle-kit push` against shared or production databases. Write reviewed additive SQL migrations under `operations/migrations/`, rehearse against disposable PostgreSQL 17 fixtures, and coordinate backup catalog updates before live application.
2. **Data export & erasure parity:** Every new user-linked Drizzle table must be registered in [`server/account-data-registry.ts`](server/account-data-registry.ts) (either exported or documented in `EXCLUDED_TABLES`); `tests/account-export-coverage.test.ts` scans `drizzle/*schema.ts` automatically.
3. **Merge gate:** Run `pnpm verify` (formatting, env template, TypeScript, zero-warning ESLint, full Vitest suite, database remediation checks, API bundle build) and `pnpm audit` before merging to `main`.

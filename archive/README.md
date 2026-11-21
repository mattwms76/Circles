# archive/

Retired files are **moved here with `git mv`, never deleted**, so their history stays intact and
anything can be restored with a single `git mv` back. Nothing in `archive/` is part of the
app: it is excluded from TypeScript (`tsconfig.json`), ESLint (`eslint.config.mjs`), Prettier
(`.prettierignore`), Vitest (`vitest.config.ts`), Metro (`metro.config.js`), the Docker build
context (`.dockerignore`) and therefore from CI and the production bundle.

Each section says what was moved, why, and where it came from.

## server/ — superseded push stack
- `server/device-push.ts` — the older of two parallel push-token services (table
  `circles_publish."devicePushTokens"`). Replaced by `server/push-notifications.ts` (table
  `circles_app."devicePushTokens"`), which is now the only push stack. Moved by the
  code-smell audit remediation (Phase 1, finding 1). Its `notifyConversationParticipants`
  helper had no callers.

## components/ — superseded push registration
- `components/push-registration.tsx` — registered the phone through `social.registerPushToken` (the
  old stack). Registration now happens once, in `hooks/circles-context.tsx`, through
  `push.register`; sign-out calls `push.unregister` first. Moved with the push unification.

## server/email-auth-unused-providerClientErrorCode.ts.txt

The function `providerClientErrorCode` was removed from `server/_core/email-auth.ts` because nothing called it (it caused a lint warning). Kept here as text in case the auth provider's error codes are wanted later.

## server/ — starter-template leftovers (moved with `git mv`, nothing imported them)

- `server/llm.ts` (was `server/_core/llm.ts`), `server/imageGeneration.ts`, `server/dataApi.ts`,
  `server/heartbeat.ts`: from the original app template. Searching the whole repo found no import
  from running code.
- `server/voiceTranscription.ts`: imported only by its own tests, which are archived with it in
  `archive/tests/` (`voice-transcription-ssrf.test.ts`, `transcription-pinned-family.test.ts`, and the
  `canonicalManagedStorageKey` test moved out of `tests/runtime-security.test.ts`).
Archived code is excluded from tsconfig, eslint, prettier, metro, Docker, vitest and CI. To bring a
file back: `git mv archive/server/<file> server/_core/<file>`.

## Dependencies removed from package.json (verified no import, config-plugin or script use)

`@react-native-async-storage/async-storage`, `expo-haptics`, `expo-web-browser`, `expo-symbols`,
`expo-keep-awake` (still installed by `expo` itself), `concurrently`, `@types/cookie`. The lockfile was
regenerated with `pnpm install --lockfile-only`.

## docs/, outputs/, TODO — finished or dated material (moved with `git mv`, history intact)

- `archive/outputs/` — 8.9 MB of design-audit and preview screenshots/HTML (was `outputs/`). Only
  `plan.md` mentioned them, as evidence.
- `archive/docs/TODO-full-20261119.md` — the complete 727-line TODO (approved outcomes, delivery
  evidence, every batch). `TODO.md` now lists only the unchecked items plus the owner actions from
  the 19 November code-smell fixes.
- `archive/docs/*` — dated, finished reports and registers (design-fix rollouts, D28 repairs,
  post-push recovery, security remediation register, shared parity, sprint roadmap, backlog
  workstreams, design audits ...). Nothing in code or tests read them. Links inside older docs that
  point at these files now need the `archive/docs/` prefix.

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

# Email/password authentication v1

Approved 11 November 2026: Supabase email/password is the primary Circles sign-in.
the previous platform OAuth remains only as the existing-account proof on `/account/email` for linking a legacy Circles account to email sign-in. Existing numeric user IDs, memberships and content are unchanged.

In scope: verified sign-up and sign-in, confirmation resend, forgot/reset password, signed-in password change, sign out of all devices, and an account security screen. Out of scope for v1: MFA, passkeys, social providers, account deletion, device/session inventory and rolling sessions. Application sessions keep the fixed 12-hour lifetime.

The shared contract is [`shared/email-auth-contract.ts`](../shared/email-auth-contract.ts). Server and client import it; neither side redefines paths, limits, error codes or DTOs.

## Flows

**Sign-up.** `POST /api/auth/email/sign-up` keeps its existing response (`confirmationRequired: true`, duplicate addresses indistinguishable). It now refuses before any provider call when platform registrations are closed (`REGISTRATION_CLOSED`, 403), using the same registration setting that gates first application-user allocation. The provider request carries `redirect_to=<origin>/account/confirmed`.

**Sign-in.** Unchanged, except that a provider `email_not_confirmed` response maps to `EMAIL_NOT_CONFIRMED` (403). Supabase only reports this after the password check, so it reveals nothing to someone without the password. The UI then offers to resend confirmation.

**Resend confirmation / request reset.** `POST resend-confirmation` calls provider `/auth/v1/resend` (`type: "signup"`, `redirect_to=<origin>/account/confirmed`). `POST password-reset/request` calls `/auth/v1/recover` (`redirect_to=<origin>/account/reset`). Both always return the generic `{ success: true, delivery: "requested" }`. Only provider 429 (`RATE_LIMITED`) and provider 5xx/transport/timeout (`UNAVAILABLE`) differ. Both use the existing account/network/global admission throttle.

**Reset completion.** Supabase's link verification redirects to `/account/reset#access_token=…&type=recovery`. With the default implicit flow, the session's recorded method is `otp`, the same as a magic link. The server therefore treats any valid provider access token as proof of control of the email inbox. It does not require a "recovery" claim, which this flow cannot provide. The page removes the fragment from the address bar immediately, keeps the token in memory only, and posts `{ accessToken, password, client }` to `password-reset/complete`.

The server then runs five steps in order:

1. Validate the token with provider `GET /auth/v1/user`. It must be a UUID subject with a confirmed email; failure returns `RESET_LINK_INVALID`.
2. Update the password with provider `PUT /auth/v1/user`. `weak_password` maps to `WEAK_PASSWORD`, `same_password` to `SAME_PASSWORD`, and 401/403 to `RESET_LINK_INVALID`.
3. Call provider `POST /auth/v1/logout?scope=global` as best effort.
4. If the subject is linked to a Circles user, revoke every Circles session for that account.
5. Return `PasswordUpdateResult`. It never issues a Circles session; the user signs in again with the new password.

**Password change (signed in).** `POST password/change` with `{ email, currentPassword, newPassword, client }`. The actor comes only from the durable Circles session. The server confirms the actor has a linked email identity (otherwise `EMAIL_NOT_LINKED`, 409), rejects an unchanged password (`SAME_PASSWORD`), and verifies the current password with a provider password grant. The returned provider subject must be one of the actor's linked subjects; otherwise it returns `INVALID_CREDENTIALS`. It then updates the password with that fresh provider token, logs out provider sessions, revokes every Circles session including the current one, clears accepted browser cookies, and returns `PasswordUpdateResult`. The form prefills `email` from `auth.security.accountEmail`, and the user can edit it.

**Sign out of all devices.** tRPC `auth.logoutAll` is a protected mutation that also passes the existing `authorizeLogoutRequest` origin gate. It revokes every Circles session for the actor's `openId` and app id, then clears accepted session cookies. The client then runs the existing local logout/purge transition.

**Security status.** tRPC `auth.security` is a protected query returning `AccountSecurityStatus`. `emailSignInLinked` comes from `circles_identity.provider_links`, and `accountEmail` is the actor's own `users.email`.

## Race-free revocation without new tables

The live runtime role already has full rights on `circles_app.applicationSessions`, and its row-security policy admits all runtime rows. Account-wide revocation therefore needs no DDL.

- **Watermark row.** Each account gets one deterministic, permanently revoked marker row. Its `sessionFingerprint` is the SHA-256 of `"circles.session-watermark\0" + openId + "\0" + appId`. It stores `revokedAt = createdAt = W`, and `expiresAt = W + 12h + 1h`. Writes upsert it with `GREATEST` for both timestamps. A JWT `jti` is random and server-signed, so no real session can collide with it, and as a revoked row it can never be active.
- **Revoke-all.** In one transaction, upsert the watermark with `W = now`, then set `revokedAt = W` on every unrevoked row for `(userOpenId, appId)`.
- **Admission.** `findActive` additionally requires no watermark row for the binding with `revokedAt >= session.createdAt`. This is one primary-key lookup.
- **Issuance.** Every new session row writes `createdAt` explicitly from the application clock. Email sign-in and linking pass the time captured before the provider password check, and the retained the previous platform linking callback passes the time captured before its code exchange. A sign-in whose provider check began before a reset or revoke-all is therefore rejected at admission, even if its row is inserted afterwards. A sign-in that starts after the password update fails at the provider with the old password.

The watermark expires only after every session it guards has expired.

## Link origins

The email link origin is chosen in this order:

1. The exact origin in `CIRCLES_EMAIL_REDIRECT_ORIGIN`, if set.
2. For web requests, the request's own `Origin`, which the existing checks have already matched against trusted frontend origins.
3. For native requests, the single configured non-loopback trusted web origin.
4. Otherwise, no `redirect_to`, so Supabase falls back to its Site URL.

Native email links therefore open the web pages. The native `/account/reset` route explains that the link must be opened in a browser and does not accept deep-link tokens in v1.

## Ownership

**Server.** `server/_core/email-auth.ts` (new routes and provider calls), `server/_core/application-sessions.ts` (watermark, revoke-all, explicit `createdAt`), `server/_core/sdk.ts` (`authenticatedAt` option and revoke-all for an actor), `server/_core/email-identity.ts` (read-only `findLinkedUserBySubject` / `listSubjectsForUser`), `server/routers.ts` (`auth.security`, `auth.logoutAll` bodies), `.env.example` and the environment check, and server tests.

**Client.** `lib/email-auth-client.ts`, `lib/email-auth-ui.ts`, `components/email-auth-form.tsx` (forgot-password mode, resend after sign-up and on `EMAIL_NOT_CONFIRMED`, a the previous platform "link an existing account" entry), `app/account/reset.tsx` (new), `app/account/security.tsx` (new), `app/account/confirmed.tsx` (expired/invalid link with resend), the `components/profile-screen.tsx` entry, `hooks/circles-context.tsx` (logout-all and password-change sign-out transitions), `public/app-routes.json`, and client tests.

## Provider configuration required before real users

These are Supabase dashboard settings. The app cannot verify them; the Management API token was rejected.

1. **URL Configuration.** Set the Site URL to the production web origin. Add `<origin>/account/confirmed` and `<origin>/account/reset` to Redirect URLs for every web origin in use, including Preview.
2. **Custom SMTP.** The built-in sender only delivers to project team members and is limited to 2 messages per hour ([Supabase SMTP guide](https://supabase.com/docs/guides/auth/auth-smtp)).
3. **Server environment.** Set `CIRCLES_EMAIL_AUTH_ENABLED=true`, `SUPABASE_AUTH_URL=https://vvclcsqletcxzoaayqzq.supabase.co` and `SUPABASE_AUTH_PUBLISHABLE_KEY=<sb_publishable_…>`, plus optionally `CIRCLES_EMAIL_REDIRECT_ORIGIN`.

4. **Two settings that fail silently if left blank.** Both were missing in practice and each made sign-in return `503 UNAVAILABLE` with no logged cause:
   - **The session signing key.** `CIRCLES_SESSION_SECRET` must be a stable, random value. Empty means the token cannot be signed, so every sign-in fails after the password is correctly verified.
   - **The application id.** `CIRCLES_APP_ID` must be a non-empty, stable identifier; sessions are bound to it and verification rejects an empty claim. Changing it signs everyone out.

   `GET /api/auth/email/status` reporting `enabled: true, ready: true` does **not** prove sign-in works: it only describes configuration and storage readiness. The only real check is a completed sign-up, confirmation, and sign-in.

## Verification status — 11 November 2026

All declared gates passed on the exact merged source with credentials cleared: TypeScript, zero-warning ESLint, the declared formatter check, the API build, and the full Vitest suite (1,678 tests: 1,667 passed, 0 failed, 11 opt-in skips). The opt-in disposable PostgreSQL 17 test (`CIRCLES_EMAIL_AUTH_LOCAL_PG17=1`) passed 4 of 4 against the restricted runtime role, covering the watermark upsert, revoke-all and admission SQL.

Every hosted-CI drill command (steps 14–24) was also run locally against disposable PostgreSQL 17 with the CI package layout. Hosted CI had stopped at the first failing drill, so the later drills had never run on the audit-fix or email-auth source. Four real defects were found and fixed; none affected production data or the live database:

| Drill                                                    | Defect                                                                                                                                                                                           | Fix                                                                                                                                                                     |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| DB-14 critical contracts                                 | The fixture stopped at migration 0015, but the runtime readiness contract has required the 0026 inbox fields since the audit fixes, so readiness could never pass.                               | The drill applies the 0026/0027 pair after its shared baseline. The shared `MIGRATIONS` list stays 0000–0015 because three other drills compare golden pre-0027 health. |
| Circle Home, Activity, Moderation and 4 more HTTP suites | The runner applied 0026/0027 before the deferred 0012/0013 moderation pair. 0013 replaces the daily-health function wholesale, discarding 0027's extension, so health reported `drift_detected`. | `scripts/run-circle-home-e2e.py` applies the inbox pair after moderation and before the health check, matching the production rollout order.                            |
| Email-auth HTTP                                          | The new sign-up registration gate read the global database, which the isolated drill never configures, so sign-up failed closed with 503.                                                        | `createEmailRegistrationGate(getDatabase)` is exported; production uses it with `getDb`, and the drill runs the same gate against its fixture database.                 |
| Email-auth PostgreSQL 17 test                            | The fixture used a sandbox-only binary path, and its shutdown ownership check compared an unresolved path.                                                                                       | Standard CI path with an explicit override; the check compares resolved executables.                                                                                    |

Hosted CI then passed on the exact branch source (GitHub Actions run 43074268465 on `d681837`): all 31 steps of the main job succeeded with none skipped, including every PostgreSQL 17 rehearsal and E2E drill, and the iOS, Android and web bundle jobs passed.

An independent read-only review found two defects. Both are fixed and covered by regression tests:

| Defect                                                                                                                                                                                             | Fix                                                                                                                                                                                                           | Regression                                             |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| The retained the previous platform linking callback issued sessions without a pre-provider `authenticatedAt`, so a link whose provider check began before revoke-all could produce an admitted session afterwards. | `completeOAuthLogin` captures the time before the code exchange, and `issueOAuthSessionForActor` requires and forwards it (`server/_core/oauth.ts`). Every session issuer now supplies a pre-check timestamp. | `tests/email-auth-v1-server-sessions.test.ts`          |
| If `auth.me` polling showed the revoked session as signed out before the logout-all acknowledgement arrived, the client skipped its durable local sign-out.                                        | The continuation belongs to the initiating account and credential generation. It skips only when another generation or a different account has taken over (`hooks/circles-context.tsx`).                      | `tests/email-auth-v1-client-context.test.ts` (3 cases) |

Preview runs this source with `CIRCLES_EMAIL_AUTH_ENABLED`, `SUPABASE_AUTH_URL` and `SUPABASE_AUTH_PUBLISHABLE_KEY` configured. Read-only checks returned: email status enabled and ready; provider email sign-up enabled with confirmation required; database readiness ok; and `/account/reset` and `/account/security` served and bundled.

**Still unproven:** real confirmation and reset email delivery (this requires the dashboard redirect URLs and custom SMTP above), a full real-account sign-up and reset journey, and physical iOS/Android journeys.

**Operating assumptions:** session and watermark timestamps use the application clock, so multi-instance deployments need synchronized clocks. Sign-in, sign-up and reset throttles use the shared PostgreSQL rate-limit table in production and fail closed until it is installed; the temporary in-memory fallback is development-only. Provider-wide logout is best effort, and `sessionsRevoked` describes Circles sessions only.

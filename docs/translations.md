# Translations

Circles reads every member-visible string in `app/`, `components/` and the
client-side `hooks/` and `lib/` from a typed English catalog. English is the
source and fallback language. English and directly translated Spanish ship in
the registry. No external translation service or bulk LLM script is used.

## How it works

- `lib/i18n/catalog/en/<namespace>.ts` holds the English copy, one file per
  feature area (`auth`, `chat`, `circle`, `create`, `feed`, `live`,
  `moderation`, `onboarding`, `profile`, `stories`, …). `lib/i18n/catalog/en/index.ts`
  lists the namespaces.
- Code calls `t("namespace.key")` from `lib/i18n`. Keys and interpolation
  variables are type-checked against the English catalog:
  `t("feed.photoSharedBy", { name })` fails to compile if `{name}` is missing or
  misspelt.
- Variables are written `{name}` in a message. A plural message is an object of
  CLDR plural forms (`zero`, `one`, `two`, `few`, `many`, `other`; `other` is
  required) and is called with a numeric `count`:
  `t("counts.member", { count })` → `1 member` / `3 members`. The form is chosen
  with `Intl.PluralRules` for the active locale; an explicit `zero` form, if
  given, is used for 0.
- The active locale is the member's saved choice, else the best match for the
  device's preferred languages (`expo-localization`): an exact tag match first,
  then the bare language, then English. Only structurally complete, semantically
  reviewed locales may be matched automatically; beta locales require manual
  opt-in. A key missing from a translation falls
  back to English. `useLocale()` (`lib/i18n/use-locale.ts`) returns the active
  locale and re-renders when it changes.
- The choice (registry-driven profile picker, `setLocale` / `saveLocaleChoice`) is saved under
  `circles.preferred-locale.v1` (`lib/i18n/locale-storage*.ts`): `localStorage`
  on web, read synchronously before the first render; SecureStore on iOS and
  Android, read asynchronously at startup (`localeHydration`) — the first frame
  uses the device locale and the saved one is applied as soon as it is read,
  unless the member already picked a language in this session. Only shipped
  locales are restored; the pseudo-locale is never saved. "Use device language"
  removes the saved override, recomputes complete-only device matching and
  fences late native hydration. Native writes and deletion are serialized;
  failed persistence is shown rather than reported as remembered.
- Changing the locale re-renders in place; nothing is remounted, so the
  navigation back stack and screen state survive. Every route screen in `app/`
  call `useLocale()`, `VirtualList` passes the locale to FlatList as `extraData`, and the root
  layout re-renders the shell. A new route screen must call `useLocale()` too
  (`tests/i18n-locale-rerender.render.test.tsx` checks this), and a memoised
  component or `useMemo` that calls `t()` must take the locale as an input.
- Numbers use `formatNumber()` (`Intl.NumberFormat` for the active locale);
  compact relative times (`now`, `5m`, `2h`, `3d`) come from the `time`
  namespace in `lib/relative-time.ts`.
- Values that are also stored data or state stay English internally and are
  translated only for display (`lib/i18n/labels.ts`): circle categories
  (`circleCategoryLabel`), tab identifiers (`tabLabel`), live media statuses
  (`liveStatusLabel`), and fixed client error copy thrown as `Error` messages
  (`localizeKnownMessage`, catalog namespace `safeErrors`, applied where status
  messages and publish errors are shown).

## Adding a language

1. Copy the English catalog to the new language's BCP 47 tag, for example
   `lib/i18n/catalog/fr/`. Keep the namespace files and keys; you may delete
   messages you have not translated yet (they fall back to English).
2. Translate each message. Keep every `{variable}` exactly as written; you may
   move it within the sentence. For plural messages, provide the forms the
   language needs (see the
   [CLDR plural rules](https://www.unicode.org/cldr/charts/latest/supplemental/language_plural_rules.html)),
   always including `other`.
3. Type the catalog so the compiler checks it against English, and export it
   from the folder's `index.ts`:

   ```ts
   import type { TranslatedCatalog } from "../../types";

   export const fr = {
     common: { cancel: "Annuler" },
     // …
   } satisfies TranslatedCatalog;
   ```

4. Register it in `LOCALES` in `lib/i18n/locales.ts`:

   ```ts
   export const LOCALES = {
     en: {
       nativeName: "English",
       catalog: en,
       status: "complete",
       semanticReview: "source",
     },
     fr: {
       nativeName: "Français",
       catalog: fr,
       status: "beta",
       semanticReview: null,
     },
   } as const satisfies Record<string, LocaleDefinition>;
   ```

5. Run `tests/i18n-catalog.test.ts` and `tests/i18n-locale-coverage.test.ts`; they fail if a translated catalog adds a key
   English does not have, changes a message between plain and plural, or uses a
   variable the English message does not define. Complete status additionally
   requires every feature and critical key, nonblank messages, each source plural
   form, exact per-form variables and a recorded semantic review. A stale
   complete declaration cannot auto-select an incomplete catalog. The picker
   labels such a catalog beta. Do not promote a locale by key count alone.
6. Check the screens in the new language on a device (long words, line
   wrapping, right-to-left layout if applicable) before shipping.

Hermes includes `Intl.PluralRules` and `Intl.NumberFormat` in current React
Native releases. If a target engine lacks `Intl.PluralRules`, `t()` falls back
to the English one/other rule; languages with more plural forms would then need
an `Intl.PluralRules` polyfill (for example `@formatjs/intl-pluralrules`).

`expo-localization` is a native module: development builds need a native
rebuild after installing it. Expo Go already includes it.

## Adding or changing copy

- Add the English text to the matching namespace file and render it with
  `t()`. Do not change existing English wording casually: contract tests read
  the rendered copy (through `tests/helpers/localized-source.ts`, which inlines
  catalog English back into source text) and screenshots and support docs refer
  to it.
- `tests/i18n-hardcoded-copy-guard.test.ts` fails when English is written
  straight into JSX in `app/` or `components/`: text children, copy props
  (`accessibilityLabel`, `accessibilityHint`, `placeholder`, `title`, `label`,
  `aria-label`) and string literals rendered from JSX expressions. Separators
  (`·`, `—`, …), numbers and the brand name `Circles` are allowed.
- `tests/i18n-catalog.test.ts` fails when a `t()` key is missing from the
  English catalog, when the variables passed do not match the message's
  `{variables}`, or when a catalog message is no longer used.

## Pseudo-locale (development only)

The `en-XA` pseudo-locale shows every catalog string accented and lengthened
(about 35% longer, in brackets), so text that is still hard-coded stands out as
plain English and clipped or overflowing layouts become visible.

- In a development build, open Theme Lab (`/dev/theme-lab`) and turn on
  "Pseudo-locale (en-XA)". Screens re-render in the new locale in place
  (navigation, session and caches are kept).
- To start the app in the pseudo-locale, including in a production-mode build,
  set `EXPO_PUBLIC_I18N_PSEUDO=1`. This also catches a few module-level
  constants that are resolved once at startup (for example the signed-out
  welcome privacy copy and the email recovery confirmation messages), which a
  runtime switch does not re-evaluate.

Production builds never offer the pseudo-locale unless that variable is set.

## Spanish semantic review (source implementation, 2026-12-05)

Every namespace in the English registry is directly translated, including auth,
ageGate, onboarding, account, activity, safety, safeErrors, chat, circle, create,
moderation, recording, stories and liveStatus, and the formerly partial feature
namespaces. Navigation labels and all twelve canonical categories are included.

The review preserves account-existence nondisclosure, teen/adult separation,
private-circle approval, retry identity versus duplicate publication, pending
session cleanup, retention and appeal deadlines, and the distinction between
visibility removal and physical/provider erasure. Spanish uses consistent
`historia`, `momento`, `círculo`, `propuesta`, `reportar`, `retirar` (moderation)
and `eliminar` (deletion) vocabulary. Dates remain formatter-controlled and
variables retain their exact identifiers. Plural nouns and counted labels keep
one/other forms; zero and larger counts use other, and engines choosing many
fall back to other. Placeholders are checked per form, not just in aggregate.
Brands, format-only templates, technical units and Fitness intentionally remain
identical; an explicit regression allow-list prevents untranslated English copy
from being counted as complete. This source review is not an observed physical
native layout, screen-reader or linguistic user-acceptance result.

## Bounded server locale and generic copy

`shared/locale.ts` admits only exact `en|es` values. The tRPC client sends
`x-circles-locale` on each request; the development pseudo-locale and unknown,
array, region or oversized hints fall back to English. Locale is presentation
preference only and never changes actor, role, age or resource authority.
Fixed generic infrastructure/auth messages are translated at the tRPC error
formatter; stable tRPC and authentication identifiers remain intact. Actionable
business errors and code-based email-auth client localization remain unchanged.
Arbitrary provider messages are not newly exposed or translated.

Prepared migration `0066_circles_push_locale.sql` appends a `varchar(2) NOT NULL
DEFAULT 'en'` locale to private `circles_app.devicePushTokens`, constrained to
`en|es`, preserving installation ownership, existing rows, ACLs and RLS. Each
native registration carries current locale and actor affinity; locale changes
re-register without reopening realtime or prompting for permission again.
Account exports include the non-secret device locale but never the token/proof.
Delivery reads at most ten ID-cursor pages of 100 tokens per attempt, grouped
by locale. The production wire remains only generic title/body/sound/token:
no private preview, actor ID, resource ID or event kind. Pending sends cannot
be recalled after account handover, so generic copy is deliberately mandatory.

Production migration approval/application, exact operational schema catalog and
health assembly, hosting activation, provider delivery and device SecureStore /
notification / layout acceptance remain rollout prerequisites. Synthetic local
HTTP→router→restricted PostgreSQL tests exercise source and SQL; the outgoing
Expo fetch in those tests is a provider double, not remote push delivery proof.

Stored state/data identifiers (including shared report-reason codes), Theme Lab
design-token names and user-authored content remain unchanged rather than being
translated as application copy.

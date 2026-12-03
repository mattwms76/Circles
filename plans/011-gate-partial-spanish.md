# Plan 011: Spanish is opt-in "beta" only — never auto-selected from the device language until its critical namespaces are complete

> **Executor instructions**: Follow this plan step by step. Run every
> verification command and confirm the expected result before moving to the
> next step. If anything in the "STOP conditions" section occurs, stop and
> report — do not improvise. When done, update the status row for this plan
> in `plans/README.md` — unless a reviewer dispatched you and told you they
> maintain the index.
>
> **Drift check (run first)**, from the repo root `the repo root`:
> `git diff --stat 9a05fa4..HEAD -- lib/i18n/locales.ts lib/i18n/index.ts lib/i18n/catalog/en/profile.ts components/profile-screen.tsx tests/i18n-runtime.test.ts tests/i18n-locale-coverage.test.ts docs/translations.md`
> If any in-scope file changed since this plan was written, compare the
> "Current state" excerpts against the live code before proceeding; on a
> mismatch, treat it as a STOP condition.

## Status

- **Priority**: P1
- **Effort**: S
- **Risk**: LOW
- **Depends on**: none
- **Category**: bug
- **Planned at**: commit `9a05fa4`, 2026-12-03

## Why this matters

Circles ships a Spanish (`es`) catalog. Startup picks it automatically for any device whose preferred language is Spanish (`es-ES`, `es-MX`, …). But the Spanish catalog has only about 150 of roughly 1,600 English messages, and none at all for sign-in (`auth`), the mandatory age step (`ageGate`), onboarding, the safety and report menus (`safety`) or most of `account`. Spanish-speaking members therefore land in an app that is mostly English with a few Spanish labels, at the most sensitive moments: signing up, confirming their age and reporting someone. This plan does not translate anything. It makes the app honest:

- Spanish stays available as a manual choice labelled "beta".
- Automatic selection only picks a locale whose critical namespaces are fully translated.
- A test enforces that rule, so nobody can flip Spanish to "complete" without the translations.

## Current state

Files and their roles:

- `lib/i18n/locales.ts`: registry of shipped locales (`LOCALES`), the device-language matcher `matchLocale`, `catalogFor` and `isShippedLocale`.
- `lib/i18n/index.ts`: runtime. `initialLocale()` uses the saved choice, else `matchLocale(deviceLanguageTags())`. It also defines `setLocale`/`getLocale`/`t` and re-exports `LOCALES`.
- `lib/i18n/catalog/es/index.ts`: the Spanish catalog. It is a single file of 175 lines, and its namespaces cover `common`, `time`, `profile` (11 keys), `feed`, `account` (8 keys), `discover`, `live`, `categories` and a few others. It has no `auth`, `ageGate`, `onboarding` or `safety`.
- `lib/i18n/catalog/en/index.ts`: the English source catalog. Its namespaces (lines 32–58) are `account, activity, ageGate, auth, categories, chat, circle, common, counts, create, dev, discover, feed, live, liveStatus, moderation, onboarding, profile, recording, safeErrors, safety, shell, stories, tabs, time`.
- `components/profile-screen.tsx`: the only user-facing language control, a toggle button.
- `docs/translations.md`: the translation docs. They claim no other language ships.

Excerpt from `lib/i18n/locales.ts:12-61` (current):

```ts
export type LocaleDefinition = {
  /** Name of the language in that language, for a future language picker. */
  nativeName: string;
  catalog: TranslatedCatalog;
};
...
export const LOCALES = {
  en: { nativeName: "English", catalog: en },
  es: { nativeName: "Español", catalog: es },
} as const satisfies Record<string, LocaleDefinition>;

export type ShippedLocale = keyof typeof LOCALES;
...
export function matchLocale(preferred: readonly string[]): ShippedLocale {
  const shipped = Object.keys(LOCALES) as ShippedLocale[];
  for (const tag of preferred) {
    const normalized = tag.replace(/_/g, "-").toLowerCase();
    const exact = shipped.find((locale) => locale.toLowerCase() === normalized);
    if (exact) return exact;
    const language = normalized.split("-")[0];
    const byLanguage = shipped.find(
      (locale) => locale.toLowerCase() === language,
    );
    if (byLanguage) return byLanguage;
  }
  return SOURCE_LOCALE;
}
```

Excerpt from `lib/i18n/index.ts:52-62` (startup selection; it does not need to change):

```ts
function savedShippedLocale(tag: string | null): ShippedLocale | null {
  return tag && isShippedLocale(tag) ? tag : null;
}

function initialLocale(): AppLocale {
  if (process.env.EXPO_PUBLIC_I18N_PSEUDO === "1") return PSEUDO_LOCALE;
  return (
    savedShippedLocale(readStoredLocaleTagSync()) ??
    matchLocale(deviceLanguageTags())
  );
}
```

Consequence: a member who explicitly chose Spanish keeps it, because `savedShippedLocale` still accepts `es` (`isShippedLocale` checks `LOCALES` keys). Only the automatic device-language path changes. `setLocale` saves the choice only on an explicit pick (`lib/i18n/index.ts:88-95`), so device-auto-selected Spanish users were never saved and will start in English after this change.

Excerpt from `components/profile-screen.tsx:485-494` (the language toggle; `getLocale`, `setLocale` and `t` are imported at line 61 from `"../lib/i18n"`):

```tsx
            <Button
              title={t("profile.switchLanguage", {
                language: getLocale() === "es" ? "Español" : "English",
              })}
              secondary
              onPress={() => setLocale(getLocale() === "es" ? "en" : "es")}
              style={{
```

From `lib/i18n/catalog/en/profile.ts:15`: `switchLanguage: "Language: {language}",`

The existing test `tests/i18n-runtime.test.ts:60-65` pins the behaviour this plan changes:

```ts
it("matches shipped locales by tag, then language, then English", () => {
  expect(matchLocale(["en-GB"])).toBe("en");
  expect(matchLocale(["es-MX", "en-US"])).toBe("es");
  expect(matchLocale(["fr-FR", "de"])).toBe("en");
  expect(matchLocale([])).toBe("en");
});
```

`docs/translations.md:3-7` (stale claim):

```
Circles reads every member-visible string in `app/`, `components/` and the
client-side `hooks/` and `lib/` from a typed English catalog. English is the
source and fallback language. No other language ships yet: the owner chooses
the languages, and every translation is written by a person, not machine
translation.
```

`docs/translations.md:25-27` describes device matching, and lines 75–88 cover "Adding a language" steps 4–6 (registering in `LOCALES` and running `tests/i18n-catalog.test.ts`).

Conventions and guard tests you must keep green:

- All user-facing copy goes through `t("namespace.key")`, with English in `lib/i18n/catalog/en/<ns>.ts`. Add new keys in English only. Do not add Spanish translations, because translation is out of scope and the project policy is human translation only (`docs/translations.md:5-7`, `lib/i18n/locales.ts:19-20` "Do not add machine translations").
- `tests/i18n-catalog.test.ts` fails if a `t()` key is missing, if variables don't match, or if a catalog message is unused. Any new key must be used through a literal `t("profile.…")` call.
- `tests/i18n-hardcoded-copy-guard.test.ts` fails on English literals in JSX in `app/` and `components/`. Don't write `"(beta)"` or `"Español"` inline.
- `tests/i18n-persistence.test.ts` expects a saved `"es"` to be restored and `setLocale("es")` to be saved. That must keep passing unchanged.
- Unit-test style to copy: `tests/i18n-catalog.test.ts`, the "translated catalogs" block at lines 160–197 (loops over `Object.entries(LOCALES)`, collects a `problems: string[]`, ends with `expect(problems).toEqual([])`).

## Commands you will need

| Purpose       | Command                                      | Expected on success |
| ------------- | -------------------------------------------- | ------------------- |
| Install       | `pnpm install --frozen-lockfile`             | exit 0              |
| Format check  | `pnpm format:check` (fix with `pnpm format`) | exit 0              |
| Typecheck     | `pnpm check`                                 | exit 0, no errors   |
| Lint          | `pnpm lint:ci --max-warnings=0`              | exit 0              |
| One test file | `pnpm vitest run tests/<file>`               | all pass            |
| Quick gate    | `pnpm verify:quick`                          | exit 0              |

Node 22 and pnpm 9.12.0. Run everything from `the repo root`.

## Scope

**In scope** (the only files you should modify):

- `lib/i18n/locales.ts`
- `lib/i18n/catalog/en/profile.ts` (one new key)
- `components/profile-screen.tsx` (the language button only, lines ~485–494)
- `tests/i18n-runtime.test.ts` (update the `es-MX` expectation)
- `tests/i18n-locale-coverage.test.ts` (create)
- `docs/translations.md`

**Out of scope** (do NOT touch):

- `lib/i18n/catalog/es/**`: translating is a separate, human-written task. Adding or machine-generating Spanish strings breaks project policy.
- `lib/i18n/index.ts`: startup logic is already correct once `matchLocale` changes. Editing it risks the native SecureStore hydration ordering covered by `tests/i18n-persistence.test.ts`.
- `lib/i18n/locale-storage*.ts`: a saved choice must still be honoured.
- Replacing the toggle with a full language picker. That is a separate finding (picker built from `LOCALES.nativeName`), so don't start it here.
- Any other `t()` call site or catalog namespace.

## Git workflow

- Branch: `fix/gate-partial-spanish` (create it from `main`).
- Use one commit (or one per step). The message is a plain imperative sentence, for example:
  `Stop auto-selecting partial translations; offer Spanish as a labelled beta`
  followed by a blank line and the trailer line
  `Co-authored-by: Perplexity <noreply@perplexity.ai>`
- Do NOT push or open a PR unless the operator instructed it.

## Steps

### Step 1: Add a locale status and the critical-namespace list to `lib/i18n/locales.ts`

1. Add `import type { SourceCatalog } from "./types";`. `TranslatedCatalog` is already imported from `"./types"`, so add `SourceCatalog` to that same type import.
2. Extend `LocaleDefinition` with a required `status` field:

```ts
export type LocaleDefinition = {
  /** Name of the language in that language, for a future language picker. */
  nativeName: string;
  catalog: TranslatedCatalog;
  /**
   * "complete": every CRITICAL_NAMESPACES message is translated, so the locale may be
   * chosen automatically from the device language.
   * "beta": partial translation; offered only as a manual choice and labelled beta.
   */
  status: "complete" | "beta";
};
```

3. Set the statuses:

```ts
export const LOCALES = {
  en: { nativeName: "English", catalog: en, status: "complete" },
  es: { nativeName: "Español", catalog: es, status: "beta" },
} as const satisfies Record<string, LocaleDefinition>;
```

4. Below `LOCALES`, add the critical list:

```ts
/**
 * Namespaces a locale must translate in full before its status may be "complete"
 * (and so before it is picked automatically): sign-in, the mandatory age step,
 * onboarding, safety/reporting, account and data rights, error copy and navigation.
 * Enforced by tests/i18n-locale-coverage.test.ts.
 */
export const CRITICAL_NAMESPACES = [
  "account",
  "ageGate",
  "auth",
  "common",
  "onboarding",
  "safeErrors",
  "safety",
  "shell",
  "tabs",
] as const satisfies readonly (keyof SourceCatalog)[];
```

5. In `matchLocale`, consider only complete locales. Change the first line of the body to:

```ts
const shipped = (Object.keys(LOCALES) as ShippedLocale[]).filter(
  (locale) => LOCALES[locale].status === "complete",
);
```

Update the JSDoc above `matchLocale` to say "Picks the best complete shipped locale…; beta locales are never chosen automatically." Leave `isShippedLocale` and `catalogFor` unchanged.

**Verify**: `pnpm check` → exit 0.
**Verify**: `pnpm vitest run tests/i18n-runtime.test.ts` → exactly one failure, at "matches shipped locales by tag, then language, then English", with `expected 'en' to be 'es'`. Step 2 fixes it. Any other failure is a STOP.

### Step 2: Update the runtime test for the new rule

In `tests/i18n-runtime.test.ts`, replace the body of the test at lines 60–65 so it reads:

```ts
it("matches complete locales by tag, then language, then English; never auto-picks beta", () => {
  expect(matchLocale(["en-GB"])).toBe("en");
  // Spanish is a partial (beta) translation: manual opt-in only.
  expect(matchLocale(["es-MX", "en-US"])).toBe("en");
  expect(matchLocale(["es"])).toBe("en");
  expect(matchLocale(["fr-FR", "de"])).toBe("en");
  expect(matchLocale([])).toBe("en");
});
```

Leave the test "switches to Spanish (es) and falls back to English for untranslated keys" (lines 67–75) unchanged. Manual `setLocale("es")` must still work.

**Verify**: `pnpm vitest run tests/i18n-runtime.test.ts tests/i18n-persistence.test.ts` → all pass.

### Step 3: Create the per-locale coverage test `tests/i18n-locale-coverage.test.ts`

Model it on `tests/i18n-catalog.test.ts:160-197` (same imports style and `problems` array). Content:

```ts
import { describe, expect, it } from "vitest";

import { en } from "../lib/i18n/catalog/en";
import {
  CRITICAL_NAMESPACES,
  LOCALES,
  SOURCE_LOCALE,
  matchLocale,
} from "../lib/i18n/locales";
import type { Message } from "../lib/i18n/types";

type Catalog = Record<string, Record<string, Message> | undefined>;
const source = en as unknown as Catalog;

function missingCriticalKeys(catalog: Catalog): string[] {
  const missing: string[] = [];
  for (const namespace of CRITICAL_NAMESPACES) {
    for (const name of Object.keys(source[namespace] ?? {})) {
      if (catalog[namespace]?.[name] === undefined)
        missing.push(`${namespace}.${name}`);
    }
  }
  return missing;
}

describe("locale coverage", () => {
  it("lists only real English namespaces as critical", () => {
    for (const namespace of CRITICAL_NAMESPACES)
      expect(Object.keys(source)).toContain(namespace);
  });

  it("marks a locale complete only when every critical namespace is fully translated", () => {
    const problems: string[] = [];
    for (const [locale, definition] of Object.entries(LOCALES)) {
      if (locale === SOURCE_LOCALE || definition.status !== "complete")
        continue;
      const missing = missingCriticalKeys(definition.catalog as Catalog);
      if (missing.length)
        problems.push(
          `${locale} is "complete" but misses ${missing.length} critical messages, e.g. ${missing.slice(0, 5).join(", ")}`,
        );
    }
    expect(problems).toEqual([]);
  });

  it("never selects a beta locale from the device language", () => {
    for (const [locale, definition] of Object.entries(LOCALES)) {
      if (definition.status !== "beta") continue;
      expect(matchLocale([locale])).toBe(SOURCE_LOCALE);
      expect(matchLocale([`${locale}-XX`])).toBe(SOURCE_LOCALE);
    }
  });

  it("keeps Spanish in beta while its critical namespaces are incomplete", () => {
    const missing = missingCriticalKeys(LOCALES.es.catalog as Catalog);
    if (missing.length > 0) expect(LOCALES.es.status).toBe("beta");
  });
});
```

If `pnpm check` rejects `LOCALES.es.catalog as Catalog`, use `as unknown as Catalog`, the same cast `tests/i18n-catalog.test.ts:20` uses for `en`.

**Verify**: `pnpm vitest run tests/i18n-locale-coverage.test.ts` → 4 tests pass.
**Verify (the guard really guards)**: temporarily change `es` to `status: "complete"` in `lib/i18n/locales.ts` and rerun the same command. It should fail, with the "marks a locale complete…" test reporting `es is "complete" but misses N critical messages` (N > 500). Then revert it to `"beta"` and rerun → 4 pass. Confirm `git diff lib/i18n/locales.ts` shows `status: "beta"` for `es`.

### Step 4: Label the beta language on the profile toggle

1. In `lib/i18n/catalog/en/profile.ts`, add directly below `switchLanguage` (line 15):

```ts
  languageBeta: "{language} (beta)",
```

2. In `components/profile-screen.tsx`, change the import at line 61 from
   `import { getLocale, setLocale, t } from "../lib/i18n";`
   to
   `import { LOCALES, getLocale, setLocale, t } from "../lib/i18n";`
   (`LOCALES` is re-exported at `lib/i18n/index.ts:37`).
3. Replace the `title` prop of the language `Button` (lines ~486–488) with:

```tsx
              title={t("profile.switchLanguage", {
                language:
                  LOCALES[getLocale() === "es" ? "es" : "en"].status === "beta"
                    ? t("profile.languageBeta", {
                        language: LOCALES[getLocale() === "es" ? "es" : "en"].nativeName,
                      })
                    : LOCALES[getLocale() === "es" ? "es" : "en"].nativeName,
              })}
```

You may hoist `const shownLocale = getLocale() === "es" ? "es" : "en";` inside the `OwnProfileActions` function body, just before `return (`, and use `LOCALES[shownLocale]`. That is preferred for readability. Leave `onPress` unchanged. The pseudo-locale (`en-XA`) keeps showing "English", as today.

Result: in English the button reads "Language: English". In Spanish it reads "Idioma: Español (beta)" (the Spanish `switchLanguage` exists; `languageBeta` falls back to English "(beta)").

**Verify**: `pnpm check` → exit 0.
**Verify**: `pnpm vitest run tests/i18n-catalog.test.ts tests/i18n-hardcoded-copy-guard.test.ts tests/profile-design.test.ts` → all pass.
**Verify**: `rg -n '"Español"' components/profile-screen.tsx` → no matches.

### Step 5: Update `docs/translations.md`

1. Replace lines 5–7 ("No other language ships yet: … machine translation.") with:

```
source and fallback language. Spanish (`es`) ships as a **beta**: it is a partial
translation, offered only when a member picks it (profile "Language" button, shown as
"Español (beta)") and never chosen automatically from the device language. The owner
chooses the languages, and every translation is written by a person, not machine
translation.
```

2. In the "How it works" bullet at lines 25–29 ("The active locale is the member's saved choice, else the best match…"), add after "then the bare language, then English.": ` Only locales with status "complete" in LOCALES are matched automatically; "beta" locales must be picked by hand.`
3. Add a new section after "How it works" and before "## Adding a language":

```
## Locale status (complete vs beta)

Each entry in `LOCALES` (`lib/i18n/locales.ts`) has a `status`:

- `complete`: every message in `CRITICAL_NAMESPACES` (account, ageGate, auth,
  common, onboarding, safeErrors, safety, shell, tabs) is translated. Device-language
  matching may pick it.
- `beta`: partial. Members can still choose it, and a saved choice is restored,
  but it is never picked automatically, and the language button labels it "(beta)".

`tests/i18n-locale-coverage.test.ts` fails if a locale is marked `complete` while
any critical message is missing. To promote a language, translate those namespaces,
then change its status to `complete`.
```

4. In "Adding a language", step 4's code block (around lines 78–81), add `status: "beta"` to both example entries, for example `fr: { nativeName: "Français", catalog: fr, status: "beta" },` and `en: { …, status: "complete" }`. In step 5 (line 84), append: "Also run `tests/i18n-locale-coverage.test.ts`; keep the new language `beta` until it passes as `complete`."

**Verify**: `rg -n "No other language ships yet" docs/translations.md` → no matches.
**Verify**: `rg -n "i18n-locale-coverage" docs/translations.md` → at least 2 matches.
**Verify**: `pnpm format:check` → exit 0. If it fails, run `pnpm format`, then rerun → exit 0.

### Step 6: Full quick gate

**Verify**: `pnpm verify:quick` → exit 0.
**Verify**: `pnpm vitest run tests/i18n-runtime.test.ts tests/i18n-persistence.test.ts tests/i18n-catalog.test.ts tests/i18n-hardcoded-copy-guard.test.ts tests/i18n-locale-coverage.test.ts tests/i18n-locale-rerender.render.test.tsx` → all pass.
**Verify**: `git status --porcelain` → only the six in-scope paths are listed.

## Test plan

- New file `tests/i18n-locale-coverage.test.ts` (unit project), modelled on `tests/i18n-catalog.test.ts` "translated catalogs". It has 4 cases:
  1. Every critical namespace exists in English. This catches typos in `CRITICAL_NAMESPACES`.
  2. A `complete` non-source locale is missing no critical key. This is the guard, and Step 3 proves it fails when `es` is flipped.
  3. `matchLocale` never returns a beta locale for its bare tag or a regional tag.
  4. Spanish stays beta while it is incomplete.
- Updated case in `tests/i18n-runtime.test.ts`: `es-MX` and `es` now resolve to `en`.
- Unchanged cases that must still pass: manual `setLocale("es")` translating `feed.photoSharedBy` (`tests/i18n-runtime.test.ts:67-75`), and saved `es` being restored on web and native (`tests/i18n-persistence.test.ts:25-34, 83-123`).

## Done criteria

ALL must hold:

- [ ] `pnpm verify:quick` exits 0
- [ ] `pnpm vitest run tests/i18n-locale-coverage.test.ts` → 4 passed
- [ ] `pnpm vitest run tests/i18n-runtime.test.ts tests/i18n-persistence.test.ts tests/i18n-catalog.test.ts tests/i18n-hardcoded-copy-guard.test.ts` → all pass
- [ ] `rg -n 'status: "beta"' lib/i18n/locales.ts` matches the `es` entry, and `rg -n "CRITICAL_NAMESPACES" lib/i18n/locales.ts` matches
- [ ] `rg -n "No other language ships yet" docs/translations.md` → no matches
- [ ] `git diff --stat main -- lib/i18n/catalog/es` → empty (no Spanish strings added)
- [ ] `git status --porcelain` lists only in-scope files
- [ ] `plans/README.md` status row updated (unless told the reviewer maintains it)

## STOP conditions

Stop and report back (do not improvise) if:

- `matchLocale` or `LOCALES` in `lib/i18n/locales.ts` doesn't match the excerpt (for example, a third locale was added, or status-like metadata already exists).
- Something other than `lib/i18n/index.ts:60` calls `matchLocale` (check with `rg -n "matchLocale" app components hooks lib`, excluding `lib/i18n/locales.ts`). Another caller may rely on the old behaviour.
- After Step 2, `tests/i18n-persistence.test.ts` fails. That means saved-choice restoration was affected, which this plan must not change.
- The Step 3 "guard really guards" check does not fail when `es` is set to `complete`. The test is not protecting anything.
- `pnpm check` rejects `as const satisfies readonly (keyof SourceCatalog)[]` and the `as unknown as` fallback doesn't help either.
- You find yourself needing to add Spanish strings or edit `lib/i18n/catalog/es/**` to make anything pass.

## Maintenance notes

- Members who were auto-switched to Spanish (never saved) start in English after this lands. Members who explicitly picked Spanish keep it. Call this out in release notes.
- `CRITICAL_NAMESPACES` is a product decision. The current list covers sign-in, the age step, onboarding, safety/reporting, account and data rights, errors and navigation chrome. If the owner wants a stricter bar (for example, all namespaces), change the list, and the coverage test enforces it automatically.
- When the Spanish translation work lands, flip `es` to `status: "complete"`. The coverage test is the acceptance check.
- Deferred: a real language picker built from `LOCALES[*].nativeName` with a "Use device language" option, plus showing per-locale status in it. The toggle in `components/profile-screen.tsx` stays a two-way en↔es switch for now.
- Reviewers should check that no path other than `matchLocale` can auto-apply a beta locale. `hydrateStoredLocale` only applies saved choices.

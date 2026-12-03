# Findings — Onboarding, auth, age gate, profile, account, Discover, safety menus, i18n, shell (ONB)

Reviewer: onboarding_profile_reviewer · Repo: mattwms76/Circles @ main 9a05fa4 · Read-only.

Summary by type: BUG 3 · STATE 2 · FRICTION 4 · I18N 2 · PERF 2 · A11Y 0 (a11y basics in this area — tab roles, 44pt targets, checkbox/radio roles, labels — looked solid; no strong finding) · IDEA 2 → 15 findings.

No in-repo instructions directed at the reviewer were found in the files read.

---

### [ONB-01] [BUG] Make the date-of-birth field typeable on iOS (number pad has no "-")

- **User impact**: Every new or existing signed-in iPhone user must pass the mandatory age step before using the app at all. The field asks for `YYYY-MM-DD` but opens the iOS number pad, which has no hyphen key, and the input does not auto-insert separators. Users can type `20080521` but the submit button stays disabled until the value is exactly 10 characters, and `assessDateOfBirth` then rejects any hyphen-less form. The only way through is pasting. That blocks sign-up on the main mobile platform.
- **Evidence**: `components/age-gate.tsx:153-161`: `<Input label="Date of birth (YYYY-MM-DD)" placeholder="2008-05-21" inputMode="numeric" maxLength={10} onChangeText={setValue}>`, with no formatting. `node_modules/react-native/Libraries/Components/TextInput/TextInput.js:710`: `numeric: 'number-pad'`. `components/age-gate.tsx:174`: `disabled={... value.trim().length !== 10}`. `shared/age.ts:96`: invalid reason "Enter your date of birth as YYYY-MM-DD."
- **Effort**: S
- **Risk**: LOW. This is a client-only input change, and the server contract stays the same.
- **Confidence**: HIGH for the mapping and the missing formatter. MED that iOS has no other hyphen path, though number-pad has none by default.
- **Fix sketch**: Auto-insert hyphens as digits are typed (normalise to `YYYY-MM-DD` before submitting), or use three numeric fields or a native date picker. Add a render test that types 8 digits.

### [ONB-02] [STATE] Give age-gate screens a way to sign out and to re-check status

- **User impact**: The age gate replaces every route for signed-in users. On the Refused, Suspended, Pending-verification and "required" screens, nothing lets the user sign out (for example, to switch to the right account on a shared device). The pending screen says "you'll be…" but has no refresh button and no polling, so on native the user stays stuck until the app restarts. A suspended user gets no explanation of how to appeal or contact support.
- **Evidence**: `app/_layout.tsx:110-114`: `screenLayout={({children}) => <AgeGate>{children}</AgeGate>}` wraps every screen. `components/age-gate.tsx:70-98`: `AgeShell` renders only the title, children and `AccountDataControls`. No `logout` appears anywhere in the file, and `components/account-data-controls.tsx` only calls `logout()` after deletion (line 84). `components/age-gate.tsx:119-127`: `AgePendingScreen` has text only and no action. `hooks/server/use-age-gate-data.ts:4-7`: `staleTime: 60_000` with no `refetchInterval`. `shared/age.ts:115-116`: the suspended copy gives no next step.
- **Effort**: S
- **Risk**: LOW. This adds controls that already exist elsewhere (`useCircles().logout`).
- **Confidence**: HIGH
- **Fix sketch**: Add a "Sign out" secondary button to `AgeShell`. Add a "Check again" button on Pending, plus a modest `refetchInterval` while the state is `pending_verification`. Add an appeal or contact line to the Suspended screen.

### [ONB-03] [I18N] Finish (or gate) the shipped Spanish locale — ~150 of ~1,600 strings are translated

- **User impact**: Spanish ships. It is auto-selected for any device whose preferred language is `es-*` and offered through the profile language button. But only about 150 catalog entries exist, so Spanish users get a mixed-language app. Sign-in, sign-up, password reset, the age gate, onboarding, the safety and report menus, account deletion and most errors fall back to English, with a few Spanish labels mixed in. `docs/translations.md` still says "No other language ships yet", so the docs and the product disagree.
- **Evidence**: `lib/i18n/locales.ts:22-25`: `LOCALES = { en, es }`. `lib/i18n/locales.ts:47-60`: `matchLocale` picks `es` from the device language. `lib/i18n/catalog/es/index.ts` (175 lines) has no `auth`, `onboarding`, `ageGate` or `safety` namespaces, and `profile` has 11 keys (lines 111-123). The English catalog has about 1,593 keyed entries across 25 files (`lib/i18n/catalog/en/*.ts`). `docs/translations.md:3-7` says no other language ships.
- **Effort**: L to translate fully (human translation, per the policy). S to gate.
- **Risk**: MED. Users currently see mixed language. Gating would temporarily drop Spanish UI for some people.
- **Confidence**: HIGH
- **Fix sketch**: Either keep `es` out of `matchLocale` auto-selection (manual opt-in labelled "beta") until critical namespaces (`auth`, `ageGate`, `onboarding`, `safety`, `account`) are complete, or prioritise translating those. Add a coverage test per shipped locale and update the docs.

### [ONB-04] [I18N] Stop splicing English words and frozen strings into translated messages

- **User impact**: Even fully translated catalogs would still show English fragments. "follow"/"unfollow", "saved ", "member"/"members", the raw privacy enum ("public") and English item nouns ("people", "circles", "moments") are passed as interpolation variables. Some messages are also evaluated once at module load, so they never follow a locale change (including the saved locale applied after native hydration). Count plurals ignore the catalog's own `Intl.PluralRules` support.
- **Evidence**:
  - `components/profile-screen.tsx:195-198`: `value: desiredFollowing ? "follow" : "unfollow"`.
  - `components/profile-screen.tsx:905,913`: `value: tab === "Saved" ? "saved " : ""`.
  - `app/onboarding.tsx:244-248` and `857-860`: `value: memberCount === 1 ? "member" : "members", privacy: circle.privacy` (catalog `onboarding.ts:12`: `"{memberCount} {value} · {privacy} circle"`).
  - `app/(tabs)/discover.tsx:540,553,596,609,648,661`: `itemLabel="people"`/`"circles"`/`"moments"`.
  - Module-level `t()`: `lib/email-auth-recovery.ts:13-27` (reset/confirm success and warnings, used in `app/account/reset.tsx:108,113` and `components/email-recovery-form.tsx:126-127`) and `components/signed-out-welcome.tsx:10`.
  - Hard-coded English in shared constants shown to users: `shared/age.ts:17-25,96-108,115`, rendered via `components/age-gate.tsx:105,114,141,163`.
- **Effort**: M
- **Risk**: LOW. These are copy-only changes, and type-checked keys catch mistakes.
- **Confidence**: HIGH
- **Fix sketch**: Use separate keys per variant (`profile.couldntFollow` / `profile.couldntUnfollow`) and plural messages (`counts.member`) instead of English variables. Convert module-level constants to functions or getters, as `EMAIL_AUTH_FAILURE_MESSAGES` already does (`lib/email-auth-recovery.ts:30-33`). Move `shared/age.ts` user copy into an `ageGate` catalog keyed by code.

### [ONB-05] [FRICTION] Let people set a profile photo and cover (the server already supports avatar)

- **User impact**: People can edit only name, handle and bio. There is no way to add or change a profile photo, so everyone shows initials. Covers show a stock "mountains" photo for everyone, and nobody can change it. This is a core expectation for a social app.
- **Evidence**: `server/social-router-people.ts:143-161`: `updateProfile` input accepts `avatar: optionalMediaUrl`. `server/social-profiles.ts:239,261,269`: the service verifies media ownership and writes `avatar`. `components/profile/profile-edit-modal.tsx:35,42,46-57`: the editor handles only `name/handle/bio`, and its `onSave` draft type has no avatar. `drizzle/schema.ts:91`: a `cover` column exists, but no write path uses it. `components/profile-screen.tsx:690`: `source={{ uri: displayUri(p.cover || photo.mountains) }}`.
- **Effort**: M (picker plus the existing upload path plus tests), +S for cover.
- **Risk**: MED. This needs image moderation and reporting coverage, and avatar removal on delete is already handled (`server/account-service.ts` `deleteAccount` collects avatar and cover keys).
- **Confidence**: HIGH
- **Fix sketch**: Add an avatar picker to the edit modal that reuses the existing post-media upload, and pass the returned URL as `avatar`. Add a "Remove photo" option. Then add `cover` to the router and service.

### [ONB-06] [FRICTION] Make follower/following counts open the actual lists

- **User impact**: Profiles show Followers and Following counts, but tapping them does nothing, and no API returns the lists. Users can't see who follows them, find people they follow again, or remove a follower.
- **Evidence**: `components/profile-screen.tsx:745-780`: stats render as a non-interactive `View accessible` with a label only. `server/social-router-people.ts:29-190`: the procedures are `feedPage, circles, circlesPage, circle, profilesPage, profile, updateProfile, follow, graduation*`, with no followers or following list. `server/social-core.ts:646-661`: only counts are computed.
- **Effort**: M
- **Risk**: MED. Who can see whose followers needs a privacy decision (Teen Space especially).
- **Confidence**: HIGH
- **Fix sketch**: Add `followersPage`/`followingPage` cursor procedures that respect blocks and age space, and make the stats pressable to open a virtualised people list. Optionally add "remove follower".

### [ONB-07] [BUG] Searching "@handle" in Discover finds nobody

- **User impact**: Profiles display handles as `@name`, and the edit form accepts an `@` prefix, but stored handles have the `@` stripped. People search does `ILIKE '%@name%'` on the raw term, so searching the way handles are shown returns no people.
- **Evidence**: `components/profile-screen.tsx:730`: renders `@{p.handle}`. `server/social-profiles.ts:250`: `handle = input.handle.trim().replace(/^@/, "").toLowerCase()`. `server/social-profiles.ts:72,83,105-107`: `term = options.search?.trim()`, `searchNeedle = %term%`, matched against `candidate.handle`.
- **Effort**: S
- **Risk**: LOW
- **Confidence**: HIGH
- **Fix sketch**: Strip one leading `@` from the search term before building the needle (people search only), and add a test.

### [ONB-08] [PERF] Debounce Discover search and only fetch the visible tab

- **User impact**: Each keystroke changes the query key of four queries at once (people, circles, moments, live), whichever tab is showing. Without `placeholderData`/`keepPreviousData`, results blank to a spinner on every character. Typing "photography" fires about 44 requests and the list flickers. This is slow and battery-heavy on mobile networks.
- **Evidence**: `hooks/server/use-discover-screen-instance-data.ts:5-19`: four queries keyed on `search`, all always enabled. `app/(tabs)/discover.tsx:133-136`: `changeSearch` calls `setSearch(value)` directly, with no debounce or deferred value. `app/(tabs)/discover.tsx:339,562,618,670`: only some sections render per tab, but every query still runs. `rg placeholderData|keepPreviousData|debounce|useDeferredValue` over app, components, hooks and lib finds only an unrelated hit (`hooks/live-avatar-context.tsx:115`).
- **Effort**: S to M
- **Risk**: LOW
- **Confidence**: HIGH
- **Fix sketch**: Debounce the query term (about 250 ms) separately from the input value. Pass `enabled` by tab (For you: people and circles only). Use `placeholderData: keepPreviousData` so results don't blank while typing.

### [ONB-09] [STATE] Show loading/error states and per-row pending in "Blocked & muted", and stop full-cache invalidation

- **User impact**: If the blocked or muted list fails to load, the section silently disappears, so users think they have blocked no one and can't unblock. Unblock and Unmute buttons have no pending or disabled state (double taps fire twice). Each success calls `utils.invalidate()` with no argument, which refetches every cached tRPC query in the app (feeds, chats, circles): a refetch storm from one tap.
- **Evidence**: `components/safety-actions.tsx:113-116`: `blocked.data ?? []` and `if (!blockedItems.length && !mutedItems.length) return null;`, with no `isLoading`/`isError` handling. `components/safety-actions.tsx:131-141,152-161`: `Button` without `loading`/`disabled`, and `.then(() => utils.invalidate())`.
- **Effort**: S
- **Risk**: LOW
- **Confidence**: HIGH
- **Fix sketch**: Render an inline error with retry, and loading rows. Track a pending userId per row. Invalidate only `social.blockedUsers`/`mutedUsers` plus the affected feed and profile keys.

### [ONB-10] [BUG] Make "Delete my account" achievable and understandable for every account type

- **User impact**: (a) Accounts with no stored email (for example, legacy OAuth accounts without a provider email) can never delete themselves. The server falls through to "confirm your account email" and refuses when the stored email is empty. (b) One masked field asks for "your password or your account email" and sends the same value as both, so users don't know which one applies to them. Because it is masked, they can't see a typo in an email. (c) Raw English server messages are shown verbatim. (d) "Contact support" is suggested for accounts under review, but no support route or contact link exists here.
- **Evidence**: `server/account-service.ts:546-553`: `expected = (row.email ?? "").trim()…; if (!expected || supplied !== expected) apiError(...)`. `server/account-service.ts:529-542`: the password branch applies only when a provider link exists. `components/account-data-controls.tsx:76-80`: `password: proof, confirmEmail: proof`. `components/account-data-controls.tsx:114-121`: single `secureTextEntry` input with the placeholder "Your password or your account email". `components/account-data-controls.tsx:86-90`: shows `error.message`. `server/account-service.ts:636-639`: "Contact support…".
- **Effort**: M
- **Risk**: MED. This touches an erasure path. Any fallback proof (for example, fresh re-sign-in) must stay strong.
- **Confidence**: MED for (a), which depends on null-email rows existing in production. HIGH for (b) through (d).
- **Fix sketch**: Expose the required proof type from `auth.security` and render one specific field: a password (masked), or the email (unmasked, prefilled hint). For accounts with neither, require a fresh sign-in timestamp instead. Map server error codes to catalog copy, and add a real support link.

### [ONB-11] [FRICTION] Deliver "Download my data" as a file on iOS/Android

- **User impact**: On phones, the full JSON export (posts, messages, follows and more) goes to the share sheet as one huge text `message`, not a file. Large exports are likely to be truncated or rejected by target apps (Messages, Mail body), and there is no `.json` file to save. On web, the object URL is revoked right after `click()`, which some browsers handle badly.
- **Evidence**: `components/account-data-controls.tsx:13-29`: native path `await Share.share({ title: name, message: json })`; web path `link.click(); link.remove(); URL.revokeObjectURL(url);` in the same tick. `components/account-data-controls.tsx:46-50`: the whole multi-section export is concatenated in memory first.
- **Effort**: S to M
- **Risk**: LOW
- **Confidence**: MED. The code path is certain. The truncation behaviour depends on the target app.
- **Fix sketch**: On native, write to a cache file (expo-file-system) and share it with `expo-sharing` as `application/json`. On web, defer `revokeObjectURL` (for example, with `setTimeout`). Show progress while sections are collected.

### [ONB-12] [FRICTION] Add show/hide password and keep typed passwords after server rejections

- **User impact**: No password field in the app (sign-in, sign-up, reset, change password, delete confirmation) has a show/hide toggle, which raises mistyped-password lockouts, especially on mobile. On reset, any server error (for example, a weak or reused password) clears both fields, so the user retypes twice with no view of what they typed.
- **Evidence**: `components/circles-ui.tsx:461-507`: `Input` passes `secureTextEntry` through, with no reveal affordance. `rg "showPassword|eye-off"` finds nothing. Fields are at `components/email-auth-form.tsx:716-732`, `app/account/reset.tsx:145-174`, `app/account/security.tsx:308,322,336` and `components/account-data-controls.tsx:119`. `app/account/reset.tsx:79-86`: the error callback calls `clearPasswords()` for all errors.
- **Effort**: S
- **Risk**: LOW
- **Confidence**: HIGH
- **Fix sketch**: Add an optional `revealable` prop to `Input` (eye icon, accessible label, 44pt). On `WEAK_PASSWORD`/`SAME_PASSWORD`, keep the new password and focus it. Clear only on `RESET_LINK_INVALID`.

### [ONB-13] [PERF] Virtualise the profile moments list and split account settings out of the profile

- **User impact**: The own-profile page is one long scroll. Hero, stats, settings buttons, the blocked/muted list, download/delete controls, then the moments feed, rendered with `posts.map` inside the shell `ScrollView`. Each "Load more" page adds more full `PostCard`s (with images and video) without virtualisation, so long profiles get slow. Account settings sit between your identity and your content, which makes destructive "Delete my account" one scroll away from your posts.
- **Evidence**: `components/profile-screen.tsx:855-856`: `posts.map((post) => <PostCard .../>)`. `components/profile-screen.tsx:786-801`: `OwnProfileActions`, `<BlockedAndMutedPeople/>` and `<AccountDataControls/>` render inline before the tabs. `components/app-shell.tsx:446`: shell `ScrollView`. The app already has `components/virtual-list.tsx`, used for Discover live (`app/(tabs)/discover.tsx:638`).
- **Effort**: M
- **Risk**: LOW to MED (layout regressions).
- **Confidence**: HIGH
- **Fix sketch**: Move settings, safety lists and data controls into a "Settings" screen (`/account/security` already exists as a home for them) with a gear button on the profile. Render moments with `VirtualList` and `onEndReached`.

### [ONB-14] [IDEA] Teen graduation reminder and a non-Home entry point

- **User impact**: Teens have a seven-day window before their 18th birthday to choose which circles move. If they don't choose, circles stay behind. The only prompt is a banner on Home, and the docs list the push reminder as unbuilt, so teens who don't open Home that week silently miss the window.
- **Evidence**: `docs/teen-graduation.md:10`: the window opens 7 days before the birthday and closes at it. `docs/teen-graduation.md` "Not built yet": "A push reminder before the birthday". `components/graduation-banner.tsx:11-17`: "Shown on Home". `app/account/graduation.tsx` is reachable only from that banner (no profile or settings link found).
- **Effort**: M
- **Risk**: LOW
- **Confidence**: HIGH
- **Fix sketch**: Add an activity/push item when the window opens and 24 hours before it closes, using the existing activity/push pipeline. Add a "Graduation" row to account settings while `graduationNeedsAttention` is true.

### [ONB-15] [IDEA] Replace the hard-coded en↔es toggle with a real language picker driven by `LOCALES`

- **User impact**: The only language control is a button that flips between English and Spanish. It names the language with a hard-coded ternary, and it is buried among the profile's account buttons. Adding a third language means editing UI code, and users can't simply "follow the device". The `nativeName` field in `LOCALES` is documented as being "for a future language picker" but is unused.
- **Evidence**: `components/profile-screen.tsx:485-491`: `language: getLocale() === "es" ? "Español" : "English"` and `onPress={() => setLocale(getLocale() === "es" ? "en" : "es")}`. `lib/i18n/locales.ts:13-15`: `nativeName` "for a future language picker". `docs/translations.md:21-29`: describes saved choice vs. device locale.
- **Effort**: S to M
- **Risk**: LOW
- **Confidence**: HIGH
- **Fix sketch**: Build a radio-list sheet from `Object.entries(LOCALES)` using `nativeName`, plus "Use device language" (clears the saved preference). Show completeness or "beta" per locale, tying in with ONB-03.

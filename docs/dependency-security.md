# Dependency security policy

Reviewed **12 November 2026** for backlog **B14 / B25**, against base `390ac0f`. The graph uses **pnpm 9.12.0**, Node **22.23.4**, and the existing `node-linker=hoisted`. `pnpm.onlyBuiltDependencies` remains exactly `esbuild`, `sharp`, and `unrs-resolver`. No audit ignores, disabled lifecycle policy, vendor patches, decoder bridges, cryptography replacements, or native-framework updates were introduced.

> **Current lockfile status (11 December 2026):** After removing unused `nativewind`, `tailwindcss` and `@expo/ngrok` (`-242` transitive packages), moving development/migration-only `dotenv` and `mysql2` out of production `dependencies` into `devDependencies`, pruning 11 obsolete SDK 57 / Tailwind `pnpm.overrides`, and adding `"css-what@<8.1.0": "8.1.0"` for `css-select`, `pnpm audit` returns **0 advisories** (`No known vulnerabilities found`), enforced in CI via `pnpm audit --audit-level=moderate`.

## Resolved 11 December 2026: css-what advisories and dependency graph pruning

Two advisories published against transitive `css-what@6.2.2` (via `css-select`, `cheerio`) were remediated alongside codebase cleanup:

| Change | Scope | Outcome |
| --- | --- | --- |
| `"css-what@<8.1.0": "8.1.0"` override | `css-select > css-what` | Resolves `GHSA-833f-5f63-293f` (high) and `GHSA-xc7v-wxcw-j472` (moderate); `pnpm audit` reports 0 vulnerabilities |
| Removed `nativewind`, `tailwindcss`, `@expo/ngrok` | Direct dependencies + Babel/Metro wrappers | Pruned 242 unused packages (`className` had 0 usages across `app/` and `components/`) |
| Moved `dotenv` and `mysql2` to `devDependencies` | Production container `--prod` install | Keeps legacy MySQL migration helper and local `.env` tooling out of the production API runtime image |
| Removed 11 dead `pnpm.overrides` | Former SDK 57, Tailwind/PostCSS, `@expo/ngrok`, `xcode>uuid` overrides | Every remaining entry in `pnpm.overrides` actively governs an installed package verified by `tests/dependency-security.test.ts` |

## Superseded SDK 57 audit inventory

For the previous SDK 57 graph, the credential-free baseline `pnpm audit --json` returned **28 advisories: 11 high, 10 moderate, 7 low, 0 critical, 0 info** across seven packages. This superseded the then-older four-family inventory. A separate `pnpm why` was captured for each affected package; the same dependency path evidence covers multiple advisory IDs against one package.

The remediated SDK 57 graph returned **3 advisories: 2 high, 1 moderate, 0 low, 0 critical, 0 info** and `pnpm audit` exited **1** at that time. This result is superseded by the current audit above. The complete before/after advisory IDs, versions, affected ranges, patched ranges and paths are retained in `docs/dependency-audit-summary.json`. Raw audit/install/check/export logs are in the task's private results folder, not the repository.

The SDK 57 audit recorded `http-cache-semantics@4.2.0` through development-only `@expo/ngrok@4.1.3 > got@11.8.6 > cacheable-request@7.0.4`. **GHSA-ch52-4w7c-c8xp was withdrawn upstream on 28 October 2026 because it was not a valid vulnerability.** It is not an active advisory and is absent from the current audit. This is an upstream withdrawal, not a remediation or local suppression.[1]

## Applied changes and consumer proof

- **Axios:** direct `1.20.0 → 1.21.1` upgrades its parent within the declared compatible major. `follow-redirects` resolves `1.16.1 → 1.16.3`, removing GHSA-mrwp-f3q8-3g9p.
- **Forge / SEC-003:** narrow `@expo/cli>node-forge` and `@expo/code-signing-certificates>node-forge` overrides resolve **1.4.0 → 1.4.3**. Both parents declare `^1.3.3`, so this remains in range. The obsolete `node-forge@1.3.3 → 1.4.0` override is removed. The current audit no longer emits any of its 21 baseline Forge advisories, including GHSA-86w9-cpqp-85rv. Tests load the actual CLI and certificate consumers, round-trip a synthetic certificate, and reject a corrupted signature. These are compatibility tests, not a substitute cryptographic implementation or an independent proof of every advisory condition.[2]
- **Expo's JavaScript configuration tools:** version-targeted overrides move `@expo/config` **57.0.9 → 57.0.11**, `@expo/config-plugins` **57.0.9 → 57.0.12**, and `@expo/metro-config` **57.0.12 → 57.0.14**. These satisfy the existing consumers' `~57.0.x` ranges. Their official releases remove `deepmerge@4.3.1` (GHSA-gcqx-w48m-w2h4, which still has no patched release) and use patched glob 14. The deepmerge finding is resolved by removing the parent edge, not by downgrading to an advisory-excluded older release.[3]
- **Glob / minimatch:** the earlier SDK 57 CLI/Fingerprint edges used parent-scoped `glob@14.0.3`; Fingerprint and TypeScript ESLint use parent-scoped `minimatch@11.0.2`. These crossed the previous child major ranges, so installed-consumer proof was required. The SDK 57 tests executed sync/async glob discovery through all five installed Expo consumers; the SDK 58 regression now verifies glob is absent both at the root and through those consumers. Fingerprint's real dotfile/negated-ignore implementation and TypeScript ESLint's real default-project matcher remain covered. The earlier official configuration parents resolved compatible glob **14.0.5** and minimatch **11.0.8**. Full lint and platform exports exercised the integrated paths. GHSA-3g3m-2fjr-6pw4 and GHSA-g3hv-75wg-m249 are absent from the recorded final audit.
- **Drizzle / SEC-028:** direct `drizzle-kit` **0.31.8 → 0.31.11**, plus the narrowly scoped dependency removal `drizzle-kit>@esbuild-kit/esm-loader: "-"`. The current compatible release still declares the deprecated loader, but its executable does not reference it and already bundles its active TypeScript registration path. The removed loader and `@esbuild-kit/core-utils` are absent from the actual clean installed graph and lockfile package records. Their old esbuild override is removed too. A regression loads a synthetic TypeScript config/schema with the actual installed Drizzle CLI, generates a PostgreSQL CREATE TABLE artifact, verifies its journal and SQL, and runs the CLI's offline `check`. No migration is applied and no database credentials are supplied. Simply installing `tsx` elsewhere is not the claimed fix.

The earlier direct `zod@4.6.7`, `expo>@ungap/structured-clone@1.4.0`, and server-only `sharp@0.35.5` seams remain unchanged and covered by the existing consumer tests. The SDK 57 remediation left React **19.2.3**, React Native **0.86.3**, and direct native resolutions unchanged at that time; the later SDK 58 update resolves React **19.3.0** and React Native **0.88.1** with aligned native modules. App identifiers, migration history, providers, Preview services and production data are untouched by this dependency remediation.

## Resolved 21 November 2026: GHSA-mrhx-c7xc-m3w5 (zod via Expo CLI)

The SDK 57 line gained compatible parents. `expo ~57.0.33` pulled `@expo/cli@57.0.34`, which no longer declared zod, removing the vulnerable transitive `zod@3.25.76` from the installed graph (`pnpm why zod` resolves only the application's direct `zod@4.6.7`). Landed as PR #14/#24 (merged). The graph later moved to **Expo SDK 58** (`expo@58.0.26`, `@expo/cli@58.1.21`, `@expo/router-server@58.0.23`, `expo-constants@58.0.16`, and `@expo/metro-runtime@58.0.17`). `tests/dependency-security.test.ts` pins those installed versions and asserts the CLI still does not declare zod.

## Resolved 2 December 2026: ws, minimatch and node-forge advisories

Five advisories were published against pinned transitive versions after the 26 November audit (`main` at `8f1f0b1` returned 3 high, 1 moderate, 1 low). All are fixed by raising existing overrides to patched releases within the same major:

| Advisory | Package | Severity | Override change |
| --- | --- | --- | --- |
| GHSA-37g9-w4hg-h9qr | ws (8.x, `@expo/cli`) | high | `ws@8.18.3: 8.21.0` → `ws@>=8.0.0 <8.23.1: 8.23.1` |
| GHSA-37g9-w4hg-h9qr | ws (7.x, React Native dev-middleware / Metro) | high | `ws@7.5.10: 7.5.11` → `ws@>=7.0.0 <7.5.14: 7.5.14` |
| GHSA-cf2h-pxjq-68xw | minimatch 11 (Fingerprint, TypeScript ESLint) | high | `11.0.2` → `11.0.10` |
| GHSA-c859-jr93-m5j4 | minimatch 11 | moderate | `11.0.2` → `11.0.10` |
| GHSA-w73w-hhm4-q25p | node-forge (`@expo/cli`, code-signing certificates) | low | `1.4.3` → `1.4.4` |

The ws overrides are now range-keyed so any older 7.x/8.x resolution is lifted, not only one exact version. `tests/dependency-security.test.ts` pins the new installed versions and still exercises the real Fingerprint, TypeScript ESLint and Forge consumers.

## Resolved 23 November 2026: decode-uri-component via query-string (Expo Router 58)

`expo-router@58.x` no longer pulls `query-string` or `decode-uri-component`; `pnpm why` and `rootRequire.resolve` find neither package. The former GHSA-vcc3-ghjq-m6fr / GHSA-qr28-fpjm-wq7f Router>query-string>decoder path is absent from the installed graph. `tests/dependency-security.test.ts` asserts both packages stay out of the tree rather than encoding the old malformed-query behavior contract.

## ESLint / SEC-030 support gate

**ESLint 9.39.5 reached end of support on August 6, 2026**, and remains the newest 9.x release. The checkout uses Expo SDK **58.1.0** and `eslint-config-expo@58.0.4`; its broad `eslint >=8.10` peer range does not establish ESLint 10 compatibility because the resolved `eslint-plugin-react@7.37.5` and `eslint-plugin-import@2.32.0` still cap support at ESLint 9. Expo has documented a `react/display-name` crash with ESLint 10. Keep ESLint **9.39.5 pinned**; do not force ESLint 10 or bypass peer checks. B25 is **partially complete**: the deprecated Drizzle chain is resolved, while B14/B25 remain open until Expo and its plugins support ESLint 10. Then validate `expo lint` and CI before closing the gate.

## Verification and promotion boundary

All checks run through **`env -i`**, with only a nonsecret toolchain allowlist and without `DATABASE_URL`, `SUPABASE_*`, `CIRCLES_*`, or other injected provider credentials. Node is **22.23.4** and pinned **pnpm 9.12.0** is first on PATH, including for nested tools. A fresh `pnpm install --lockfile-only` with that executable reproduced the existing lockfile byte-for-byte; dependency overrides exactly match `package.json`'s `pnpm.overrides`. All **37** checked direct native/framework declarations and resolutions match the base. Lifecycle permissions remain unchanged. A subsequent clean `node_modules` deletion and **`pnpm install --frozen-lockfile` passed (exit 0)**.

| Final gate                                     | Result                                                                                              |
| ---------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| `pnpm check`                                   | Exit 0; 0 TypeScript errors                                                                         |
| `pnpm lint` (`expo lint`)                      | Exit 0; 0 source errors, 0 source warnings                                                          |
| `pnpm format:check`                            | Exit 0; all 606 selected source files formatted                                                     |
| Focused dependency consumer regressions        | Exit 0; 2 files, 15 tests passed                                                                    |
| Full `pnpm run test --maxWorkers=1`            | Exit 0; 285 files passed, 2 skipped; 1,858 tests passed, 11 skipped (287 files / 1,869 tests total) |
| `pnpm build`                                   | Exit 0; API bundle generated                                                                        |
| Historical `pnpm audit --json` (SDK 57 graph)  | Exit 1; 3 advisories remained then (2 high, 1 moderate); superseded by the current zero-advisory audit above |
| Web export                                     | Exit 0; 2 web bundles and 29 static routes exported to `/tmp/deps-export-web`                       |
| iOS Metro JS-only export (`--no-bytecode`)     | Exit 0; 2,118 modules, 1 JavaScript bundle                                                          |
| Android Metro JS-only export (`--no-bytecode`) | Exit 0; 2,200 modules, 1 JavaScript bundle                                                          |

Two earlier full-suite attempts (one with two workers, one serial while other worktrees were also running suites) each failed only on ESLint-loading tests that exceeded the unchanged 5-second test timeout; those tests pass alone, and the final serial run above passed without any timeout or assertion change. `live-postgres.test.ts` (7 tests) and `email-auth-v1-server-pg17.test.ts` (4 tests); this credential-free dependency task does not claim live PostgreSQL proof. The fixture's subprocess environment is explicitly typed as `NodeJS.ProcessEnv`, preserving `NODE_ENV: "test"` without widening the type or weakening assertions. The original nested-system-pnpm option failure is not a test result for the final pinned run.

**Native bytecode remains unverified locally.** The original iOS and Android exports both exited 1 at Hermes bytecode generation: the sandbox is **aarch64**, but the installed `hermesc/linux64-bin/hermesc` is an **x86-64 static ELF**, producing `Syntax error: word unexpected`. Those environment-incompatible Hermes steps were not retried or patched. The pinned CLI's supported `--no-bytecode` path produced the successful native-platform JavaScript bundles above; that is weaker evidence, not a Hermes/native build pass. The parent must confirm native Hermes bundles in **hosted x86-64 CI after its authorized integration/push**. Exports and check commands use bounded **900-second** timeouts. No signed native build, physical device, provider, live database, deployment, push or publication proof is implied.

B14 and B25 remain unchecked in `TODO.md` because the ESLint support gate remains unresolved. The prior three-advisory finding was superseded by the current zero-advisory audit above. Owner/integration work must retain the ESLint support gate rather than describe it as resolved.

## References

[1]: https://github.com/advisories/GHSA-ch52-4w7c-c8xp "Withdrawn HTTP cache semantics advisory"
[2]: https://github.com/digitalbazaar/forge/releases/tag/v1.4.3 "Official Forge 1.4.3 release"
[3]: https://github.com/advisories/GHSA-gcqx-w48m-w2h4 "Deepmerge prototype poisoning advisory"
[4]: https://github.com/advisories/GHSA-mrhx-c7xc-m3w5 "Zod collection resource consumption advisory"
[5]: https://github.com/advisories/GHSA-vcc3-ghjq-m6fr "Decoder exponential malformed-input advisory"
[6]: https://github.com/advisories/GHSA-qr28-fpjm-wq7f "Decoder quadratic percent-run replacement advisory"

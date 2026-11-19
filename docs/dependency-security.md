# Dependency security policy

Reviewed **12 November 2026** for backlog **B14 / B25**, against base `390ac0f`. The graph uses **pnpm 9.12.0**, Node **22.23.4**, and the existing `node-linker=hoisted`. `pnpm.onlyBuiltDependencies` remains exactly `esbuild`, `sharp`, and `unrs-resolver`. No audit ignores, disabled lifecycle policy, vendor patches, decoder bridges, cryptography replacements, or native-framework updates were introduced.

## Refreshed inventory

The credential-free baseline `pnpm audit --json` returned **28 advisories: 11 high, 10 moderate, 7 low, 0 critical, 0 info** across seven packages. This supersedes the older four-family inventory. A separate `pnpm why` was captured for each affected package; the same dependency path evidence covers multiple advisory IDs against one package.

The remediated graph returns **3 advisories: 2 high, 1 moderate, 0 low, 0 critical, 0 info**. Audit still exits **1**; it is not clean. The complete before/after advisory IDs, versions, affected ranges, patched ranges and paths are retained in `docs/dependency-audit-summary.json`. Raw audit/install/check/export logs are in the task's private results folder, not the repository.

`http-cache-semantics@4.2.0` is still installed through development-only `@expo/ngrok@4.1.3 > got@11.8.6 > cacheable-request@7.0.4`. **GHSA-ch52-4w7c-c8xp was withdrawn upstream on 28 October 2026 because it was not a valid vulnerability.** It is absent from both fresh audits. This is an upstream withdrawal, not a remediation or local suppression.[1]

## Applied changes and consumer proof

- **Axios:** direct `1.20.0 → 1.21.1` upgrades its parent within the declared compatible major. `follow-redirects` resolves `1.16.1 → 1.16.3`, removing GHSA-mrwp-f3q8-3g9p.
- **Forge / SEC-003:** narrow `@expo/cli>node-forge` and `@expo/code-signing-certificates>node-forge` overrides resolve **1.4.0 → 1.4.3**. Both parents declare `^1.3.3`, so this remains in range. The obsolete `node-forge@1.3.3 → 1.4.0` override is removed. The current audit no longer emits any of its 21 baseline Forge advisories, including GHSA-86w9-cpqp-85rv. Tests load the actual CLI and certificate consumers, round-trip a synthetic certificate, and reject a corrupted signature. These are compatibility tests, not a substitute cryptographic implementation or an independent proof of every advisory condition.[2]
- **Expo's JavaScript configuration tools:** version-targeted overrides move `@expo/config` **57.0.9 → 57.0.11**, `@expo/config-plugins` **57.0.9 → 57.0.12**, and `@expo/metro-config` **57.0.12 → 57.0.14**. These satisfy the existing consumers' `~57.0.x` ranges. Their official releases remove `deepmerge@4.3.1` (GHSA-gcqx-w48m-w2h4, which still has no patched release) and use patched glob 14. The deepmerge finding is resolved by removing the parent edge, not by downgrading to an advisory-excluded older release.[3]
- **Glob / minimatch:** the remaining CLI/Fingerprint edges use parent-scoped `glob@14.0.3`; Fingerprint and TypeScript ESLint use parent-scoped `minimatch@11.0.2`. These cross the previous child major ranges, so installed-consumer proof is required. Tests execute sync/async glob discovery through all five installed Expo consumers, Fingerprint's real dotfile/negated-ignore implementation, and TypeScript ESLint's real default-project matcher. The official updated configuration parents also resolve compatible glob **14.0.5** and minimatch **11.0.8**. Full lint and platform exports exercise the integrated paths. GHSA-3g3m-2fjr-6pw4 and GHSA-g3hv-75wg-m249 are absent from the final audit.
- **Drizzle / SEC-028:** direct `drizzle-kit` **0.31.8 → 0.31.11**, plus the narrowly scoped dependency removal `drizzle-kit>@esbuild-kit/esm-loader: "-"`. The current compatible release still declares the deprecated loader, but its executable does not reference it and already bundles its active TypeScript registration path. The removed loader and `@esbuild-kit/core-utils` are absent from the actual clean installed graph and lockfile package records. Their old esbuild override is removed too. A regression loads a synthetic TypeScript config/schema with the actual installed Drizzle CLI, generates a PostgreSQL CREATE TABLE artifact, verifies its journal and SQL, and runs the CLI's offline `check`. No migration is applied and no database credentials are supplied. Simply installing `tsx` elsewhere is not the claimed fix.

The earlier direct `zod@4.6.7`, `expo>@ungap/structured-clone@1.4.0`, and server-only `sharp@0.35.5` seams remain unchanged and covered by the existing consumer tests. Direct Expo **57.0.24**, React **19.2.3**, React Native **0.86.3**, and every direct native package resolution remain unchanged. App identifiers, migration history, providers, Preview services and production data are untouched.

## Remaining advisories: exact compatibility blockers

1. **GHSA-mrhx-c7xc-m3w5 — high — transitive `zod@3.25.76`:** `expo@57.0.24 > @expo/cli@57.0.26 > zod@3.25.76`. The fixed floor is **4.6.6**, outside CLI's `^3.25.76` contract; the application already uses **4.6.7**.[4] CLI **57.0.33** now removes Zod, and was actually trial-installed. It brings `@expo/router-server@57.0.15`, whose peers require **expo-constants ^57.0.23** and **@expo/metro-runtime ^57.0.18**, while this graph fixes **57.0.19 / 57.0.16**. That candidate produced unmet-peer warnings and was rejected. The manifest explicitly preserves CLI **57.0.26** and its original Router server **57.0.10**, both compatible with the fixed native graph. Resolution needs an official CLI backport compatible with those peers, or separate authorization to update the native SDK component graph. Forcing Zod 4 or downgrading the new CLI's required server would substitute an unqualified consumer contract.
2. **GHSA-vcc3-ghjq-m6fr — moderate — `decode-uri-component@0.2.2`:** `expo-router@57.0.22 > query-string@7.1.3 > decode-uri-component@0.2.2`. Its original fix is **0.5.0**.[5]
3. **GHSA-qr28-fpjm-wq7f — high — the same decoder path:** the newer quadratic-decoding advisory also affects **0.5.0** and requires **0.5.1**.[6] The current **0.5.1** package is still `type: module` with only a default ESM JavaScript export. Query-string 7 is CommonJS, synchronously requires and calls the decoder, and declares `^0.2.2`. Neither an in-range patched decoder nor a compatible query-string 7 parent release exists. An ESM parent migration must be coordinated with the SDK-fixed Expo Router graph, or upstream must publish a compatible backport. No physically unapplied bridge, decoder substitute, blanket override or audit ignore is installed. The real malformed-query regression preserves current behavior; it is explicitly not a security fix.

The decoder advisory recommends limiting input size.[5] The application does not directly import `query-string` or the decoder; the vulnerable installed consumer is Expo Router. This task does not claim that the API's unrelated body/URL limits constrain all Router deep-link inputs. Until an approved parent/backport update is available, avoid treating untrusted bulk text as Router query data and keep development tools bound to trusted access. These operational precautions do not remove the findings or close the release security gate.

## ESLint / SEC-030 support gate

**ESLint 9.39.5 remains deprecated/end-of-life.** It is already the newest 9.x maintenance release. The newest Expo-SDK-compatible config is still **eslint-config-expo@57.0.2**; its React plugin **7.37.5** declares peers ending at `^9.7`, not ESLint 10. The current ESLint 10 line cannot be called a compatible upgrade while retaining that consumer contract. No peer constraint is silenced, lint rule disabled, or unrelated SDK 58 config substituted. `pnpm lint` continues to mean **expo lint**, with zero source warnings. B25 is therefore **partially complete**: the deprecated Drizzle chain is removed, while the unsupported ESLint major remains an explicit upstream/framework-consumer gate. Adopt ESLint 10 only when Expo's compatible config/plugin chain supports it.

## Verification and promotion boundary

All checks run through **`env -i`**, with only a nonsecret toolchain allowlist and without `DATABASE_URL`, `SUPABASE_*`, `CIRCLES_*`, or other injected provider credentials. Node is **22.23.4** and pinned **pnpm 9.12.0** is first on PATH, including for nested tools. A fresh `pnpm install --lockfile-only` with that executable reproduced the existing lockfile byte-for-byte; all **38** lockfile overrides exactly match `package.json`'s `pnpm.overrides`. All **37** checked direct native/framework declarations and resolutions match the base. Lifecycle permissions remain unchanged. A subsequent clean `node_modules` deletion and **`pnpm install --frozen-lockfile` passed (exit 0)**.

| Final gate                                     | Result                                                                                              |
| ---------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| `pnpm check`                                   | Exit 0; 0 TypeScript errors                                                                         |
| `pnpm lint` (`expo lint`)                      | Exit 0; 0 source errors, 0 source warnings                                                          |
| `pnpm format:check`                            | Exit 0; all 606 selected source files formatted                                                     |
| Focused dependency consumer regressions        | Exit 0; 2 files, 15 tests passed                                                                    |
| Full `pnpm run test --maxWorkers=1`            | Exit 0; 285 files passed, 2 skipped; 1,858 tests passed, 11 skipped (287 files / 1,869 tests total) |
| `pnpm build`                                   | Exit 0; API bundle generated                                                                        |
| `pnpm audit --json`                            | Exit 1; 3 advisories remain: 2 high, 1 moderate                                                     |
| Web export                                     | Exit 0; 2 web bundles and 29 static routes exported to `/tmp/deps-export-web`                       |
| iOS Metro JS-only export (`--no-bytecode`)     | Exit 0; 2,118 modules, 1 JavaScript bundle                                                          |
| Android Metro JS-only export (`--no-bytecode`) | Exit 0; 2,200 modules, 1 JavaScript bundle                                                          |

Two earlier full-suite attempts (one with two workers, one serial while other worktrees were also running suites) each failed only on ESLint-loading tests that exceeded the unchanged 5-second test timeout; those tests pass alone, and the final serial run above passed without any timeout or assertion change. `live-postgres.test.ts` (7 tests) and `email-auth-v1-server-pg17.test.ts` (4 tests); this credential-free dependency task does not claim live PostgreSQL proof. The fixture's subprocess environment is explicitly typed as `NodeJS.ProcessEnv`, preserving `NODE_ENV: "test"` without widening the type or weakening assertions. The original nested-system-pnpm option failure is not a test result for the final pinned run.

**Native bytecode remains unverified locally.** The original iOS and Android exports both exited 1 at Hermes bytecode generation: the sandbox is **aarch64**, but the installed `hermesc/linux64-bin/hermesc` is an **x86-64 static ELF**, producing `Syntax error: word unexpected`. Those environment-incompatible Hermes steps were not retried or patched. The pinned CLI's supported `--no-bytecode` path produced the successful native-platform JavaScript bundles above; that is weaker evidence, not a Hermes/native build pass. The parent must confirm native Hermes bundles in **hosted x86-64 CI after its authorized integration/push**. Exports and check commands use bounded **900-second** timeouts. No signed native build, physical device, provider, live database, deployment, push or publication proof is implied.

B14 and B25 remain unchecked in `TODO.md` because the three active advisory records and ESLint support gate are not resolved. Owner/integration work must retain these gates rather than describe this graph as audit-clean.

## References

[1]: https://github.com/advisories/GHSA-ch52-4w7c-c8xp "Withdrawn HTTP cache semantics advisory"
[2]: https://github.com/digitalbazaar/forge/releases/tag/v1.4.3 "Official Forge 1.4.3 release"
[3]: https://github.com/advisories/GHSA-gcqx-w48m-w2h4 "Deepmerge prototype poisoning advisory"
[4]: https://github.com/advisories/GHSA-mrhx-c7xc-m3w5 "Zod collection resource consumption advisory"
[5]: https://github.com/advisories/GHSA-vcc3-ghjq-m6fr "Decoder exponential malformed-input advisory"
[6]: https://github.com/advisories/GHSA-qr28-fpjm-wq7f "Decoder quadratic percent-run replacement advisory"

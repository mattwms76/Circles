# B14 / B25 dependency-security result — 12 November 2026

**Commit:** `a5858df54339f0ddd3f27247550d955aa289880d` on `backlog/deps`. Author and committer: **the previous platform <dev-agent@the previous platform.ai>**. Exactly one trailer: `Co-authored-by: the previous platform <dev-agent@the previous platform.ai>`. The assigned worktree is clean. No push, PR, publishing, production/provider access, migration application, or Preview restart was performed.

## Changes and backlog outcome

Committed files: `package.json`, `pnpm-lock.yaml`, `tests/dependency-security.test.ts`, `docs/dependency-security.md`, and regenerated `docs/dependency-audit-summary.json`.

- Axios **1.20.0 → 1.21.1**; its follow-redirects consumer resolves **1.16.1 → 1.16.3**.
- Drizzle Kit **0.31.8 → 0.31.11**; scoped removal `drizzle-kit>@esbuild-kit/esm-loader: "-"` removes the unused deprecated loader and core-utils chain. The obsolete child-esbuild override is removed. The actual CLI loads a synthetic TypeScript config/schema, generates SQL/journal, and checks it offline without a database connection.
- Scoped Forge consumers **1.4.0 → 1.4.3**, within their declared ranges, remove 21 baseline advisories; synthetic certificate round-trip and corrupt-signature rejection pass.
- Compatible official JavaScript config parents: `@expo/config` **57.0.9 → 57.0.11**, `@expo/config-plugins` **57.0.9 → 57.0.12**, and `@expo/metro-config` **57.0.12 → 57.0.14**. These remove deepmerge rather than disguising an unpatched finding.
- Scoped glob **14.0.3** and minimatch **11.0.2** are exercised through their actual consumers; official updated parent paths also resolve **14.0.5 / 11.0.8**. Full package-record additions/removals are in `lockfile-package-delta.json` and the committed JSON summary.
- Direct Expo **57.0.24**, React **19.2.3**, React Native **0.86.3**, and native/framework declarations/resolutions are unchanged. CLI **57.0.26** / Router server **57.0.10** preserve the compatible graph. ESLint remains **9.39.5**; it is not falsely called a supported-major migration.

**B14:** all fresh advisory families inventoried; 25 of 28 advisory records removed, compatible consumer tests added, and the exact 3-record remainder remains open without audit ignores. **B25:** real dependency fixes and removal of the deprecated Drizzle loader chain are proven; the ESLint support gate and residual advisories remain open. Both TODO items deliberately remain unchecked.

## Lockfile and toolchain proof

Every command used `env -i` with only a nonsecret toolchain allowlist. Node **22.23.4**; pinned **pnpm 9.12.0** first on PATH, including nested processes. The worktree has no credential-bearing .env file (only .env.example).

The pinned `pnpm install --lockfile-only` returned 0 and reproduced the lockfile byte-for-byte. SHA-256: `c16b04bd7c534d1be2bb15239960833fe4ef554c008bd792c4f8430d155dc861`. All **38** lockfile overrides exactly equal `package.json pnpm.overrides`; **37** checked direct native/framework declarations and resolutions match base. `node-linker=hoisted` and lifecycle permissions **esbuild / sharp / unrs-resolver** remain unchanged. A subsequent clean-node_modules frozen install with pnpm 9.12.0 returned **0**. No package.json pnpm-policy-not-read warning occurred in this pinned run.

## Audit result

| Snapshot | Critical | High | Moderate | Low | Info | Advisory records | Audit exit |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Fresh baseline | 0 | 11 | 10 | 7 | 0 | 28 | 1 |
| Final graph | 0 | 2 | 1 | 0 | 0 | 3 | 1 |

The final graph is **not audit-clean**. The complete before/after inventory includes advisory IDs, severities, affected/fixed ranges, versions, and all emitted paths in committed `docs/dependency-audit-summary.json`. `http-cache-semantics` GHSA-ch52-4w7c-c8xp is absent from both fresh audits because of upstream withdrawal, not because this task patched or suppressed it.

### Three remaining advisories and why they cannot safely be fixed now

- **GHSA-mrhx-c7xc-m3w5 — high — zod@3.25.76:** Expo CLI 57.0.26 requires Zod ^3.25.76, but the fixed floor is 4.6.6. Application Zod is already 4.6.7. Trial CLI 57.0.33 removes Zod but brings Router server 57.0.15, requiring expo-constants ^57.0.23 and @expo/metro-runtime ^57.0.18 rather than fixed 57.0.19 / 57.0.16. An official compatible backport or separately authorized native SDK graph update is required; no forced Zod 4 substitution.
- **GHSA-qr28-fpjm-wq7f — high — decode-uri-component@0.2.2:** Same Expo Router > query-string 7.1.3 > decoder 0.2.2 path. This newer high-severity advisory requires decode-uri-component >=0.5.1, which is still default-export-only ESM outside the ^0.2.2 CommonJS consumer contract. No decoder substitute, bridge, blanket override or audit suppression was applied.
- **GHSA-vcc3-ghjq-m6fr — moderate — decode-uri-component@0.2.2:** Expo Router 57.0.22 uses CommonJS query-string 7.1.3, synchronously requiring decode-uri-component ^0.2.2. The original fixed floor 0.5.0 is ESM-only and is also affected by the newer quadratic advisory. No in-range patched decoder or compatible query-string 7 parent is available. Requires an SDK-compatible parent migration or upstream CommonJS backport.

**Additional support gate:** ESLint 9.39.5 is deprecated/end-of-life. SDK-compatible eslint-config-expo 57.0.2 uses eslint-plugin-react 7.37.5, whose peer range excludes ESLint 10. The owner needs compatible upstream config/plugin support before a supported-major migration. No peers or lint rules were silenced.

## Final checks

| Check | Exit / counts |
| --- | --- |
| Pinned lockfile regeneration | 0; byte-identical |
| Lockfile policy verification | 0; 38 exact overrides, 37 checked native/framework packages unchanged |
| Clean frozen install | 0; pnpm 9.12.0 |
| `pnpm format` | 0; 606 selected source files |
| `pnpm check` | 0; 0 TypeScript errors |
| `pnpm lint` | 0; 0 source errors, 0 source warnings |
| `pnpm format:check` | 0; 606 selected source files |
| Focused dependency consumers | 0; 2 passed (2); 15 passed (15) |
| Full `pnpm run test --maxWorkers=1` | 0; 285 passed | 2 skipped (287); 1858 passed | 11 skipped (1869) |
| API `pnpm build` | 0; dist/index.js generated |
| `pnpm audit --json` | 1; expected unresolved 2 high + 1 moderate |
| Final documentation Prettier check | 0; 2 documentation files |
| Final source format recheck | 0; 606 selected source files |
| `git diff --check` | 0; no whitespace errors |

The 11 skipped tests are the existing credential-gated PostgreSQL suites: remediation11-live-postgres (7) and email-auth-v1-server-pg17 (4). They are **not proven** by this dependency task. The final full suite duration was **165.58s (transform 5.14s, setup 0ms, import 73.19s, tests 44.51s, environment 38ms)**. The fixture repair is an explicit `NodeJS.ProcessEnv` annotation preserving `NODE_ENV: "test"`; no assertion or isolation requirement was weakened. Earlier tsc and wrong-system-pnpm failures are superseded by the final runs, not represented as passes.

## Exports and limits

- **Web: PASS (0).** 2 web bundles, 29 static routes; output `/tmp/deps-export-web`.
- **iOS JS-only: PASS (0).** 2,118 modules, 1 JavaScript bundle; `expo export --platform ios --no-bytecode`; output `/tmp/deps-export-js-only-ios`.
- **Android JS-only: PASS (0).** 2,200 modules, 1 JavaScript bundle; `expo export --platform android --no-bytecode`; output `/tmp/deps-export-js-only-android`.
- **Native Hermes bytecode: ENVIRONMENT-BLOCKED, NOT PROVEN.** The original iOS/Android exports each exited 1: this host is aarch64, but hermesc is an x86-64 static ELF (SHA-256 `925ddf1bc2f17578e8af5df391c9d84dbd98441540fb43257aac3ef75c54b749`), causing `Syntax error: word unexpected`. No local Hermes retry, binary patch, or framework upgrade was attempted. JS-only Metro compilation is weaker evidence, not a signed/native/device pass.

**Parent/owner next steps:** integrate this commit, run native Hermes bundles in hosted **x86-64 CI after its authorized push**, and retain release gates for the 3 advisories plus unsupported ESLint. Native/provider/device/live-database readiness is not implied. No production reads or writes were made.

## Evidence locations

Raw audits: `audit-before.json`, `audit-after.json`; exact exits: `check-exits.tsv`, `format-write-exit.tsv`, `final-evidence-exits.tsv`, `export-exits.tsv`, `export-js-only-exits.tsv`. Toolchain/lock: `toolchain-final.log`, `lockfile-pinned.log`, `lockfile-policy.log`, hash files, and `install-frozen.log`. Checks: `check.log`, `lint.log`, `format-check.log`, `focused-final.log`, `test.log`, `build.log`. Exports: `export-web.log`, original native logs, `export-js-only-ios.log`, `export-js-only-android.log`, and `native-export-environment.log`. These raw logs, runners and earlier attempts stayed in the working sandbox and are not committed.

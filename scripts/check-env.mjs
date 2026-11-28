#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { config as configureDotenv } from "dotenv";

const moduleDirectory = path.dirname(fileURLToPath(import.meta.url));
const projectDirectory = path.resolve(moduleDirectory, "..");

/**
 * Load only the local runtime file, never overriding platform-injected values.
 * @param {string} [directory]
 * @param {Record<string, string | undefined>} [environment]
 */
export function loadLocalEnvironment(
  directory = projectDirectory,
  environment = process.env,
) {
  const envPath = path.join(directory, ".env");
  if (!fs.existsSync(envPath)) return;
  const result = configureDotenv({
    path: envPath,
    processEnv: environment,
    override: false,
  });
  if (result.error) throw new Error("Unable to read the local .env file");
}

export {
  ENVIRONMENT_CONTRACT,
  BOOT_REQUIRED,
  validateEnvironment,
  validateBootEnvironment,
  assertBootEnvironment,
} from "../server/_core/environment-contract.mjs";
import {
  ENVIRONMENT_CONTRACT,
  validateEnvironment,
} from "../server/_core/environment-contract.mjs";

function issue(name, reason) {
  return { name, reason };
}

/** Files that own the application environment contract; tests are intentionally excluded. */
export const ENV_REFERENCE_SOURCE_FILES = Object.freeze([
  "app.config.ts",
  "constants/oauth.ts",
  "drizzle.config.ts",
  "scripts/load-env.js",
  "scripts/preview-api-proxy.cjs",
  "server/db.ts",
  "server/platform-settings.ts",
  "server/private-media-store.ts",
  "server/social-service.ts",
  "server/storage.ts",
  "server/turn-config.ts",
  "server/_core/cookies.ts",
  "server/_core/cors.ts",
  "server/_core/frontend-origins.ts",
  "server/_core/env.ts",
  "server/_core/email-auth.ts",
  "server/_core/email-auth-provider.ts",
  "server/_core/email-auth-input.ts",
  "server/_core/email-auth-errors.ts",
  "server/_core/email-auth-types.ts",
  "server/_core/index.ts",
  "server/_core/notification.ts",
  "server/_core/oauth.ts",
  "server/_core/postgres-config.mjs",
  "server/_core/runtimeSecurity.ts",
]);

/**
 * Extract direct process.env access plus literal-name dynamic access. Some
 * helpers accept an injected `environment` for testability but default it to
 * process.env, so that explicit source-level access is part of the same
 * runtime contract.
 */
export function extractEnvironmentNames(sourceText) {
  const names = new Set();
  const direct = /\b(?:process\.env|env|environment)\.([A-Z][A-Z0-9_]*)\b/g;
  const literalBracket =
    /\b(?:process\.env|env|environment)\[\s*["']([A-Z][A-Z0-9_]*)["']\s*\]/g;
  let match;

  while ((match = direct.exec(sourceText))) names.add(match[1]);
  while ((match = literalBracket.exec(sourceText))) names.add(match[1]);

  // The source has a dynamic process.env[name] or injected environment[name]
  // access. Its allowed literal key set is declared beside it (typed union,
  // array, or mapping), so include those uppercase environment literals.
  if (
    /\b(?:process\.env|environment)\[\s*[A-Za-z_$][A-Za-z0-9_$]*\s*\]/.test(
      sourceText,
    )
  ) {
    const environmentLiteral = /["']([A-Z][A-Z0-9_]*_[A-Z0-9_]+)["']/g;
    while ((match = environmentLiteral.exec(sourceText))) names.add(match[1]);
  }

  return names;
}

export function parseEnvTemplateKeys(templateText) {
  const keys = new Set();
  for (const line of templateText.split(/\r?\n/)) {
    const match = /^\s*([A-Z][A-Z0-9_]*)\s*=/.exec(line);
    if (match) keys.add(match[1]);
  }
  return keys;
}

export function readEnvironmentReferenceSources(cwd = projectDirectory) {
  return ENV_REFERENCE_SOURCE_FILES.map((relativePath) => ({
    relativePath,
    text: fs.readFileSync(path.join(cwd, relativePath), "utf8"),
  }));
}

/**
 * Ensures the template documents every real process.env consumer, including dynamic origin names,
 * and rejects undocumented template settings. Errors contain variable names only.
 */
export function validateTemplateCoverage({
  templateText,
  sourceTexts,
  contract = ENVIRONMENT_CONTRACT,
}) {
  const templateKeys = parseEnvTemplateKeys(templateText);
  const referenced = new Set();
  for (const sourceText of sourceTexts) {
    for (const name of extractEnvironmentNames(sourceText))
      referenced.add(name);
  }

  const errors = [];
  const contractNames = new Set(contract.sourceNames);
  const platformManaged = new Set(contract.platformManaged);
  const expectedTemplateKeys = new Set(contract.templateKeys);

  for (const name of [...referenced].sort()) {
    if (!platformManaged.has(name) && !contractNames.has(name)) {
      errors.push(
        issue(
          name,
          "is referenced in source but missing from ENVIRONMENT_CONTRACT",
        ),
      );
    }
  }
  for (const name of [...contractNames].sort()) {
    if (!referenced.has(name)) {
      errors.push(
        issue(
          name,
          "is in ENVIRONMENT_CONTRACT but no longer referenced in source",
        ),
      );
    }
  }
  for (const name of [...expectedTemplateKeys].sort()) {
    if (!templateKeys.has(name)) {
      errors.push(
        issue(
          name,
          "is documented by the contract but missing from .env.example",
        ),
      );
    }
  }
  for (const name of [...templateKeys].sort()) {
    if (!expectedTemplateKeys.has(name)) {
      errors.push(
        issue(
          name,
          "exists in .env.example but is not in ENVIRONMENT_CONTRACT",
        ),
      );
    }
  }

  return { ok: errors.length === 0, errors, referenced, templateKeys };
}

function printIssues(issues) {
  for (const { name, reason } of issues) {
    // Do not print values: environment values may contain credentials.
    console.error(`${name}: ${reason}`);
  }
}

function usage() {
  console.log(
    "Usage: node scripts/check-env.mjs --mode runtime|ci|boot|template",
  );
}

function runCli() {
  let args = process.argv.slice(2);
  // `pnpm run` may preserve a leading delimiter; accept it without requiring callers to use one.
  if (args[0] === "--") args = args.slice(1);
  if (args.includes("--help") || args.includes("-h")) {
    usage();
    return 0;
  }

  const modeIndex = args.indexOf("--mode");
  const mode = args[0] === "--template" ? "template" : args[modeIndex + 1];
  const hasTemplateShorthand = args.length === 1 && args[0] === "--template";
  const hasExplicitMode = args.length === 2 && modeIndex === 0 && Boolean(mode);
  if (!hasTemplateShorthand && !hasExplicitMode) {
    usage();
    return 2;
  }

  if (mode === "template") {
    const templateText = fs.readFileSync(
      path.join(projectDirectory, ".env.example"),
      "utf8",
    );
    const result = validateTemplateCoverage({
      templateText,
      sourceTexts: readEnvironmentReferenceSources(projectDirectory).map(
        ({ text }) => text,
      ),
    });
    if (!result.ok) {
      printIssues(result.errors);
      return 1;
    }
    console.log("environment template coverage passed");
    return 0;
  }

  try {
    if (mode === "runtime") loadLocalEnvironment();
    const result = validateEnvironment(process.env, mode);
    if (!result.ok) {
      printIssues(result.errors);
      return 1;
    }
    printIssues(result.warnings);
    console.log(`environment validation passed (${mode})`);
    return 0;
  } catch (error) {
    console.error(
      error instanceof Error ? error.message : "environment validation failed",
    );
    return 2;
  }
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  process.exitCode = runCli();
}

import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { describe, expect, it } from "vitest";
import {
  ENVIRONMENT_CONTRACT,
  extractEnvironmentNames,
  loadLocalEnvironment,
  readEnvironmentReferenceSources,
  validateEnvironment,
  validateTemplateCoverage,
} from "../scripts/check-env.mjs";

const projectRoot = path.resolve(import.meta.dirname, "..");

function canonicalRuntimeEnvironment(): Record<string, string> {
  return {
    CIRCLES_APP_ID: "test-project-id",
    CIRCLES_EMAIL_AUTH_ENABLED: "true",
    CIRCLES_SESSION_SECRET: "x".repeat(32),
    SUPABASE_AUTH_URL: "https://vvclcsqletcxzoaayqzq.supabase.co",
    SUPABASE_AUTH_PUBLISHABLE_KEY: "sb_publishable_synthetic_test_key",
    SUPABASE_DATABASE_URL:
      "postgresql://postgres.vvclcsqletcxzoaayqzq:synthetic-password@aws-0-eu-west-1.pooler.supabase.com:5432/postgres",
    DATABASE_URL: "mysql://local.example.test/circles",
    CIRCLES_STORAGE_URL: "https://storage.example.test",
    CIRCLES_STORAGE_SECRET: "test-only-key",
    EXPO_PUBLIC_API_BASE_URL: "http://localhost:3000",
  };
}

describe("environment configuration contract", () => {
  it("loads the local runtime file without overriding injected values", () => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), "circles-env-"));
    try {
      fs.writeFileSync(
        path.join(directory, ".env"),
        "CIRCLES_APP_ID=file-project\nEXPO_PUBLIC_API_BASE_URL=http://localhost:3000\n",
      );
      const target: Record<string, string> = {
        CIRCLES_APP_ID: "injected-project",
      };
      loadLocalEnvironment(directory, target);
      expect(target).toEqual({
        CIRCLES_APP_ID: "injected-project",
        EXPO_PUBLIC_API_BASE_URL: "http://localhost:3000",
      });
    } finally {
      fs.rmSync(directory, { recursive: true, force: true });
    }
  });

  it("does not require a local runtime file in a platform-managed environment", () => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), "circles-env-"));
    try {
      const target = {};
      expect(() => loadLocalEnvironment(directory, target)).not.toThrow();
      expect(target).toEqual({});
    } finally {
      fs.rmSync(directory, { recursive: true, force: true });
    }
  });

  it("allows CI validation with no production credentials or database", () => {
    const result = validateEnvironment({}, "ci");
    expect(result).toMatchObject({ ok: true, errors: [] });
  });

  it("classifies storage deletion authority as an optional server-only secret", () => {
    const name = "CIRCLES_STORAGE_OPERATOR_KEY";
    expect(ENVIRONMENT_CONTRACT.runtime.optionalServerSecrets).toContain(name);
    expect(ENVIRONMENT_CONTRACT.runtime.required).not.toContain(name);
    expect(name).not.toMatch(/^(?:EXPO_PUBLIC_|VITE_)/);
    expect(validateEnvironment({}, "ci").ok).toBe(true);
    const secret = "synthetic-owner-issued-config-plane-secret";
    const result = validateEnvironment({ [name]: secret }, "ci");
    expect(result.ok).toBe(true);
    expect(JSON.stringify(result)).not.toContain(secret);
  });

  it("requires canonical runtime variables and never includes supplied values in errors", () => {
    const result = validateEnvironment(
      { CIRCLES_SESSION_SECRET: "value-that-must-not-be-logged" },
      "runtime",
    );

    expect(result.ok).toBe(false);
    expect(result.errors.map((entry) => entry.name)).toContain(
      "CIRCLES_APP_ID",
    );
    expect(result.errors.map((entry) => entry.name)).toContain(
      "CIRCLES_SESSION_SECRET",
    );
    expect(JSON.stringify(result.errors)).not.toContain(
      "value-that-must-not-be-logged",
    );
  });

  it("accepts the complete canonical OAuth, Supabase, and media runtime contract", () => {
    const result = validateEnvironment(
      canonicalRuntimeEnvironment(),
      "runtime",
    );
    expect(result).toMatchObject({ ok: true, errors: [] });
  });

  it("accepts a valid Supabase email-auth runtime without legacy OAuth URLs", () => {
    const environment = canonicalRuntimeEnvironment();
    environment.CIRCLES_EMAIL_AUTH_ENABLED = "true";
    environment.SUPABASE_AUTH_URL = "https://abcdefghijklmnopqrst.supabase.co";
    environment.SUPABASE_AUTH_PUBLISHABLE_KEY =
      "sb_publishable_synthetic_email_auth_fixture";

    expect(validateEnvironment(environment, "runtime")).toMatchObject({
      ok: true,
      errors: [],
    });
  });

  it("rejects a production runtime with email authentication disabled", () => {
    const environment = {
      ...canonicalRuntimeEnvironment(),
      CIRCLES_EMAIL_AUTH_ENABLED: "false",
      NODE_ENV: "production",
    };
    const result = validateEnvironment(environment, "runtime");

    expect(result.ok).toBe(false);
    expect(result.errors).toContainEqual({
      name: "CIRCLES_EMAIL_AUTH_ENABLED",
      reason: "must be true in production",
    });
  });

  it("rejects a noncanonical Supabase project URL", () => {
    const environment = canonicalRuntimeEnvironment();
    environment.SUPABASE_AUTH_URL = "https://supabase.com";
    const result = validateEnvironment(environment, "runtime");

    expect(result.ok).toBe(false);
    expect(result.errors).toContainEqual(
      expect.objectContaining({ name: "SUPABASE_AUTH_URL" }),
    );
  });

  it("requires valid Supabase values when email authentication is enabled", () => {
    const environment = canonicalRuntimeEnvironment();
    delete environment.SUPABASE_AUTH_URL;
    delete environment.SUPABASE_AUTH_PUBLISHABLE_KEY;

    const result = validateEnvironment(environment, "runtime");
    expect(result.ok).toBe(false);
    expect(result.errors.map((entry) => entry.name)).toEqual(
      expect.arrayContaining([
        "SUPABASE_AUTH_URL",
        "SUPABASE_AUTH_PUBLISHABLE_KEY",
      ]),
    );
  });

  it("requires server-only Supabase PostgreSQL and rejects DATABASE_URL as a runtime substitute", () => {
    const environment = canonicalRuntimeEnvironment();
    delete environment.SUPABASE_DATABASE_URL;
    const result = validateEnvironment(environment, "runtime");
    expect(result.ok).toBe(false);
    expect(result.errors).toContainEqual(
      expect.objectContaining({ name: "SUPABASE_DATABASE_URL" }),
    );
  });

  it("only accepts a MySQL URL when the optional managed source is retained", () => {
    const secret =
      "postgresql://private-secret-must-not-appear@example.test/postgres";
    const result = validateEnvironment(
      { ...canonicalRuntimeEnvironment(), DATABASE_URL: secret },
      "runtime",
    );
    expect(result.ok).toBe(false);
    expect(result.errors).toContainEqual(
      expect.objectContaining({ name: "DATABASE_URL" }),
    );
    expect(JSON.stringify(result.errors)).not.toContain(secret);
  });

  it("rejects credential-bearing browser-safe endpoints without echoing values", () => {
    const result = validateEnvironment(
      { EXPO_PUBLIC_API_BASE_URL: "https://user:password@example.test" },
      "ci",
    );
    expect(result.ok).toBe(false);
    expect(result.errors).toEqual([
      expect.objectContaining({ name: "EXPO_PUBLIC_API_BASE_URL" }),
    ]);
    expect(JSON.stringify(result.errors)).not.toContain("password");
  });

  it("extracts literal names used through a dynamic origin parameter", () => {
    const names = extractEnvironmentNames(`
      function readOrigin(name: "EXPO_PACKAGER_PROXY_URL" | "EXPO_WEB_PREVIEW_URL") {
        return process.env[name];
      }
    `);
    expect([...names].sort()).toEqual([
      "EXPO_PACKAGER_PROXY_URL",
      "EXPO_WEB_PREVIEW_URL",
    ]);
  });

  it("keeps the checked-in template synchronized with all owned process.env consumers", () => {
    const result = validateTemplateCoverage({
      templateText: fs.readFileSync(
        path.join(projectRoot, ".env.example"),
        "utf8",
      ),
      sourceTexts: readEnvironmentReferenceSources(projectRoot).map(
        ({ text }) => text,
      ),
    });

    expect(
      result.ok,
      result.errors.map((entry) => `${entry.name}: ${entry.reason}`).join("\n"),
    ).toBe(true);
    expect(new Set(ENVIRONMENT_CONTRACT.templateKeys)).toEqual(
      result.templateKeys,
    );
  });
  it.each([
    ["https://links.example.test", true],
    ["http://localhost:8081", true],
    ["https://links.example.test/", false],
    ["https://links.example.test/path", false],
    ["https://links.example.test?redirect=private", false],
    ["https://links.example.test#fragment", false],
    ["https://user:private@links.example.test", false],
    [" https://links.example.test", false],
    ["https://LINKS.example.test", false],
    ["javascript:private", false],
  ])("validates optional exact email redirect origin %s", (value, expected) => {
    const result = validateEnvironment(
      { CIRCLES_EMAIL_REDIRECT_ORIGIN: String(value) },
      "ci",
    );
    expect(result.ok).toBe(expected);
    expect(JSON.stringify(result.errors)).not.toContain(String(value));
    if (!expected)
      expect(result.errors).toContainEqual(
        expect.objectContaining({ name: "CIRCLES_EMAIL_REDIRECT_ORIGIN" }),
      );
  });
});

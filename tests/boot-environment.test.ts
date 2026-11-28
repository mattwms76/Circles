import { describe, expect, it } from "vitest";
import {
  assertBootEnvironment,
  BOOT_REQUIRED,
  validateBootEnvironment,
} from "../server/_core/environment-contract.mjs";
import { validateEnvironment } from "../scripts/check-env.mjs";

// The same synthetic, non-secret environment the container-validation workflow boots with.
const containerValidationEnv = {
  NODE_ENV: "production",
  CIRCLES_SESSION_SECRET: "a".repeat(64),
  CIRCLES_APP_ID: "synthetic-container-validation",
  CIRCLES_EMAIL_AUTH_ENABLED: "true",
  SUPABASE_AUTH_URL: "https://vvclcsqletcxzoaayqzq.supabase.co",
  SUPABASE_AUTH_PUBLISHABLE_KEY: "sb_publishable_synthetic_container",
  SUPABASE_DATABASE_URL: "synthetic-invalid-dsn",
};

describe("boot environment gate", () => {
  it("refuses a production boot with no configuration, naming variables without values", () => {
    expect(() => assertBootEnvironment({ NODE_ENV: "production" })).toThrow(
      /CIRCLES_APP_ID.*CIRCLES_SESSION_SECRET/,
    );
    const result = validateBootEnvironment({ NODE_ENV: "production" });
    expect(result.errors.map((e) => e.name).sort()).toEqual(
      [...BOOT_REQUIRED].sort(),
    );
  });

  it.each(BOOT_REQUIRED)("refuses production boot without %s", (name) => {
    const env: Record<string, string | undefined> = {
      ...containerValidationEnv,
    };
    delete env[name];
    expect(() => assertBootEnvironment(env)).toThrow(name);
  });

  it("boots the container-validation environment (no storage/TURN; readiness reports those)", () => {
    expect(validateBootEnvironment(containerValidationEnv)).toMatchObject({
      ok: true,
    });
    expect(BOOT_REQUIRED.some((n) => n.startsWith("CIRCLES_STORAGE_"))).toBe(
      false,
    );
    expect(BOOT_REQUIRED).not.toContain("TURN_SHARED_SECRET");
  });

  it("refuses unsafe shapes in production and never leaks values", () => {
    const secret = "short-secret-value";
    let message = "";
    try {
      assertBootEnvironment({
        ...containerValidationEnv,
        CIRCLES_SESSION_SECRET: secret,
        DATABASE_URL: "mysql://u:p@h/db",
        TURN_SHARED_SECRET: "tiny",
      });
    } catch (error) {
      message = (error as Error).message;
      expect((error as Error).name).toBe("BootEnvironmentError");
    }
    expect(message).toContain("CIRCLES_SESSION_SECRET");
    expect(message).toContain("DATABASE_URL");
    expect(message).toContain("TURN_SHARED_SECRET");
    expect(message).not.toContain(secret);
    expect(message).not.toContain("mysql://");
  });

  it("does not enforce in development or test", () => {
    expect(() =>
      assertBootEnvironment({ NODE_ENV: "development" }),
    ).not.toThrow();
    expect(() => assertBootEnvironment({ NODE_ENV: "test" })).not.toThrow();
    expect(() => assertBootEnvironment({})).not.toThrow();
  });

  it("the CLI script reuses the server contract", () => {
    expect(validateEnvironment({ NODE_ENV: "production" }, "boot").ok).toBe(
      false,
    );
    expect(validateEnvironment(containerValidationEnv, "boot").ok).toBe(true);
  });
});

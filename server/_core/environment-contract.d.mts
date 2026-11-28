type Env = Record<string, string | undefined>;
export type EnvironmentIssue = { name: string; reason: string };
export type EnvironmentValidation = {
  ok: boolean;
  errors: EnvironmentIssue[];
  warnings: EnvironmentIssue[];
};

export const ENVIRONMENT_CONTRACT: {
  readonly runtime: {
    readonly required: readonly string[];
    readonly trustedFrontendOrigins: readonly string[];
    readonly productionLive: readonly string[];
    readonly optionalServerSecrets: readonly string[];
  };
  readonly platformManaged: readonly string[];
  readonly sourceNames: readonly string[];
  readonly templateKeys: readonly string[];
};
export const BOOT_REQUIRED: readonly string[];
export function validateEnvironment(
  env?: Env,
  mode?: "runtime" | "ci" | "boot",
): EnvironmentValidation;
export function validateBootEnvironment(env?: Env): EnvironmentValidation;
export function assertBootEnvironment(env?: Env): void;

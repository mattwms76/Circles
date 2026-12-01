import { X509Certificate } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { checkServerIdentity } from "node:tls";

export const PRIVATE_SCHEMA = "circles_app";
export const RUNTIME_ROLE = "circles_app_runtime";
/**
 * Current source retains this privileged Supabase connection principal during
 * the protected cutover. It is deliberately explicit so it is not mistaken
 * for the prepared bootstrap principal below.
 */
export const CURRENT_CONNECTION_PRINCIPAL = "postgres";
/** Prepared only: activation requires owner-provisioned provider access and a reviewed DSN change. */
export const PROPOSED_RUNTIME_BOOTSTRAP_PRINCIPAL = "circles_app_bootstrap";
export const POSTGRES_CONNECTION_TIMEOUT_MS = 5_000;
export const POSTGRES_QUERY_TIMEOUT_MS = 8_000;
export const POSTGRES_STATEMENT_TIMEOUT_MS = 8_000;
export const POSTGRES_IDLE_TRANSACTION_TIMEOUT_MS = 10_000;

const DEFAULT_PROJECT_REF = "vvclcsqletcxzoaayqzq";
const DATABASE_NAME = "postgres";
const DEFAULT_SESSION_POOLER_HOST = "aws-0-eu-west-1.pooler.supabase.com";
const PROJECT_REF_PATTERN = /^[a-z0-9]{20}$/;
const POOLER_HOST_PATTERN = /^aws-\d+-[a-z0-9-]+\.pooler\.supabase\.com$/;
const LEGACY_LOGIN_ROLE = CURRENT_CONNECTION_PRINCIPAL;
const DEDICATED_APP_LOGIN_ROLE = "circles_app_login";
const SUPABASE_ROOT_CA_SHA256 =
  "807025ad50d4ed219d2c9c7d299c004f824eb00cf7f65afef607d07b72e6cafa";
const SUPABASE_CA_RELATIVE_PATH = "server/certificates/supabase-root-2021.crt";

function configurationError(message) {
  return new Error(message);
}

function decodeComponent(value, message) {
  try {
    return decodeURIComponent(value);
  } catch {
    throw configurationError(message);
  }
}

/**
 * Returns only an explicit, certificate-verified node-postgres config for the
 * authorized Circles Supabase project. The source URL is never returned or
 * logged, and known direct URLs are converted in memory to the verified IPv4
 * session pooler endpoint.
 */
export function getPostgresConnectionOptions(
  env = process.env,
  projectRoot = process.cwd(),
) {
  const suppliedUrl = env.SUPABASE_DATABASE_URL;
  if (typeof suppliedUrl !== "string" || suppliedUrl.length === 0) {
    throw configurationError(
      "SUPABASE_DATABASE_URL is required for PostgreSQL",
    );
  }

  let parsed;
  try {
    parsed = new URL(suppliedUrl);
  } catch {
    throw configurationError(
      "SUPABASE_DATABASE_URL is not a valid PostgreSQL URL",
    );
  }

  if (parsed.protocol !== "postgres:" && parsed.protocol !== "postgresql:") {
    throw configurationError("SUPABASE_DATABASE_URL must use a PostgreSQL URL");
  }
  if (
    parsed.pathname !== `/${DATABASE_NAME}` ||
    (parsed.port && parsed.port !== "5432")
  ) {
    throw configurationError(
      "SUPABASE_DATABASE_URL targets an unexpected database",
    );
  }

  const sourceHost = parsed.hostname.toLowerCase();
  const sourceUser = decodeComponent(
    parsed.username,
    "SUPABASE_DATABASE_URL has an invalid username",
  );
  const directRef = /^db\.([a-z0-9]{20})\.supabase\.co$/.exec(sourceHost)?.[1];
  const isKnownSessionPooler = POOLER_HOST_PATTERN.test(sourceHost);
  if (!directRef && !isKnownSessionPooler) {
    throw configurationError(
      "SUPABASE_DATABASE_URL targets an unexpected host",
    );
  }
  const projectRef = directRef ?? sourceUser.split(".").at(-1);
  if (!directRef && !PROJECT_REF_PATTERN.test(projectRef ?? "")) {
    throw configurationError(
      "SUPABASE_DATABASE_URL targets an unexpected database user",
    );
  }
  if (!projectRef || !PROJECT_REF_PATTERN.test(projectRef)) {
    throw configurationError(
      "SUPABASE_DATABASE_URL targets an unexpected host",
    );
  }
  const configuredPooler =
    typeof env.SUPABASE_POOLER_HOST === "string"
      ? env.SUPABASE_POOLER_HOST.trim().toLowerCase()
      : "";
  const sessionPoolerHost = isKnownSessionPooler
    ? sourceHost
    : configuredPooler ||
      (projectRef === DEFAULT_PROJECT_REF ? DEFAULT_SESSION_POOLER_HOST : "");
  if (!POOLER_HOST_PATTERN.test(sessionPoolerHost)) {
    throw configurationError(
      "SUPABASE_DATABASE_URL targets an unexpected host",
    );
  }

  const isLegacySuperuser =
    sourceUser === LEGACY_LOGIN_ROLE ||
    (isKnownSessionPooler &&
      sourceUser === `${LEGACY_LOGIN_ROLE}.${projectRef}`);
  if (env.NODE_ENV === "production" && isLegacySuperuser) {
    throw configurationError(
      "SUPABASE_DATABASE_URL must use the circles_app_login role in production, not the postgres superuser",
    );
  }

  // Retain only the exact legacy principal during credential cutover and the
  // separately provisioned dedicated app principal. Query options are ignored:
  // the returned config pins host, port, database, CA, and TLS server name.
  const allowedPoolerUsers = new Set([
    `${LEGACY_LOGIN_ROLE}.${projectRef}`,
    `${DEDICATED_APP_LOGIN_ROLE}.${projectRef}`,
  ]);
  const sessionPoolerUser = directRef
    ? allowedPoolerUsers.has(`${sourceUser}.${projectRef}`)
      ? `${sourceUser}.${projectRef}`
      : undefined
    : allowedPoolerUsers.has(sourceUser)
      ? sourceUser
      : undefined;
  if (!sessionPoolerUser) {
    throw configurationError(
      "SUPABASE_DATABASE_URL targets an unexpected database user",
    );
  }

  const password = decodeComponent(
    parsed.password,
    "SUPABASE_DATABASE_URL has an invalid password",
  );
  if (password.length === 0) {
    throw configurationError("SUPABASE_DATABASE_URL requires a password");
  }

  let ca;
  try {
    ca = readFileSync(resolve(projectRoot, SUPABASE_CA_RELATIVE_PATH), "utf8");
  } catch {
    throw configurationError("Unable to load the Supabase TLS certificate");
  }
  let caFingerprint;
  try {
    caFingerprint = new X509Certificate(ca).fingerprint256
      .replaceAll(":", "")
      .toLowerCase();
  } catch {
    throw configurationError("Supabase TLS certificate verification failed");
  }
  if (caFingerprint !== SUPABASE_ROOT_CA_SHA256) {
    throw configurationError("Supabase TLS certificate verification failed");
  }

  return {
    host: sessionPoolerHost,
    port: 5432,
    database: DATABASE_NAME,
    user: sessionPoolerUser,
    password,
    // These limits apply before application code sees a client, including
    // readiness and the role-initialization query. They are intentionally
    // finite because the server must fail closed rather than strand handlers.
    connectionTimeoutMillis: POSTGRES_CONNECTION_TIMEOUT_MS,
    query_timeout: POSTGRES_QUERY_TIMEOUT_MS,
    statement_timeout: POSTGRES_STATEMENT_TIMEOUT_MS,
    lock_timeout: POSTGRES_STATEMENT_TIMEOUT_MS,
    idle_in_transaction_session_timeout: POSTGRES_IDLE_TRANSACTION_TIMEOUT_MS,
    max: 10,
    idleTimeoutMillis: 30_000,
    ssl: {
      ca,
      rejectUnauthorized: true,
      servername: sessionPoolerHost,
      checkServerIdentity(host, certificate) {
        if (host !== sessionPoolerHost) {
          return configurationError(
            "Supabase TLS hostname verification failed",
          );
        }
        return checkServerIdentity(sessionPoolerHost, certificate);
      },
    },
  };
}

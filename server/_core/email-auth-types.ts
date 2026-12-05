import {
  EMAIL_AUTH_MAX_PASSWORD_LENGTH,
  EMAIL_AUTH_MAX_EMAIL_LENGTH,
  type EmailAuthClientKind,
} from "../../shared/email-auth-contract";
import type { Request } from "express";

import { type EmailIdentityStore } from "./email-identity";

import { type EmailAuthAdmission } from "./email-auth-throttle";

/**
 * Historical project origin kept for tests and operator docs. Runtime acceptance
 * is any exact `https://<project-ref>.supabase.co` origin, not this one value.
 */
export const SUPABASE_AUTH_URL = "https://vvclcsqletcxzoaayqzq.supabase.co";

export const SUPABASE_PROJECT_ORIGIN = /^https:\/\/[a-z0-9]{20}\.supabase\.co$/;

export const EMAIL_AUTH_TIMEOUT_MS = 8_000;

export const EMAIL_AUTH_SETTINGS_CACHE_TTL_MS = 30_000;

export const MAX_EMAIL_LENGTH = EMAIL_AUTH_MAX_EMAIL_LENGTH;

export const MAX_PASSWORD_LENGTH = EMAIL_AUTH_MAX_PASSWORD_LENGTH;

export const MAX_PROVIDER_RESPONSE_BYTES = 64 * 1_024;

// Reset access tokens plus two bounded passwords fit within the small parser.
export const MAX_EMAIL_AUTH_BODY_BYTES = 12 * 1_024;

export const EMAIL_AUTH_JSON_BODY_LIMIT = "12kb";

export type EmailClient = EmailAuthClientKind;

export type FetchImplementation = (
  input: RequestInfo | URL,
  init?: RequestInit,
) => Promise<Response>;

export type ProviderTokenResponse = {
  access_token?: unknown;
};

export type ProviderUserResponse = {
  id?: unknown;
  email?: unknown;
  email_confirmed_at?: unknown;
  user_metadata?: unknown;
  identities?: unknown;
};

export type ProviderSettingsResponse = {
  external?: { email?: unknown };
};

export type EmailAuthConfig = {
  authUrl: string;
  publishableKey: string;
};

export type AuthenticatedActor = {
  id: number;
  openId: string;
  name: string | null;
  isCron?: boolean;
};

export type EmailAuthSdk = {
  beginAuthentication?(): Promise<string | undefined>;
  authenticateRequest(request: Request): Promise<AuthenticatedActor>;
  createSessionToken(
    openId: string,
    options?: {
      expiresInMs?: number;
      name?: string;
      userId?: number;
      authenticatedAt?: number;
      authOrder?: string;
    },
  ): Promise<string>;
  revokeAllSessions(openId: string): Promise<void>;
};

export type EmailAuthIdentityStore = Pick<
  EmailIdentityStore,
  | "isReady"
  | "resolveForSignIn"
  | "linkToExistingUser"
  | "findLinkedUserBySubject"
  | "listSubjectsForUser"
>;

export type EmailAuthStatusDependencies = {
  fetchImpl?: FetchImplementation;
  identityStore?: EmailAuthIdentityStore;
  now?: () => number;
  environment?: NodeJS.ProcessEnv;
  signal?: AbortSignal;
};

export type EmailAuthRouteDependencies = EmailAuthStatusDependencies & {
  sdkServer?: EmailAuthSdk;
  throttle?: EmailAuthAdmission;
  assertRegistrationsOpen?: () => Promise<void>;
};

export type ProviderAvailabilityCache = {
  checkedAt: number;
  available: boolean;
};

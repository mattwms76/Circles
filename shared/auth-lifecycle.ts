export const GOOGLE_AUTH_ROUTES = {
  status: "/api/auth/google/status",
  start: "/api/auth/google/start",
  authorize: "/api/auth/google/authorize",
  callback: "/api/auth/google/callback",
  redeem: "/api/auth/google/redeem",
} as const;
export const GOOGLE_AUTH_RETURN_PATH = "/oauth/google";
export const GOOGLE_NATIVE_RETURN_URI = "circles://oauth/google";
export const GOOGLE_FLOW_TTL_MS = 5 * 60_000;
export const AUTH_CAPABILITY_PATTERN = /^[A-Za-z0-9_-]{43}$/;
export type GoogleAuthPurpose = "sign_in" | "link" | "delete";
export type GoogleAuthAvailability = {
  enabled: boolean;
  ready: boolean;
  protocol: "google_oidc";
  reason: "disabled" | "configuration" | "schema" | null;
};
export type GoogleAuthStart = {
  client: "web" | "native";
  purpose: GoogleAuthPurpose;
};
export type GoogleAuthStartResult = {
  authorizationUrl: string;
  /** Server-configured browser ingress origin; it may differ from the native API origin. */
  authorizationOrigin: string;
  deviceSecret?: string;
};
export type GoogleAuthRedeemResult =
  | { purpose: "sign_in"; sessionToken: string; userId: number }
  | { purpose: "link"; linked: true }
  | { purpose: "delete"; deletionProof: string };
export type ProviderErasureProgress = {
  localDeleted: true;
  upstream: "pending" | "complete" | "unavailable";
  retryAvailable: boolean;
  retryAfterSeconds: number | null;
};
/** Capture this capability in the initiating actor boundary BEFORE logout. It is NOT account authority. */
export type ProviderErasureReceipt = ProviderErasureProgress & {
  receipt: string;
};
export type AgeVerificationProgress = {
  state: "none" | "pending" | "verified" | "rejected";
  method: string | null;
  retryAvailable: boolean;
  retryAfterSeconds: number | null;
};

export type GoogleAccountStatus = {
  availability: GoogleAuthAvailability;
  linked: boolean | null;
  erasureCapability: "unavailable";
};

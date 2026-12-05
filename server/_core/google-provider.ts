import { createHash, createHmac } from "node:crypto";
import {
  createRemoteJWKSet,
  jwtVerify,
  type JWTVerifyGetKey,
  type JWTPayload,
} from "jose";
import { GOOGLE_AUTH_ROUTES } from "../../shared/auth-lifecycle";
import { ENV } from "./env";

export const GOOGLE_ISSUER = "https://accounts.google.com";
export type VerifiedGoogleIdentity = {
  issuer: typeof GOOGLE_ISSUER;
  subject: string;
  email: string;
  name: string | null;
};
export type GoogleProviderConfig = {
  clientId: string;
  clientSecret: string;
  callbackUri: string;
  frontendOrigin: string;
};
export function configuredGoogleProvider(
  environment: NodeJS.ProcessEnv = process.env,
): GoogleProviderConfig | null {
  if (environment.CIRCLES_GOOGLE_AUTH_ENABLED !== "true") return null;
  const clientId = environment.CIRCLES_GOOGLE_CLIENT_ID?.trim();
  const clientSecret = environment.CIRCLES_GOOGLE_CLIENT_SECRET?.trim();
  const callbackUri = environment.CIRCLES_GOOGLE_CALLBACK_URI;
  const frontend = environment.CIRCLES_GOOGLE_FRONTEND_ORIGIN;
  if (
    !clientId ||
    !clientSecret ||
    clientId.length > 256 ||
    clientSecret.length > 512 ||
    !callbackUri ||
    !frontend
  )
    return null;
  try {
    const callback = new URL(callbackUri);
    const origin = new URL(frontend);
    if (
      callback.protocol !== "https:" ||
      callback.username ||
      callback.password ||
      callback.hash ||
      callback.search ||
      callback.pathname !== GOOGLE_AUTH_ROUTES.callback ||
      callback.port
    )
      return null;
    if (
      origin.protocol !== "https:" ||
      origin.username ||
      origin.password ||
      origin.pathname !== "/" ||
      origin.hash ||
      origin.search ||
      origin.port
    )
      return null;
    // Host-only flow cookies are set through the web same-origin API proxy.
    if (
      callback.toString() !== callbackUri ||
      origin.origin !== frontend ||
      callback.origin !== origin.origin
    )
      return null;
    return {
      clientId,
      clientSecret,
      callbackUri,
      frontendOrigin: origin.origin,
    };
  } catch {
    return null;
  }
}
/** Derivation avoids storing the raw PKCE verifier, nonce or any provider tokens. */
export function googleFlowSecret(
  state: string,
  kind: "pkce" | "nonce",
): string {
  if (!ENV.cookieSecret) throw new Error("Google authentication unavailable");
  return createHmac("sha256", ENV.cookieSecret)
    .update(`circles.google.${kind}.v1\0${state}`)
    .digest("base64url");
}
export function googleAuthorizationUrl(
  config: GoogleProviderConfig,
  state: string,
): string {
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.search = new URLSearchParams({
    client_id: config.clientId,
    redirect_uri: config.callbackUri,
    response_type: "code",
    scope: "openid email profile",
    state,
    nonce: googleFlowSecret(state, "nonce"),
    code_challenge: createHash("sha256")
      .update(googleFlowSecret(state, "pkce"))
      .digest("base64url"),
    code_challenge_method: "S256",
    prompt: "select_account",
    access_type: "online",
  }).toString();
  return url.toString();
}
const googleKeys = createRemoteJWKSet(
  new URL("https://www.googleapis.com/oauth2/v3/certs"),
  { timeoutDuration: 8000, cooldownDuration: 30000 },
);
export function readVerifiedGoogleClaims(
  payload: JWTPayload,
  config: GoogleProviderConfig,
  nonce: string,
): VerifiedGoogleIdentity {
  if (
    (payload.iss !== GOOGLE_ISSUER && payload.iss !== "accounts.google.com") ||
    typeof payload.sub !== "string" ||
    !/^[A-Za-z0-9_-]{1,255}$/.test(payload.sub) ||
    payload.nonce !== nonce ||
    typeof payload.email !== "string" ||
    payload.email.length > 320 ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(payload.email) ||
    payload.email_verified !== true ||
    (payload.azp !== undefined && payload.azp !== config.clientId)
  )
    throw new Error("Google proof not accepted");
  return {
    issuer: GOOGLE_ISSUER,
    subject: payload.sub,
    email: payload.email,
    name: typeof payload.name === "string" ? payload.name.slice(0, 200) : null,
  };
}
export async function verifyGoogleIdToken(
  idToken: string,
  config: GoogleProviderConfig,
  nonce: string,
  key: JWTVerifyGetKey = googleKeys,
): Promise<VerifiedGoogleIdentity> {
  if (idToken.length > 16384) throw new Error("Google proof not accepted");
  const { payload } = await jwtVerify(idToken, key, {
    algorithms: ["RS256"],
    issuer: [GOOGLE_ISSUER, "accounts.google.com"],
    audience: config.clientId,
    maxTokenAge: "10m",
    requiredClaims: ["exp", "iat", "sub", "iss", "aud"],
  });
  return readVerifiedGoogleClaims(payload, config, nonce);
}
export async function exchangeGoogleCode(
  config: GoogleProviderConfig,
  code: string,
  state: string,
  fetchImpl: typeof fetch = fetch,
): Promise<VerifiedGoogleIdentity> {
  if (!code || code.length > 4096 || /[\s\u0000-\u001f]/.test(code))
    throw new Error("Google code not accepted");
  const response = await fetchImpl("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: config.clientId,
      client_secret: config.clientSecret,
      code,
      redirect_uri: config.callbackUri,
      grant_type: "authorization_code",
      code_verifier: googleFlowSecret(state, "pkce"),
    }),
    redirect: "error",
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok || !response.body) {
    await response.body?.cancel();
    throw new Error("Google exchange unavailable");
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  try {
    for (;;) {
      const part = await reader.read();
      if (part.done) break;
      bytes += part.value.byteLength;
      if (bytes > 65536) throw new Error("Google response unavailable");
      chunks.push(part.value);
    }
  } finally {
    await reader.cancel().catch(() => undefined);
  }
  const body = JSON.parse(Buffer.concat(chunks).toString("utf8")) as {
    id_token?: unknown;
  };
  if (typeof body.id_token !== "string")
    throw new Error("Google proof unavailable");
  // Access/refresh tokens in the response are deliberately not persisted or returned.
  return verifyGoogleIdToken(
    body.id_token,
    config,
    googleFlowSecret(state, "nonce"),
  );
}

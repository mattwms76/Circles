import {
  createTurnIceConfiguration,
  isSafeProviderTurnUrl,
  TURN_CREDENTIAL_TTL_SECONDS,
  TurnConfigurationError,
  type CloudflareTurnConfiguration,
  type TurnConfiguration,
  type TurnIceConfiguration,
} from "./turn-config";

/**
 * Per-join TURN credential issuance for every supported relay provider.
 *
 * coturn credentials are signed locally (RFC-draft TURN REST HMAC). Cloudflare
 * Realtime TURN credentials are minted by its key API, so only the server ever
 * holds the long-lived key API token; clients receive a credential that
 * expires with the same ten-minute window as the coturn path.
 */
export const CLOUDFLARE_TURN_API_ORIGIN = "https://rtc.live.cloudflare.com";
export const CLOUDFLARE_TURN_REQUEST_TIMEOUT_MS = 5_000;
const MAX_PROVIDER_TURN_URLS = 8;
const MAX_PROVIDER_FIELD_LENGTH = 512;

export type TurnFetch = (
  input: string,
  init: {
    method: "POST";
    headers: Record<string, string>;
    body: string;
    signal: AbortSignal;
  },
) => Promise<{ status: number; json(): Promise<unknown> }>;

export type TurnIssueOptions = Readonly<{
  fetch?: TurnFetch;
  now?: number;
  timeoutMs?: number;
}>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function boundedString(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= MAX_PROVIDER_FIELD_LENGTH &&
    !/[\u0000-\u001F\u007F\s]/.test(value)
  );
}

/**
 * Keeps only TURN relay URLs from the provider response. STUN entries are
 * dropped because the client contract carries authenticated relays only, and
 * port 53 is dropped because browsers block it (Cloudflare's guidance).
 */
export function normalizeCloudflareIceServers(
  payload: unknown,
  now: number,
  ttlSeconds: number,
): TurnIceConfiguration {
  const servers =
    isRecord(payload) && Array.isArray(payload.iceServers)
      ? payload.iceServers
      : [];
  for (const server of servers) {
    if (!isRecord(server)) continue;
    const rawUrls = Array.isArray(server.urls)
      ? server.urls
      : typeof server.urls === "string"
        ? [server.urls]
        : [];
    const urls = [
      ...new Set(
        rawUrls.filter(
          (url): url is string =>
            typeof url === "string" &&
            /^turns?:/i.test(url) &&
            !/:53(?:\?|$)/.test(url) &&
            isSafeProviderTurnUrl(url),
        ),
      ),
    ].slice(0, MAX_PROVIDER_TURN_URLS);
    if (
      urls.length === 0 ||
      !boundedString(server.username) ||
      !boundedString(server.credential)
    ) {
      continue;
    }
    const expiresAtSeconds = Math.floor(now / 1000) + ttlSeconds;
    return Object.freeze({
      iceServers: Object.freeze([
        Object.freeze({
          urls: Object.freeze(urls),
          username: server.username,
          credential: server.credential,
          credentialType: "password" as const,
        }),
      ]) as TurnIceConfiguration["iceServers"],
      expiresAt: new Date(expiresAtSeconds * 1000).toISOString(),
    });
  }
  throw new TurnConfigurationError(
    "the Cloudflare Realtime TURN response did not contain a usable relay.",
  );
}

async function issueCloudflareTurnCredentials(
  config: CloudflareTurnConfiguration,
  options: TurnIssueOptions,
): Promise<TurnIceConfiguration> {
  const fetchImpl =
    options.fetch ?? (globalThis.fetch as unknown as TurnFetch | undefined);
  if (!fetchImpl) {
    throw new TurnConfigurationError("fetch is unavailable in this runtime.");
  }
  const now = options.now ?? Date.now();
  const controller = new AbortController();
  const timer = setTimeout(
    () => controller.abort(),
    options.timeoutMs ?? CLOUDFLARE_TURN_REQUEST_TIMEOUT_MS,
  );
  try {
    const response = await fetchImpl(
      `${CLOUDFLARE_TURN_API_ORIGIN}/v1/turn/keys/${encodeURIComponent(config.keyId)}/credentials/generate-ice-servers`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${config.apiToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ ttl: TURN_CREDENTIAL_TTL_SECONDS }),
        signal: controller.signal,
      },
    );
    if (response.status !== 200 && response.status !== 201) {
      // Never echo the provider body: it may describe the account or key.
      throw new TurnConfigurationError(
        `Cloudflare Realtime TURN rejected the credential request (HTTP ${response.status}).`,
      );
    }
    return normalizeCloudflareIceServers(
      await response.json(),
      now,
      TURN_CREDENTIAL_TTL_SECONDS,
    );
  } catch (error) {
    if (error instanceof TurnConfigurationError) throw error;
    throw new TurnConfigurationError(
      "Cloudflare Realtime TURN credentials could not be issued.",
    );
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Issues one short-lived relay credential for an already-authorized live
 * participant. A null configuration is the non-production direct/STUN path.
 */
export async function issueTurnIceConfiguration(
  userId: number,
  config: TurnConfiguration | null,
  options: TurnIssueOptions = {},
): Promise<TurnIceConfiguration | null> {
  if (!config) return null;
  if (!Number.isSafeInteger(userId) || userId <= 0) {
    throw new TurnConfigurationError(
      "a positive authenticated user id is required to issue relay credentials.",
    );
  }
  if (config.provider === "cloudflare") {
    return issueCloudflareTurnCredentials(config, options);
  }
  return createTurnIceConfiguration(userId, config, options.now);
}

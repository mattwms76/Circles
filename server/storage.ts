// Object storage helpers. Uploads and signed downloads use Supabase Storage on an
// explicit configured HTTPS origin and a fresh DNS-pinned TLS connection. A signed
// URL is not an authority to contact an arbitrary host.

import { lookup } from "node:dns/promises";
import type { IncomingMessage } from "node:http";
import { Agent, request as httpsRequest } from "node:https";
import { isIP, type LookupFunction } from "node:net";
import { Readable } from "node:stream";
import { ENV } from "./_core/env";
import { MANAGED_MEDIA_URL_PREFIX } from "../shared/media";
import {
  BoundedOperationTimeoutError,
  withOperationDeadline,
} from "./_core/bounded-network";
import { parseStorageObjectOrigins } from "./_core/sec27-security-configuration.mjs";
import {
  isPublicInternetHostname,
  OutboundRequestTimeoutError,
  readBoundedResponseBody,
} from "./_core/runtimeSecurity";

const STORAGE_REQUEST_TIMEOUT_MS = 15_000;
const MAX_PRESIGN_RESPONSE_BYTES = 64 * 1024;

/** Supported config-plane implementation supplied by the deployment owner, never runtime PUT/GET. */
export type StorageOperatorDelete = (input: {
  storageKey: string;
  operatorKey: string;
  signal: AbortSignal;
}) => Promise<{ deleted: true }>;

let registeredProviderDelete: StorageOperatorDelete | undefined;

/**
 * Deployment hook: the owner-approved physical-delete implementation (see
 * docs/media-deletion-scheduler.md). Until one is registered AND
 * CIRCLES_STORAGE_OPERATOR_KEY is set, deletion jobs stay queued and nothing calls the provider.
 */
export function registerStorageOperatorDelete(
  providerDelete: StorageOperatorDelete | undefined,
): void {
  registeredProviderDelete = providerDelete;
}

/**
 * No DELETE endpoint is inferred from runtime credentials. The injected implementation must use
 * the approved config-plane API, honor cancellation, and idempotently confirm the exact key's
 * physical absence (including an already-deleted object). An ambiguous response must throw.
 */
export function storageOperatorDeletion(
  providerDelete: StorageOperatorDelete | undefined = registeredProviderDelete,
  operatorKey = process.env.CIRCLES_STORAGE_OPERATOR_KEY ?? "",
): {
  available: boolean;
  deleteObject: (storageKey: string, signal: AbortSignal) => Promise<boolean>;
} {
  const key = operatorKey.trim();
  return {
    available: Boolean(key && providerDelete),
    async deleteObject(storageKey, signal) {
      if (!key || !providerDelete) return false;
      if (signal.aborted) throw requestAborted(signal);
      const confirmation = await providerDelete({
        storageKey,
        operatorKey: key,
        signal,
      });
      return confirmation?.deleted === true;
    },
  };
}

type StorageDnsAddress = {
  address: string;
  family: number;
};

type StorageDnsResolver = (hostname: string) => Promise<StorageDnsAddress[]>;

type StorageDnsResolutionOptions = {
  /** Cancellation applies to the wait, although Node's DNS promise itself cannot be cancelled. */
  signal?: AbortSignal;
  timeoutMs?: number;
};

type PinnedStorageTarget = {
  url: URL;
  hostname: string;
  address: string;
  family: 4 | 6;
};

export class StorageOperationError extends Error {
  constructor(message = "Storage service is unavailable") {
    super(message);
    this.name = "StorageOperationError";
  }
}

export class StorageOperationTimeoutError extends StorageOperationError {
  constructor() {
    super("Storage service timed out");
    this.name = "StorageOperationTimeoutError";
  }
}

type StorageRequestOptions = {
  /** Handler-scoped cancellation signal; callers retain ownership of its lifecycle. */
  signal?: AbortSignal;
};

function configuredOrigin(value: string): string | null {
  try {
    const url = new URL(value);
    if (
      url.protocol !== "https:" ||
      url.username ||
      url.password ||
      url.pathname !== "/" ||
      url.search ||
      url.hash ||
      isIP(url.hostname) !== 0 ||
      !isPublicInternetHostname(url.hostname)
    ) {
      return null;
    }
    return url.origin;
  } catch {
    return null;
  }
}

/**
 * Parses only deployment-owned object origins. This is deliberately not inferred from a signed
 * URL: missing or malformed configuration disables media transfer rather than guessing a host.
 */
export function configuredStorageObjectOrigins(
  configured = process.env.CIRCLES_STORAGE_OBJECT_ORIGINS ?? "",
): Set<string> | null {
  return parseStorageObjectOrigins(configured);
}

export function objectStorageIsConfigured(): boolean {
  const storageKey = ENV.storageSecret;
  const signerOrigin = configuredOrigin(ENV.storageUrl);
  const bucket = ENV.storageBucket;
  const objectOrigins = configuredStorageObjectOrigins();
  return Boolean(storageKey && signerOrigin && bucket && objectOrigins);
}

/** @deprecated Use objectStorageIsConfigured. Kept so older call sites keep compiling. */
export function forgeStorageIsConfigured(): boolean {
  return objectStorageIsConfigured();
}

/** Private ciphertext is used only when managed object storage is not configured. */
export function privateMediaStoreActive(): boolean {
  return (
    !objectStorageIsConfigured() &&
    process.env.CIRCLES_PRIVATE_MEDIA_STORE === "database"
  );
}

function getObjectStorageConfig() {
  const storageSecret = ENV.storageSecret;
  const signerOrigin = configuredOrigin(ENV.storageUrl);
  const bucket = ENV.storageBucket;
  const objectOrigins = configuredStorageObjectOrigins();

  if (!storageSecret || !signerOrigin || !bucket || !objectOrigins) {
    throw new StorageOperationError("Storage service is unavailable");
  }

  return { storageUrl: signerOrigin, storageSecret, bucket, objectOrigins };
}

function encodedObjectKey(key: string): string {
  return key.split("/").map(encodeURIComponent).join("/");
}

function normalizeKey(relKey: string): string {
  return relKey.replace(/^\/+/, "");
}

function appendHashSuffix(relKey: string): string {
  const hash = crypto.randomUUID().replace(/-/g, "").slice(0, 8);
  const lastDot = relKey.lastIndexOf(".");
  if (lastDot === -1) return `${relKey}_${hash}`;
  return `${relKey.slice(0, lastDot)}_${hash}${relKey.slice(lastDot)}`;
}

function requestAborted(signal: AbortSignal | undefined): Error {
  return signal?.reason instanceof Error
    ? signal.reason
    : new Error("Storage request aborted");
}

function isSafeSignedObjectUrl(url: URL, allowedOrigins: Set<string>): boolean {
  return (
    url.protocol === "https:" &&
    !url.username &&
    !url.password &&
    !url.hash &&
    isIP(url.hostname) === 0 &&
    isPublicInternetHostname(url.hostname) &&
    allowedOrigins.has(url.origin)
  );
}

/**
 * Resolves every configured target before connecting. Refusing mixed/private answers prevents an
 * allowed storage name from switching to an internal destination; the selected public answer is
 * then pinned into the TLS request below.
 */
export async function resolveConfiguredStorageTarget(
  value: string | URL,
  allowedOrigins: Set<string>,
  resolveAddresses: StorageDnsResolver = (hostname) =>
    lookup(hostname, { all: true, verbatim: true }),
  options: StorageDnsResolutionOptions = {},
): Promise<PinnedStorageTarget> {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new StorageOperationError(
      "Storage service returned an invalid response",
    );
  }
  if (!isSafeSignedObjectUrl(url, allowedOrigins)) {
    throw new StorageOperationError(
      "Storage service returned an invalid response",
    );
  }

  let addresses: StorageDnsAddress[];
  try {
    // dns/promises has no AbortSignal interface. Bound the wait and keep the losing DNS promise
    // observed via withOperationDeadline; a late resolver failure therefore cannot leak as an
    // unhandled rejection after the caller has disconnected or the deadline has elapsed.
    addresses = await withOperationDeadline(
      Promise.resolve().then(() => resolveAddresses(url.hostname)),
      options.timeoutMs ?? STORAGE_REQUEST_TIMEOUT_MS,
      options.signal,
    );
  } catch (error) {
    if (error instanceof BoundedOperationTimeoutError) {
      throw new StorageOperationTimeoutError();
    }
    if (options.signal?.aborted) throw requestAborted(options.signal);
    throw new StorageOperationError("Storage service is unavailable");
  }
  if (
    !addresses.length ||
    addresses.some(
      ({ address, family }) =>
        (family !== 4 && family !== 6) ||
        isIP(address) !== family ||
        !isPublicInternetHostname(address),
    )
  ) {
    throw new StorageOperationError(
      "Storage service returned an invalid response",
    );
  }

  const [selected] = addresses;
  return {
    url,
    hostname: url.hostname,
    address: selected.address,
    family: selected.family as 4 | 6,
  };
}

function createPinnedStorageLookup(
  target: PinnedStorageTarget,
): LookupFunction {
  return (hostname, _options, callback) => {
    if (hostname !== target.hostname) {
      callback(
        Object.assign(new Error("Pinned storage hostname mismatch"), {
          code: "EAI_AGAIN",
        }),
        "",
        target.family,
      );
      return;
    }
    callback(null, target.address, target.family);
  };
}

/**
 * Opens one redirect-free HTTPS request using the verified DNS answer. The URL hostname remains
 * both the HTTP Host and TLS SNI value, so certificate validation still applies to the configured
 * deployment hostname instead of the pinned address literal.
 */
async function requestPinnedStorage(
  target: PinnedStorageTarget,
  init: {
    method?: string;
    headers?: Record<string, string>;
    body?: Buffer;
    signal?: AbortSignal;
  },
  timeoutMs = STORAGE_REQUEST_TIMEOUT_MS,
): Promise<Response> {
  if (init.signal?.aborted) throw requestAborted(init.signal);

  return new Promise((resolve, reject) => {
    const agent = new Agent({
      keepAlive: false,
      maxSockets: 1,
      lookup: createPinnedStorageLookup(target),
    });
    let request!: ReturnType<typeof httpsRequest>;
    let response: IncomingMessage | undefined;
    let headersSettled = false;
    let disposed = false;
    let timeout: NodeJS.Timeout | undefined;

    const dispose = () => {
      if (disposed) return;
      disposed = true;
      if (timeout) clearTimeout(timeout);
      init.signal?.removeEventListener("abort", onAbort);
      agent.destroy();
    };
    const rejectBeforeHeaders = (error: Error) => {
      if (headersSettled) return;
      headersSettled = true;
      dispose();
      reject(error);
    };
    const destroyTransfer = (error: Error) => {
      // Destroying both sides is deliberate: a response body can stall after headers, while the
      // ClientRequest itself remains open until its agent is explicitly disposed.
      response?.destroy(error);
      if (!request.destroyed) request.destroy(error);
      rejectBeforeHeaders(error);
      dispose();
    };
    const onAbort = () => {
      const error = requestAborted(init.signal);
      destroyTransfer(error);
    };

    request = httpsRequest(
      target.url,
      {
        agent,
        method: init.method ?? "GET",
        headers: init.headers,
        family: target.family,
        servername: target.hostname,
        rejectUnauthorized: true,
      },
      (incoming: IncomingMessage) => {
        response = incoming;
        // This remains attached while the web stream consumes the response, including the path
        // where this module intentionally destroys an IncomingMessage after a deadline or abort.
        incoming.once("error", dispose);
        if (headersSettled || disposed) {
          incoming.destroy();
          return;
        }
        // Node's HTTPS client never follows redirects. Reject every redirect response before a
        // caller can reinterpret Location or read a body from a different configured origin.
        if (
          !incoming.statusCode ||
          incoming.statusCode < 200 ||
          incoming.statusCode > 599 ||
          (incoming.statusCode >= 300 && incoming.statusCode < 400)
        ) {
          const redirected =
            typeof incoming.statusCode === "number" &&
            incoming.statusCode >= 300 &&
            incoming.statusCode < 400;
          const error = new StorageOperationError(
            redirected
              ? "Storage transfer was redirected"
              : "Storage transfer returned an invalid response",
          );
          destroyTransfer(error);
          return;
        }

        headersSettled = true;
        incoming.once("close", dispose);
        const headers = new Headers();
        for (const [name, value] of Object.entries(incoming.headers)) {
          if (value === undefined) continue;
          headers.set(name, Array.isArray(value) ? value.join(", ") : value);
        }

        const sourceReader = (
          Readable.toWeb(incoming) as ReadableStream<Uint8Array>
        ).getReader();
        let bodyFinished = false;
        const finishBody = () => {
          if (bodyFinished) return;
          bodyFinished = true;
          dispose();
        };
        const body = new ReadableStream<Uint8Array>({
          async pull(controller) {
            try {
              const { done, value } = await sourceReader.read();
              if (done) {
                controller.close();
                finishBody();
                return;
              }
              controller.enqueue(value);
            } catch (error) {
              controller.error(error);
              finishBody();
            }
          },
          async cancel(reason) {
            try {
              await sourceReader.cancel(reason);
            } finally {
              const error =
                reason instanceof Error
                  ? reason
                  : new Error("Storage response body was cancelled");
              destroyTransfer(error);
              finishBody();
            }
          },
        });
        resolve(
          new Response(body, {
            status: incoming.statusCode,
            headers,
          }),
        );
      },
    );
    request.once("error", (error) => destroyTransfer(error));
    timeout = setTimeout(() => {
      const error = new OutboundRequestTimeoutError();
      destroyTransfer(error);
    }, timeoutMs);
    init.signal?.addEventListener("abort", onAbort, { once: true });
    if (init.body) request.write(init.body);
    request.end();
  });
}

async function storageFetch(
  input: string | URL,
  init: {
    method?: string;
    headers?: Record<string, string>;
    body?: Buffer;
    signal?: AbortSignal;
  },
  allowedOrigins: Set<string>,
): Promise<Response> {
  const deadlineAt = Date.now() + STORAGE_REQUEST_TIMEOUT_MS;
  const remainingDeadlineMs = () => {
    const remaining = deadlineAt - Date.now();
    if (remaining < 1) throw new StorageOperationTimeoutError();
    return remaining;
  };
  try {
    if (init.signal?.aborted) throw requestAborted(init.signal);
    const target = await resolveConfiguredStorageTarget(
      input,
      allowedOrigins,
      undefined,
      { signal: init.signal, timeoutMs: remainingDeadlineMs() },
    );
    if (init.signal?.aborted) throw requestAborted(init.signal);
    return await requestPinnedStorage(target, init, remainingDeadlineMs());
  } catch (error) {
    if (init.signal?.aborted) throw requestAborted(init.signal);
    if (error instanceof StorageOperationError) throw error;
    if (error instanceof OutboundRequestTimeoutError)
      throw new StorageOperationTimeoutError();
    throw new StorageOperationError();
  }
}

async function discardErrorResponse(response: Response): Promise<void> {
  await response.body?.cancel().catch(() => undefined);
}

/** Resolves a Supabase Storage sign response into an absolute object URL. */
export function absoluteSupabaseSignedUrl(
  storageUrl: string,
  signed: string,
): string {
  if (signed.startsWith("https://")) return signed;
  return new URL(
    signed.startsWith("/object/") ? `/storage/v1${signed}` : signed,
    storageUrl,
  ).toString();
}

/** Fetches a configured signed object with DNS pinning and redirect refusal for media consumers. */
export async function storageFetchSignedObject(
  signedUrl: string,
  options: StorageRequestOptions = {},
): Promise<Response> {
  const objectOrigins = configuredStorageObjectOrigins();
  if (!objectOrigins)
    throw new StorageOperationError("Storage service is unavailable");
  return storageFetch(
    signedUrl,
    {
      method: "GET",
      headers: { "Accept-Encoding": "identity" },
      signal: options.signal,
    },
    objectOrigins,
  );
}

export async function storagePut(
  relKey: string,
  data: Buffer | Uint8Array | string,
  contentType = "application/octet-stream",
  options: { stableKey?: boolean } & StorageRequestOptions = {},
): Promise<{ key: string; url: string }> {
  const normalizedKey = normalizeKey(relKey);
  const key = options.stableKey
    ? normalizedKey
    : appendHashSuffix(normalizedKey);
  const body =
    typeof data === "string"
      ? Buffer.from(data)
      : Buffer.from(data as Uint8Array);
  if (privateMediaStoreActive()) {
    const { putPrivateMedia } = await import("./private-media-store");
    return putPrivateMedia(key, body);
  }
  const { storageUrl, storageSecret, bucket } = getObjectStorageConfig();
  const uploadUrl = new URL(
    `storage/v1/object/${encodeURIComponent(bucket)}/${encodedObjectKey(key)}`,
    `${storageUrl}/`,
  );

  const uploadResp = await storageFetch(
    uploadUrl,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${storageSecret}`,
        apikey: storageSecret,
        "Content-Type": contentType,
        "Content-Length": String(body.length),
        "x-upsert": "false",
        "Accept-Encoding": "identity",
      },
      body,
      signal: options.signal,
    },
    new Set([storageUrl]),
  );
  if (!uploadResp.ok) {
    await discardErrorResponse(uploadResp);
    throw new StorageOperationError("Storage upload failed");
  }
  await uploadResp.body?.cancel().catch(() => undefined);

  return { key, url: `${MANAGED_MEDIA_URL_PREFIX}${key}` };
}

export async function storageGetSignedUrl(
  relKey: string,
  options: StorageRequestOptions = {},
): Promise<string> {
  const { storageUrl, storageSecret, bucket, objectOrigins } =
    getObjectStorageConfig();
  const key = normalizeKey(relKey);
  const signUrl = new URL(
    `storage/v1/object/sign/${encodeURIComponent(bucket)}/${encodedObjectKey(key)}`,
    `${storageUrl}/`,
  );

  const response = await storageFetch(
    signUrl,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${storageSecret}`,
        apikey: storageSecret,
        "Content-Type": "application/json",
        "Accept-Encoding": "identity",
      },
      body: Buffer.from(JSON.stringify({ expiresIn: 120 })),
      signal: options.signal,
    },
    new Set([storageUrl]),
  );
  if (!response.ok) {
    await discardErrorResponse(response);
    throw new StorageOperationError("Storage download could not be prepared");
  }
  return parseSupabaseSignedUrl(response, storageUrl, objectOrigins);
}

async function parseSupabaseSignedUrl(
  response: Response,
  storageUrl: string,
  objectOrigins: Set<string>,
): Promise<string> {
  try {
    const responseBody = await readBoundedResponseBody(
      response.body,
      MAX_PRESIGN_RESPONSE_BYTES,
    );
    const body = JSON.parse(responseBody.toString("utf8")) as {
      signedURL?: unknown;
      signedUrl?: unknown;
    };
    const signed = body.signedURL ?? body.signedUrl;
    if (typeof signed !== "string" || signed.length === 0) {
      throw new Error("missing url");
    }
    const absolute = absoluteSupabaseSignedUrl(storageUrl, signed);
    const target = await resolveConfiguredStorageTarget(
      absolute,
      objectOrigins,
    );
    return target.url.toString();
  } catch (error) {
    if (error instanceof StorageOperationError) throw error;
    throw new StorageOperationError(
      "Storage service returned an invalid response",
    );
  }
}

/**
 * Built-in physical-delete implementation for Supabase Storage and the private database media
 * store. Uses the operator key (`CIRCLES_STORAGE_OPERATOR_KEY`), DNS pinning, and redirect refusal,
 * confirming physical absence on HTTP 200/204/404 and throwing on any ambiguous response.
 */
export function createSupabaseStorageOperatorDelete(): StorageOperatorDelete {
  return async ({ storageKey, operatorKey, signal }) => {
    const key = normalizeKey(storageKey);
    if (!key || key.includes("..")) {
      throw new StorageOperationError("Storage deletion key is invalid");
    }
    if (!operatorKey.trim()) {
      throw new StorageOperationError("Storage operator key is required");
    }
    if (privateMediaStoreActive()) {
      const { deletePrivateMedia } = await import("./private-media-store");
      return deletePrivateMedia(key);
    }
    const { storageUrl, bucket } = getObjectStorageConfig();
    const deleteUrl = new URL(
      `storage/v1/object/${encodeURIComponent(bucket)}/${encodedObjectKey(key)}`,
      `${storageUrl}/`,
    );
    const response = await storageFetch(
      deleteUrl,
      {
        method: "DELETE",
        headers: {
          Authorization: `Bearer ${operatorKey}`,
          apikey: operatorKey,
          "Accept-Encoding": "identity",
        },
        signal,
      },
      new Set([storageUrl]),
    );
    await discardErrorResponse(response);
    if (
      response.status === 200 ||
      response.status === 204 ||
      response.status === 404
    ) {
      return { deleted: true };
    }
    throw new StorageOperationError(
      `Storage deletion failed with status ${response.status}`,
    );
  };
}

import { type CirclesDatabase, type CirclesTransaction } from "../db";
import * as storageModule from "../storage";
import { RequestAbortedError } from "./bounded-network";

const { storageFetchSignedObject, StorageOperationTimeoutError } =
  storageModule;

export const APPROVED_ROLES = ["owner", "moderator", "member"] as const;
export const ENCRYPTED_SOCIAL_KEY =
  /^social-encrypted\/[1-9]\d*\/[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.(?:jpg|png|webp|mp4)\.enc$/;
const MEDIA_FETCH_TIMEOUT_MS = 15_000;
const MAX_CONCURRENT_MEDIA_DOWNLOADS = 4;
const MAX_CONCURRENT_MEDIA_DOWNLOADS_PER_CLIENT = 2;
const MEDIA_BUDGET_WINDOW_MS = 60_000;
const MEDIA_BUDGET_BYTES_PER_WINDOW = 40 * 1024 * 1024;
const MAX_TRACKED_MEDIA_CLIENTS = 512;
export const SAFE_MEDIA_MIME_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "video/mp4",
]);

export type Database = CirclesDatabase;
export type MediaQueryDatabase = CirclesDatabase | CirclesTransaction;
type ByteRange = { start: number; end: number };
type MediaWorkBudgetEntry = {
  windowStartedAt: number;
  usedBytes: number;
  activeRequests: number;
};

export type MediaWorkAdmission =
  | { kind: "allowed"; release: () => void }
  | { kind: "rate_limited" | "concurrency_limited"; retryAfterSeconds: number };

export type MediaWorkAdmissionOptions = {
  maxConcurrentDownloads: number;
  maxConcurrentDownloadsPerClient: number;
  budgetWindowMs: number;
  maxBytesPerClientWindow: number;
  maxTrackedClients: number;
};

/**
 * An intentionally instance-local guard for expensive whole-frame decrypts. Entries expire after
 * one budget window and the map has a fixed upper bound, so arbitrary public client addresses
 * cannot turn request tracking into an unbounded memory sink.
 */
export function createMediaWorkAdmission(options: MediaWorkAdmissionOptions) {
  let activeDownloads = 0;
  const clientBudgets = new Map<string, MediaWorkBudgetEntry>();

  const retryAfterSeconds = (remainingMs: number) =>
    Math.max(1, Math.ceil(remainingMs / 1000));

  const pruneExpiredClients = (now: number) => {
    for (const [clientKey, budget] of clientBudgets) {
      if (
        budget.activeRequests === 0 &&
        now - budget.windowStartedAt >= options.budgetWindowMs
      ) {
        clientBudgets.delete(clientKey);
      }
    }
  };

  return {
    tryAcquire(
      clientKey: string,
      bytes: number,
      now = Date.now(),
    ): MediaWorkAdmission {
      if (!Number.isSafeInteger(bytes) || bytes < 1) {
        throw new RangeError("Media work cost must be a positive safe integer");
      }

      pruneExpiredClients(now);
      if (activeDownloads >= options.maxConcurrentDownloads) {
        return { kind: "concurrency_limited", retryAfterSeconds: 1 };
      }

      let budget = clientBudgets.get(clientKey);
      if (budget && now - budget.windowStartedAt >= options.budgetWindowMs) {
        budget.windowStartedAt = now;
        budget.usedBytes = 0;
      }
      if (
        budget?.activeRequests &&
        budget.activeRequests >= options.maxConcurrentDownloadsPerClient
      ) {
        return { kind: "concurrency_limited", retryAfterSeconds: 1 };
      }
      if (
        budget &&
        budget.usedBytes + bytes > options.maxBytesPerClientWindow
      ) {
        return {
          kind: "rate_limited",
          retryAfterSeconds: retryAfterSeconds(
            budget.windowStartedAt + options.budgetWindowMs - now,
          ),
        };
      }
      if (!budget) {
        if (
          clientBudgets.size >= options.maxTrackedClients ||
          bytes > options.maxBytesPerClientWindow
        ) {
          return {
            kind: "rate_limited",
            retryAfterSeconds: retryAfterSeconds(options.budgetWindowMs),
          };
        }
        budget = { windowStartedAt: now, usedBytes: 0, activeRequests: 0 };
        clientBudgets.set(clientKey, budget);
      }

      budget.usedBytes += bytes;
      budget.activeRequests += 1;
      activeDownloads += 1;
      let released = false;
      return {
        kind: "allowed",
        release: () => {
          if (released) return;
          released = true;
          activeDownloads -= 1;
          budget.activeRequests -= 1;
          if (
            budget.activeRequests === 0 &&
            Date.now() - budget.windowStartedAt >= options.budgetWindowMs
          ) {
            clientBudgets.delete(clientKey);
          }
        },
      };
    },
  };
}

export const mediaWorkAdmission = createMediaWorkAdmission({
  maxConcurrentDownloads: MAX_CONCURRENT_MEDIA_DOWNLOADS,
  maxConcurrentDownloadsPerClient: MAX_CONCURRENT_MEDIA_DOWNLOADS_PER_CLIENT,
  budgetWindowMs: MEDIA_BUDGET_WINDOW_MS,
  maxBytesPerClientWindow: MEDIA_BUDGET_BYTES_PER_WINDOW,
  maxTrackedClients: MAX_TRACKED_MEDIA_CLIENTS,
});

export class MediaFetchTimeoutError extends Error {
  constructor() {
    super("Media backend request timed out");
  }
}

export function parseSingleRange(
  value: string | undefined,
  total: number,
): ByteRange | null | false {
  if (!value) return null;
  const match = /^bytes=(\d*)-(\d*)$/.exec(value.trim());
  if (!match || total <= 0) return false;
  const [, startText, endText] = match;
  if (!startText && !endText) return false;
  if (!startText) {
    const length = Number(endText);
    if (!Number.isSafeInteger(length) || length <= 0) return false;
    return { start: Math.max(0, total - length), end: total - 1 };
  }
  const start = Number(startText);
  const requestedEnd = endText ? Number(endText) : total - 1;
  if (
    !Number.isSafeInteger(start) ||
    !Number.isSafeInteger(requestedEnd) ||
    start < 0 ||
    start >= total ||
    requestedEnd < start
  ) {
    return false;
  }
  return { start, end: Math.min(requestedEnd, total - 1) };
}

/**
 * Reads an encrypted frame into one pre-sized buffer. Storage may omit Content-Length, so the
 * reader itself also rejects an overlong or truncated frame before it reaches AES-GCM.
 */
export async function readBoundedEncryptedMediaBody(
  body: ReadableStream<Uint8Array> | null,
  expectedBytes: number,
): Promise<Buffer> {
  if (!body || !Number.isSafeInteger(expectedBytes) || expectedBytes < 1) {
    throw new Error("Invalid encrypted media body");
  }

  const reader = body.getReader();
  const encrypted = Buffer.allocUnsafe(expectedBytes);
  let offset = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value?.byteLength) continue;
      if (value.byteLength > expectedBytes - offset) {
        throw new Error("Encrypted media exceeded expected length");
      }
      encrypted.set(value, offset);
      offset += value.byteLength;
    }
    if (offset !== expectedBytes) {
      throw new Error("Encrypted media did not match expected length");
    }
    return encrypted;
  } catch (error) {
    await reader.cancel().catch(() => undefined);
    throw error;
  } finally {
    reader.releaseLock();
  }
}

export async function fetchBoundedEncryptedMedia(
  signedUrl: string,
  expectedBytes: number,
  signal?: AbortSignal,
): Promise<Buffer> {
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (signal?.aborted) throw new RequestAbortedError();
  signal?.addEventListener("abort", abort, { once: true });
  const timeout = setTimeout(() => controller.abort(), MEDIA_FETCH_TIMEOUT_MS);
  try {
    const storageResponse = await storageFetchSignedObject(signedUrl, {
      signal: controller.signal,
    });
    if (!storageResponse.ok) {
      await storageResponse.body?.cancel().catch(() => undefined);
      throw new Error("Media backend error");
    }
    const contentLengthHeader = storageResponse.headers.get("content-length");
    const contentLength =
      contentLengthHeader === null ? null : Number(contentLengthHeader);
    if (
      contentLength !== null &&
      (!Number.isSafeInteger(contentLength) || contentLength !== expectedBytes)
    ) {
      await storageResponse.body?.cancel().catch(() => undefined);
      throw new Error("Invalid encrypted media length");
    }
    return await readBoundedEncryptedMediaBody(
      storageResponse.body,
      expectedBytes,
    );
  } catch (error) {
    if (signal?.aborted) throw new RequestAbortedError();
    if (
      controller.signal.aborted ||
      error instanceof StorageOperationTimeoutError
    ) {
      throw new MediaFetchTimeoutError();
    }
    throw error;
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener("abort", abort);
  }
}

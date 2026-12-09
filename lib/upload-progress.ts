import { useSyncExternalStore } from "react";

/**
 * Progress and cancel for the one media upload a composer runs at a time. The upload itself is an
 * ordinary tRPC mutation; while one is tracked here, the transport sends that request through
 * XMLHttpRequest so bytes sent can be reported, and cancel aborts it. Nothing is tracked (and the
 * normal fetch is used) when no upload is active or XMLHttpRequest is unavailable.
 */
type ActiveUpload = {
  /** 0 to 1 of the request body sent. */
  progress: number;
  /**
   * True while bytes are moving but the total size is unknown, so the UI should
   * show an indeterminate "uploading…" state instead of 0%.
   */
  indeterminate: boolean;
  cancelled: boolean;
  abort: (() => void) | null;
};

export class UploadCancelledError extends Error {
  constructor() {
    super("Upload cancelled");
    this.name = "UploadCancelledError";
  }
}

export function isUploadCancelled(error: unknown): boolean {
  return (
    error instanceof UploadCancelledError ||
    (error as { cause?: unknown } | null)?.cause instanceof UploadCancelledError
  );
}

let active: ActiveUpload | null = null;
let snapshot: { progress: number; indeterminate: boolean } | null = null;
const listeners = new Set<() => void>();

function emit(next: ActiveUpload | null) {
  active = next;
  snapshot = next
    ? { progress: next.progress, indeterminate: next.indeterminate }
    : null;
  for (const listener of listeners) listener();
}

/** Runs `run` as the tracked upload. A cancel rejects it with `UploadCancelledError`. */
export async function trackUpload<T>(run: () => Promise<T>): Promise<T> {
  const upload: ActiveUpload = {
    progress: 0,
    indeterminate: false,
    cancelled: false,
    abort: null,
  };
  emit(upload);
  try {
    return await run();
  } catch (error) {
    if (upload.cancelled) throw new UploadCancelledError();
    throw error;
  } finally {
    if (active === upload) emit(null);
  }
}

/** Stops the tracked upload, if one is running and has not finished sending. */
export function cancelActiveUpload(): void {
  if (!active) return;
  active.cancelled = true;
  active.abort?.();
}

export function useUploadProgress(): {
  progress: number;
  indeterminate: boolean;
} | null {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    () => snapshot,
    () => null,
  );
}

export function isUploadRequest(url: RequestInfo | URL): boolean {
  const text =
    typeof url === "string" ? url : url instanceof URL ? url.href : url.url;
  return /\/api\/trpc\/(?:[^?]*,)?social\.upload(?:[,?]|$)/.test(text);
}

/** True when the next matching request should be sent with progress reporting. */
export function hasTrackedUpload(): boolean {
  return (
    active !== null &&
    !active.cancelled &&
    typeof XMLHttpRequest !== "undefined"
  );
}

/** Sends `options` as an XHR POST, reporting progress to the tracked upload. */
export function sendTrackedUpload(
  url: string,
  options: RequestInit,
): Promise<Response> {
  const upload = active;
  return new Promise<Response>((resolve, reject) => {
    if (!upload) {
      reject(new Error("No upload is being tracked"));
      return;
    }
    const xhr = new XMLHttpRequest();
    xhr.open(options.method ?? "POST", url);
    new Headers(options.headers).forEach((value, key) => {
      xhr.setRequestHeader(key, value);
    });
    xhr.withCredentials = options.credentials === "include";
    upload.abort = () => xhr.abort();
    xhr.upload.onprogress = (event) => {
      if (!event.lengthComputable || event.total <= 0) {
        upload.indeterminate = true;
        if (active === upload) emit(upload);
        return;
      }
      upload.indeterminate = false;
      upload.progress = Math.min(1, event.loaded / event.total);
      if (active === upload) emit(upload);
    };
    xhr.onload = () => {
      upload.abort = null;
      resolve(
        new Response(xhr.responseText, {
          status: xhr.status,
          headers: {
            "content-type": xhr.getResponseHeader("content-type") ?? "",
          },
        }),
      );
    };
    xhr.onerror = () => {
      upload.abort = null;
      reject(new TypeError("Network request failed"));
    };
    xhr.onabort = () => {
      upload.abort = null;
      reject(new UploadCancelledError());
    };
    xhr.send(typeof options.body === "string" ? options.body : null);
  });
}

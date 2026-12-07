import { afterEach, describe, expect, it, vi } from "vitest";

import {
  UploadCancelledError,
  cancelActiveUpload,
  hasTrackedUpload,
  isUploadCancelled,
  isUploadRequest,
  sendTrackedUpload,
  trackUpload,
} from "../lib/upload-progress";

class FakeXhr {
  static last: FakeXhr | null = null;
  upload: { onprogress: ((event: unknown) => void) | null } = {
    onprogress: null,
  };
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onabort: (() => void) | null = null;
  status = 200;
  responseText = '{"ok":true}';
  withCredentials = false;
  headers: Record<string, string> = {};
  body: unknown = null;
  constructor() {
    FakeXhr.last = this;
  }
  open() {}
  setRequestHeader(key: string, value: string) {
    this.headers[key] = value;
  }
  getResponseHeader() {
    return "application/json";
  }
  send(body: unknown) {
    this.body = body;
  }
  abort() {
    this.onabort?.();
  }
}

afterEach(() => {
  vi.unstubAllGlobals();
  FakeXhr.last = null;
});

describe("upload request detection", () => {
  it("matches only the social.upload procedure, alone or in a batch", () => {
    expect(
      isUploadRequest("https://x.test/api/trpc/social.upload?batch=1"),
    ).toBe(true);
    expect(
      isUploadRequest(
        "https://x.test/api/trpc/social.feedPage,social.upload?batch=1",
      ),
    ).toBe(true);
    expect(
      isUploadRequest("https://x.test/api/trpc/social.uploads?batch=1"),
    ).toBe(false);
    expect(
      isUploadRequest("https://x.test/api/trpc/social.feedPage?batch=1"),
    ).toBe(false);
  });
});

describe("tracked upload", () => {
  it("is only tracked while an upload runs and XMLHttpRequest exists", async () => {
    vi.stubGlobal("XMLHttpRequest", FakeXhr);
    expect(hasTrackedUpload()).toBe(false);
    await trackUpload(async () => {
      expect(hasTrackedUpload()).toBe(true);
    });
    expect(hasTrackedUpload()).toBe(false);
  });

  it("reports progress from the request body and resolves the response", async () => {
    vi.stubGlobal("XMLHttpRequest", FakeXhr);
    const response = await trackUpload(async () => {
      const pending = sendTrackedUpload(
        "https://x.test/api/trpc/social.upload",
        {
          method: "POST",
          headers: { authorization: "Bearer t" },
          body: "{}",
        },
      );
      const xhr = FakeXhr.last!;
      xhr.upload.onprogress?.({
        lengthComputable: true,
        loaded: 50,
        total: 200,
      });
      expect(xhr.headers.authorization).toBe("Bearer t");
      xhr.onload?.();
      return pending;
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
  });

  it("cancels an in-flight upload with a recognisable error", async () => {
    vi.stubGlobal("XMLHttpRequest", FakeXhr);
    const failure = await trackUpload(async () => {
      const pending = sendTrackedUpload(
        "https://x.test/api/trpc/social.upload",
        {
          method: "POST",
          body: "{}",
        },
      );
      cancelActiveUpload();
      return pending;
    }).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(UploadCancelledError);
    expect(isUploadCancelled(failure)).toBe(true);
    expect(isUploadCancelled(new Error("boom"))).toBe(false);
    expect(isUploadCancelled({ cause: new UploadCancelledError() })).toBe(true);
  });

  it("does nothing when cancelled with no upload running", () => {
    expect(() => cancelActiveUpload()).not.toThrow();
  });
});

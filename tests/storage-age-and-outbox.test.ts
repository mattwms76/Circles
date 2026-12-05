import { beforeEach, describe, expect, it, vi } from "vitest";
import appConfig from "../app.config";
import { clearOfflineDraftOutbox } from "../lib/offline-draft-outbox";
import {
  createTextOutbox,
  invalidateTextOutboxes,
  type TextOutboxStorage,
} from "../lib/text-outbox";
import { operationIdOf } from "../lib/receipt-write-client";
import {
  createHttpClientErrorReporter,
  reportClientError,
  setClientErrorReporter,
} from "../lib/error-reporter";
import { LOCALE_STORAGE_KEY, getLocale, setLocale } from "../lib/i18n";
import { createHttpAgeVerifier } from "../server/age-verification";
import { createHttpServerErrorReporter } from "../server/log";
import { createSupabaseStorageOperatorDelete } from "../server/storage";

describe("Supabase storage operator delete adapter", () => {
  it("rejects empty or path-traversal keys and missing operator keys before any network call", async () => {
    const del = createSupabaseStorageOperatorDelete();
    const signal = new AbortController().signal;
    await expect(
      del({ storageKey: "../secret", operatorKey: "op-key", signal }),
    ).rejects.toThrow(/invalid/i);
    await expect(
      del({
        storageKey: "social-encrypted/1/a.jpg.enc",
        operatorKey: "  ",
        signal,
      }),
    ).rejects.toThrow(/operator key/i);
  });
});

describe("HTTP age verifier and HTTP error reporters", () => {
  it("verifies age via HTTPS provider endpoint and fails closed to pending on network or non-200 responses", async () => {
    expect(() =>
      createHttpAgeVerifier({ endpointUrl: "http://insecure.example/verify" }),
    ).toThrow(/https:/);

    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ status: "verified" }), { status: 200 }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ status: "rejected", message: "ID check failed" }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(new Response("error", { status: 503 }));

    const verifier = createHttpAgeVerifier({
      endpointUrl: "https://verifier.example/v1/check",
      bearerSecret: "secret-token",
      method: "yoti_webhook",
      fetchImpl: fetchMock,
    });

    expect(verifier.method).toBe("yoti_webhook");
    await expect(
      verifier.verify({ userId: 10, dateOfBirth: "2000-01-01", band: "adult" }),
    ).resolves.toEqual({ status: "verified" });
    await expect(
      verifier.verify({ userId: 10, dateOfBirth: "2000-01-01", band: "adult" }),
    ).resolves.toEqual({ status: "rejected", message: "ID check failed" });
    await expect(
      verifier.verify({ userId: 10, dateOfBirth: "2000-01-01", band: "adult" }),
    ).resolves.toEqual({ status: "pending" });
  });

  it("posts sanitized error events over HTTPS for both client and server reporters", () => {
    expect(() =>
      createHttpClientErrorReporter("http://insecure.example"),
    ).toThrow(/https:/);
    expect(() =>
      createHttpServerErrorReporter("http://insecure.example"),
    ).toThrow(/https:/);

    const clientFetch = vi.fn<typeof fetch>().mockResolvedValue(new Response());
    setClientErrorReporter(
      createHttpClientErrorReporter(
        "https://errors.example/client",
        clientFetch,
      ),
    );
    reportClientError(new RangeError("secret"), {
      boundary: "feed",
      fatal: false,
    });
    expect(clientFetch).toHaveBeenCalledOnce();
    setClientErrorReporter(null);

    const serverFetch = vi.fn<typeof fetch>().mockResolvedValue(new Response());
    const serverReporter = createHttpServerErrorReporter(
      "https://errors.example/server",
      serverFetch,
    );
    serverReporter("db.query_failed", { status: 503 });
    expect(serverFetch).toHaveBeenCalledOnce();
  });
});

describe("actor-scoped offline draft outbox, locale persistence, and Universal/App Links", () => {
  beforeEach(() => {
    clearOfflineDraftOutbox();
    setLocale("en");
  });

  it("queues, isolates per actor, and flushes offline drafts in FIFO order", async () => {
    const records = new Map<number, string>();
    const storage: TextOutboxStorage = {
      durability: "native-secure-store",
      read: async (id) => records.get(id) ?? null,
      write: async (id, value) => {
        records.set(id, value);
      },
      clear: async (id) => {
        records.delete(id);
      },
    };
    const actor = { actorId: 7, credentialGeneration: 1 };
    const box = createTextOutbox({ actor, currentActor: () => actor, storage });
    const other = { actorId: 8, credentialGeneration: 2 };
    const otherBox = createTextOutbox({
      actor: other,
      currentActor: () => other,
      storage,
    });
    await box.enqueue("operation-storage-00001", {
      kind: "post",
      text: "Hello world",
      circleId: 3,
    });
    await box.enqueue("operation-storage-00002", {
      kind: "comment",
      postId: 5,
      text: "Second",
    });
    expect(await otherBox.list()).toEqual([]);
    expect(await box.list()).toHaveLength(2); // Actor B never wipes Actor A's queue merely by reading.
    const delivered: string[] = [];
    const result = await box.replay({
      reconcile: async (input) => ({
        kind: input.kind,
        operationId: operationIdOf(input),
        status: "absent",
        entityId: null,
      }),
      send: async (input) => {
        const id = operationIdOf(input);
        if (id.endsWith("2")) throw new Error("still offline");
        delivered.push(id);
        return {
          receipt: {
            kind: input.kind,
            operationId: id,
            status: "committed",
            entityId: 1,
          },
        };
      },
    });
    expect(result).toEqual({ settled: 1, remaining: 1 });
    expect(delivered).toEqual(["operation-storage-00001"]);
    expect((await box.list()).map((item) => item.operationId)).toEqual([
      "operation-storage-00002",
    ]);
    await invalidateTextOutboxes();
  });

  it("persists the selected locale when window.localStorage is available", () => {
    const store = new Map<string, string>();
    vi.stubGlobal("window", {
      localStorage: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => store.set(k, v),
      },
    });
    setLocale("es");
    expect(getLocale()).toBe("es");
    expect(store.get(LOCALE_STORAGE_KEY)).toBe("es");
    vi.unstubAllGlobals();
  });

  it("declares iOS Universal Links and Android HTTPS App Links for circles, live, and chat", () => {
    expect(appConfig.ios?.associatedDomains).toEqual(["applinks:vibie.social"]);
    const filters = appConfig.android?.intentFilters ?? [];
    expect(filters).toHaveLength(2);
    const [schemeFilter, httpsFilter] = filters;
    // The custom scheme stays in its own, unverified filter.
    expect(schemeFilter?.autoVerify).toBeUndefined();
    expect(schemeFilter?.data).toEqual([{ scheme: appConfig.scheme }]);
    // The verified filter holds only https for the link host: Android combines
    // every data element of one filter, so nothing else may share it.
    expect(httpsFilter?.autoVerify).toBe(true);
    expect(httpsFilter?.data).toEqual([
      { scheme: "https", host: "vibie.social", pathPrefix: "/circle/" },
      { scheme: "https", host: "vibie.social", pathPrefix: "/live/" },
      { scheme: "https", host: "vibie.social", pathPrefix: "/chat/" },
    ]);
    for (const filter of filters) {
      const data = [filter.data ?? []].flat();
      if (data.some((entry) => entry.scheme === "https")) {
        expect(data.every((entry) => entry.scheme === "https")).toBe(true);
        expect(data.every((entry) => entry.host === "vibie.social")).toBe(true);
      }
      expect(data.some((entry) => entry.host === "*")).toBe(false);
    }
  });
});

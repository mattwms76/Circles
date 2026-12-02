import { QueryClient } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";

const rnMock = vi.hoisted(() => ({
  hasFlatList: true,
  lastFlatListProps: null as Record<string, unknown> | null,
}));

function MockFlatList(props: Record<string, unknown>) {
  rnMock.lastFlatListProps = props;
  return null;
}

vi.mock("react-native", () => ({
  Platform: { OS: "ios" },
  View: "View",
  get FlatList() {
    return rnMock.hasFlatList ? MockFlatList : undefined;
  },
}));

const { VirtualList } = await import("../components/virtual-list");
const { resetActorScopedClientState } = await import("../lib/actor-boundary");
const {
  attachOfflineQueryCache,
  clearOfflineQueryCache,
  hydrateOfflineQueryCache,
  isAllowedOfflineQueryKey,
  OFFLINE_CACHE_MAX_AGE_MS,
  saveOfflineQueryCache,
} = await import("../lib/offline-query-cache");
const { completeNativeLoginTransition } =
  await import("../hooks/native-login-transition");

describe("VirtualList", () => {
  it("delegates to FlatList with windowed batching on native/web runtimes and falls back cleanly", () => {
    rnMock.hasFlatList = true;
    rnMock.lastFlatListProps = null;
    const rendered: string[] = [];
    const items = [
      { id: 1, title: "First" },
      { id: 2, title: "Second" },
    ];
    const element = VirtualList({
      data: items,
      keyExtractor: (item) => String(item.id),
      renderItem: (item) => {
        rendered.push(item.title);
        return null;
      },
    });
    expect(element).toBeTruthy();
    expect((element.type as { name?: string })?.name).toBe("MockFlatList");

    // Also exercise the fallback path when FlatList is absent in a lightweight mock.
    rnMock.hasFlatList = false;
    const fallback = VirtualList({
      data: items,
      keyExtractor: (item) => String(item.id),
      renderItem: (item) => {
        rendered.push(item.title);
        return null;
      },
    });
    expect(fallback).toBeTruthy();
    expect(rendered).toEqual(["First", "Second"]);
  });
});

describe("actor-scoped offline query cache", () => {
  beforeEach(() => {
    clearOfflineQueryCache();
  });

  it("allowlists only public/browse social read queries and rejects auth, messages, live, and safety", () => {
    expect(
      isAllowedOfflineQueryKey([["social", "feedPage"], { input: {} }]),
    ).toBe(true);
    expect(isAllowedOfflineQueryKey([["social", "circles"], {}])).toBe(true);
    expect(isAllowedOfflineQueryKey([["auth", "me"]])).toBe(false);
    expect(isAllowedOfflineQueryKey([["social", "messages"], { id: 1 }])).toBe(
      false,
    );
    expect(isAllowedOfflineQueryKey([["live", "list"]])).toBe(false);
    expect(isAllowedOfflineQueryKey([["safety", "adminQueue"]])).toBe(false);
  });

  it("persists and hydrates allowlisted queries for the same actor only", () => {
    const now = 1_700_000_000_000;
    const sourceClient = new QueryClient();
    const feedKey = [["social", "feedPage"], { filter: "for-you" }] as const;
    const secretKey = [["social", "messages"], { conversationId: 9 }] as const;
    sourceClient.setQueryData(
      feedKey,
      { items: [{ id: 10 }] },
      { updatedAt: now },
    );
    sourceClient.setQueryData(secretKey, [{ id: 99, text: "private" }], {
      updatedAt: now,
    });

    expect(saveOfflineQueryCache(sourceClient, 7, now)).toBe(true);

    // Different actor cannot hydrate Actor 7's cache, and mismatch wipes the snapshot.
    const otherActorClient = new QueryClient();
    expect(hydrateOfflineQueryCache(otherActorClient, 8, now + 1_000)).toBe(0);
    expect(otherActorClient.getQueryData(feedKey)).toBeUndefined();

    // Re-save for Actor 7 and hydrate for Actor 7 within TTL.
    saveOfflineQueryCache(sourceClient, 7, now);
    const sameActorClient = new QueryClient();
    expect(hydrateOfflineQueryCache(sameActorClient, 7, now + 5_000)).toBe(1);
    expect(sameActorClient.getQueryData(feedKey)).toEqual({
      items: [{ id: 10 }],
    });
    expect(sameActorClient.getQueryData(secretKey)).toBeUndefined();
  });

  it("refuses expired snapshots and wipes the snapshot on actor boundary reset", async () => {
    const now = 1_700_000_000_000;
    const client = new QueryClient();
    const feedKey = [["social", "feedPage"], { filter: "for-you" }] as const;
    client.setQueryData(feedKey, { items: [{ id: 1 }] }, { updatedAt: now });
    saveOfflineQueryCache(client, 7, now);

    const expiredClient = new QueryClient();
    expect(
      hydrateOfflineQueryCache(
        expiredClient,
        7,
        now + OFFLINE_CACHE_MAX_AGE_MS + 1,
      ),
    ).toBe(0);

    await resetActorScopedClientState(client);
    const afterResetClient = new QueryClient();
    expect(hydrateOfflineQueryCache(afterResetClient, 7)).toBe(0);
  });

  it("detaches the writer subscription synchronously on reset and refuses writes when the current actor mismatches", async () => {
    const now = 1_700_000_000_000;
    const client = new QueryClient();
    const feedKey = [["social", "feedPage"], { filter: "for-you" }] as const;
    let activeActor: number | null = 7;
    attachOfflineQueryCache(client, 7, () => activeActor);

    client.setQueryData(feedKey, { items: [{ id: 100 }] }, { updatedAt: now });
    const verifyClient = new QueryClient();
    expect(hydrateOfflineQueryCache(verifyClient, 7)).toBe(1);

    // Simulate account switch before effect cleanup: resetActorScopedClientState synchronously
    // detaches the subscription so a late query update cannot write Actor B's data under Actor 7.
    await resetActorScopedClientState(client);
    client.setQueryData(
      feedKey,
      { items: [{ id: 200 }] },
      { updatedAt: now + 50 },
    );

    const afterResetClient = new QueryClient();
    expect(hydrateOfflineQueryCache(afterResetClient, 7)).toBe(0);

    // Even if attached before reset, a getter mismatch aborts the write and wipes the cache.
    attachOfflineQueryCache(client, 7, () => activeActor);
    activeActor = 8;
    client.setQueryData(
      feedKey,
      { items: [{ id: 300 }] },
      { updatedAt: now + 200 },
    );
    expect(hydrateOfflineQueryCache(new QueryClient(), 7)).toBe(0);
  });

  it("deletes expired snapshots on read and wipes the offline cache during completeNativeLoginTransition", async () => {
    const now = 1_700_000_000_000;
    const client = new QueryClient();
    const feedKey = [["social", "feedPage"], { filter: "for-you" }] as const;
    client.setQueryData(feedKey, { items: [{ id: 1 }] }, { updatedAt: now });
    saveOfflineQueryCache(client, 7, now);

    // Reading after expiry deletes the snapshot, so a clock rewind or later read finds nothing.
    expect(
      hydrateOfflineQueryCache(
        new QueryClient(),
        7,
        now + OFFLINE_CACHE_MAX_AGE_MS + 1,
      ),
    ).toBe(0);
    expect(hydrateOfflineQueryCache(new QueryClient(), 7, now + 100)).toBe(0);

    // Re-save and verify completeNativeLoginTransition wipes the offline cache too.
    saveOfflineQueryCache(client, 7, now);
    await completeNativeLoginTransition({
      queryClient: client,
      resetLoginModal: () => undefined,
      resetSigning: () => undefined,
      clearCachedUser: async () => undefined,
      clearPrivateImageCaches: async () => undefined,
      invalidateAuth: async () => undefined,
      refetchAuth: async () => ({ data: { id: 8 } }),
    });
    expect(hydrateOfflineQueryCache(new QueryClient(), 7, now + 100)).toBe(0);
  });
});

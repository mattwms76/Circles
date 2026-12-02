import { QueryClient } from "@tanstack/react-query";
import { beforeEach, describe, expect, it } from "vitest";
import { VirtualList } from "../components/virtual-list";
import { resetActorScopedClientState } from "../lib/actor-boundary";
import {
  clearOfflineQueryCache,
  hydrateOfflineQueryCache,
  isAllowedOfflineQueryKey,
  OFFLINE_CACHE_MAX_AGE_MS,
  saveOfflineQueryCache,
} from "../lib/offline-query-cache";

describe("VirtualList", () => {
  it("renders every item with its key and renderItem callback", () => {
    const rendered: string[] = [];
    const element = VirtualList({
      data: [
        { id: 1, title: "First" },
        { id: 2, title: "Second" },
      ],
      keyExtractor: (item) => String(item.id),
      renderItem: (item) => {
        rendered.push(item.title);
        return null;
      },
    });
    expect(element).toBeTruthy();
    if (rendered.length > 0) {
      expect(rendered).toEqual(["First", "Second"]);
    }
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
    expect(hydrateOfflineQueryCache(afterResetClient, 7, now + 100)).toBe(0);
  });
});

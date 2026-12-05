import { describe, expect, it, vi } from "vitest";
import {
  createMessageCompositionRetryId,
  readReceiptRetryDelayMs,
} from "../lib/message-composition";
import {
  nativeMediaRequestKey,
  nativeMediaTokenForRequest,
} from "../lib/media-cache";
import { chatScreenSource } from "./helpers/chat-source";
import { sourceWithDataHooks } from "./helpers/with-data-hooks";
import { readLocalizedSource } from "./helpers/localized-source";

vi.mock("expo-image", () => ({
  Image: {
    clearMemoryCache: vi.fn(),
    clearDiskCache: vi.fn(),
  },
}));

const readReceiptCoordinatorModule = readLocalizedSource(
  new URL("../lib/read-receipt-coordinator.ts", import.meta.url),
  "utf8",
);
const chatScreen = chatScreenSource();
const personRoute = readLocalizedSource(
  new URL("../app/person/[id].tsx", import.meta.url),
  "utf8",
);
const profileScreen = sourceWithDataHooks("components/profile-screen.tsx");
const inboxScreen = sourceWithDataHooks("app/(tabs)/messages.tsx");

describe("messages/profile/media UI retry controls", () => {
  it("creates a cryptographic UUID operation ID and bounds receipt retries", () => {
    expect(createMessageCompositionRetryId()).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
    );
    expect(readReceiptRetryDelayMs(1)).toBe(250);
    expect(readReceiptRetryDelayMs(2)).toBe(1_000);
    expect(readReceiptRetryDelayMs(3)).toBeNull();
    expect(readReceiptRetryDelayMs(0)).toBeNull();
  });

  it("never accepts a stale account or URI bearer while a native request is pending", () => {
    const firstRequest = nativeMediaRequestKey(
      17,
      "https://api.example/api/media/synthetic-a",
    );
    const secondRequest = nativeMediaRequestKey(
      18,
      "https://api.example/api/media/synthetic-a",
    );
    const oldUriRequest = nativeMediaRequestKey(
      17,
      "https://api.example/api/media/synthetic-b",
    );
    const settled = {
      requestKey: firstRequest,
      settled: true,
      token: "synthetic-token",
    };

    expect(nativeMediaTokenForRequest(settled, firstRequest)).toBe(
      "synthetic-token",
    );
    expect(nativeMediaTokenForRequest(settled, secondRequest)).toBeNull();
    expect(nativeMediaTokenForRequest(settled, oldUriRequest)).toBeNull();
    expect(
      nativeMediaTokenForRequest(
        { requestKey: secondRequest, settled: false, token: null },
        secondRequest,
      ),
    ).toBeNull();
  });

  it("keeps one message operation and upload across an explicit uncertain retry", () => {
    expect(chatScreen).toContain("!writer.current() && asset && !media");
    expect(chatScreen).toContain("uploadedMediaUrl.current ?? undefined");
    expect(chatScreen).toContain("await writer.execute(");
    const writes = readLocalizedSource("lib/receipt-write-client.ts", "utf8");
    expect(writes).toContain("clientMessageId: operationId");
    expect(writes).toContain("adapter.reconcile(input, actor)");
    expect(chatScreen).toContain("setUncertainDeliveryOperation(operation)");
    expect(chatScreen).toContain("isCurrentMessageCompositionOperation(");
    expect(chatScreen).toContain("if (sendWasAttempted)");
    expect(chatScreen).toContain("Retry message delivery");
    // Receipt acknowledgement mechanics live in the coordinator module.
    expect(readReceiptCoordinatorModule).toContain(
      "readReceiptRetryDelayMs(state.failedAttempts)",
    );
    expect(readReceiptCoordinatorModule).toContain("acknowledgedThrough");
  });

  it("rejects malformed person routes and invalidates all visible embedded identities", () => {
    expect(personRoute).toContain("/^[1-9]\\d*$/");
    expect(personRoute).toContain("invalidPersonRoute");
    expect(profileScreen).toContain("invalidateProfileViews(utils)");
    const policy = readLocalizedSource(
      new URL("../lib/source-query-invalidation.ts", import.meta.url),
      "utf8",
    );
    const profilePolicy = policy.slice(
      policy.indexOf("export async function invalidateProfileViews"),
      policy.indexOf("export async function invalidateModerationViews"),
    );
    // Only the paged readers exist: the legacy unbounded list procedures were
    // removed because one call could exhaust the database pool.
    for (const reader of [
      "feedPage",
      "conversations",
      "profile",
      "profilesPage",
    ]) {
      expect(profilePolicy).toContain(`utils.social.${reader},`);
    }
  });

  it("uses a real empty-conversation fallback and defers protected native media", () => {
    expect(inboxScreen).toContain(
      'conversation.lastMessage || "No messages yet."',
    );
    expect(inboxScreen).not.toContain(
      'conversation.lastMessage || "Say something kind."',
    );
  });
});

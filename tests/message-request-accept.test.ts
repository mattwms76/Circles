import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  filterNotifiableRecipients: vi.fn(),
  notifyUserPush: vi.fn(),
  publishRealtime: vi.fn(),
}));

vi.mock("../server/dm-safety-service", () => ({
  filterNotifiableRecipients: mocks.filterNotifiableRecipients,
}));
vi.mock("../server/push-notifications", () => ({
  notifyUserPush: mocks.notifyUserPush,
}));
vi.mock("../server/realtime-bus", () => ({
  publishRealtime: mocks.publishRealtime,
}));
vi.mock("../server/require-db", () => ({
  requireDb: async () => ({
    transaction: async (fn: (tx: object) => Promise<unknown>) => fn({}),
  }),
}));

vi.mock("../server/activity-events", () => ({
  recordMessageRequestAcceptedActivity: vi.fn(async () => true),
}));

const { notifyMessageRequestAccepted } =
  await import("../server/message-request-accept");

const input = { accepterId: 1, senderId: 2, conversationId: 9 };

describe("notifyMessageRequestAccepted", () => {
  beforeEach(() => vi.clearAllMocks());

  it("refreshes the sender's inbox and sends a push routed to the conversation", async () => {
    mocks.filterNotifiableRecipients.mockResolvedValue([2]);
    await notifyMessageRequestAccepted(input);
    expect(mocks.publishRealtime).toHaveBeenCalledWith(2, {
      type: "message",
      conversationId: 9,
    });
    expect(mocks.publishRealtime).toHaveBeenCalledWith(2, { type: "activity" });
    expect(mocks.notifyUserPush).toHaveBeenCalledWith(
      2,
      expect.objectContaining({
        data: {
          kind: "message_request_accepted",
          conversationId: "9",
        },
      }),
    );
  });

  it("stays silent when the sender cannot be notified", async () => {
    mocks.filterNotifiableRecipients.mockResolvedValue([]);
    await notifyMessageRequestAccepted(input);
    expect(mocks.publishRealtime).not.toHaveBeenCalled();
    expect(mocks.notifyUserPush).not.toHaveBeenCalled();
  });

  it("never throws if the nudge fails", async () => {
    mocks.filterNotifiableRecipients.mockRejectedValue(new Error("db down"));
    await expect(notifyMessageRequestAccepted(input)).resolves.toBeUndefined();
  });
});

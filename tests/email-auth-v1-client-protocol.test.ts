import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  EMAIL_AUTH_ROUTES,
  type EmailAuthFailureCode,
} from "../shared/email-auth-contract";
import { EMAIL_AUTH_FAILURE_MESSAGES } from "../lib/email-auth-recovery";

const mocks = vi.hoisted(() => ({
  apiCall: vi.fn(),
  platform: { OS: "web" },
  setSessionToken: vi.fn(),
}));
vi.mock("react-native", () => ({ Platform: mocks.platform }));
vi.mock("@/lib/_core/api", () => ({ apiCall: mocks.apiCall }));
vi.mock("@/lib/_core/auth", () => ({ setSessionToken: mocks.setSessionToken }));
const client = await import("../lib/email-auth-client");
const delivery = { success: true, delivery: "requested" } as const;
const updated = {
  success: true,
  signInRequired: true,
  sessionsRevoked: true,
} as const;
const bodies = [
  {
    endpoint: EMAIL_AUTH_ROUTES.resendConfirmation,
    input: { email: "member@example.test" },
    response: delivery,
    run: () => client.resendConfirmationEmail("member@example.test"),
  },
  {
    endpoint: EMAIL_AUTH_ROUTES.requestPasswordReset,
    input: { email: "member@example.test" },
    response: delivery,
    run: () => client.requestPasswordReset("member@example.test"),
  },
  {
    endpoint: EMAIL_AUTH_ROUTES.completePasswordReset,
    input: { accessToken: "memory-only-token", password: "private-password" },
    response: updated,
    run: () =>
      client.completePasswordReset({
        accessToken: "memory-only-token",
        password: "private-password",
      }),
  },
  {
    endpoint: EMAIL_AUTH_ROUTES.changePassword,
    input: {
      email: "member@example.test",
      currentPassword: "old-private-password",
      newPassword: "private-password",
    },
    response: updated,
    run: () =>
      client.changePassword({
        email: "member@example.test",
        currentPassword: "old-private-password",
        newPassword: "private-password",
      }),
  },
];

beforeEach(async () => {
  await client.cancelAndDrainEmailAuthRequests();
  mocks.apiCall.mockReset();
  mocks.setSessionToken.mockReset();
  mocks.platform.OS = "web";
});
afterEach(async () => {
  await client.cancelAndDrainEmailAuthRequests();
  vi.useRealTimers();
});

describe("email auth v1 request protocol", () => {
  it.each(bodies)(
    "posts only the contract body to $endpoint for web, iOS and Android",
    async ({ endpoint, input, response, run }) => {
      for (const platform of ["web", "ios", "android"]) {
        mocks.platform.OS = platform;
        mocks.apiCall.mockResolvedValueOnce(response);
        await expect(run()).resolves.toEqual(response);
        expect(mocks.apiCall).toHaveBeenLastCalledWith(
          endpoint,
          expect.objectContaining({
            method: "POST",
            body: JSON.stringify({
              ...input,
              client: platform === "web" ? "web" : "native",
            }),
            signal: expect.any(AbortSignal),
          }),
        );
      }
      expect(mocks.setSessionToken).not.toHaveBeenCalled();
    },
  );

  it.each(Object.keys(EMAIL_AUTH_FAILURE_MESSAGES) as EmailAuthFailureCode[])(
    "maps %s to owned copy without provider details, passwords or reset tokens",
    async (code) => {
      mocks.apiCall.mockRejectedValueOnce({
        code,
        message: "private-password memory-only-token provider response",
      });
      const failure = await client
        .completePasswordReset({
          accessToken: "memory-only-token",
          password: "private-password",
        })
        .catch((error: unknown) => error);
      expect(failure).toBeInstanceOf(client.EmailAuthClientError);
      expect(failure).toMatchObject({
        code,
        message: EMAIL_AUTH_FAILURE_MESSAGES[code],
      });
      expect(String(failure)).not.toMatch(
        /private-password|memory-only-token|provider response/,
      );
      expect(JSON.stringify(failure)).not.toMatch(
        /private-password|memory-only-token/,
      );
      expect(client.emailAuthErrorMessage(code)).toBe(
        EMAIL_AUTH_FAILURE_MESSAGES[code],
      );
    },
  );

  it.each(bodies)(
    "redacts unknown failures from $endpoint",
    async ({ run }) => {
      mocks.apiCall.mockRejectedValueOnce(
        new Error("private-password memory-only-token"),
      );
      await expect(run()).rejects.toMatchObject({
        code: "UNAVAILABLE",
        message: EMAIL_AUTH_FAILURE_MESSAGES.UNAVAILABLE,
      });
    },
  );

  it("keeps email-not-confirmed and registration-closed categories through existing credentials helpers", async () => {
    mocks.apiCall.mockRejectedValueOnce({ code: "EMAIL_NOT_CONFIRMED" });
    await expect(
      client.signInWithEmailPassword("member@example.test", "private-password"),
    ).rejects.toMatchObject({ code: "EMAIL_NOT_CONFIRMED" });
    mocks.apiCall.mockRejectedValueOnce({ code: "REGISTRATION_CLOSED" });
    await expect(
      client.signUpWithEmailPassword("member@example.test", "private-password"),
    ).rejects.toMatchObject({ code: "REGISTRATION_CLOSED" });
  });

  it("rejects malformed success DTOs and preserves a truthful sessionsRevoked=false result", async () => {
    mocks.apiCall.mockResolvedValueOnce({ success: true });
    await expect(
      client.requestPasswordReset("member@example.test"),
    ).rejects.toMatchObject({ code: "UNAVAILABLE" });
    mocks.apiCall.mockResolvedValueOnce({ ...updated, sessionsRevoked: "yes" });
    await expect(
      client.changePassword({
        email: "member@example.test",
        currentPassword: "private-password",
        newPassword: "new-password",
      }),
    ).rejects.toMatchObject({ code: "UNAVAILABLE" });
    mocks.apiCall.mockResolvedValueOnce({ ...updated, sessionsRevoked: false });
    await expect(
      client.completePasswordReset({
        accessToken: "memory-only-token",
        password: "new-password",
      }),
    ).resolves.toEqual({ ...updated, sessionsRevoked: false });
  });

  it("cancels recovery HTTP on drain and rejects a late completed reset without writing credentials", async () => {
    let finish!: (value: unknown) => void;
    mocks.apiCall.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    const pending = client.completePasswordReset({
      accessToken: "memory-only-token",
      password: "private-password",
    });
    const options = mocks.apiCall.mock.calls[0]?.[1] as RequestInit;
    await client.cancelAndDrainEmailAuthRequests();
    expect(options.signal?.aborted).toBe(true);
    finish(updated);
    await expect(pending).rejects.toMatchObject({
      code: "REQUEST_NOT_ACCEPTED",
    });
    expect(mocks.setSessionToken).not.toHaveBeenCalled();
  });

  it("aborts a bounded recovery request and clears its timeout on disposal", async () => {
    vi.useFakeTimers();
    mocks.apiCall.mockImplementationOnce(
      (_endpoint: string, options: RequestInit) =>
        new Promise((_resolve, reject) => {
          options.signal?.addEventListener("abort", () =>
            reject(new Error("private-password")),
          );
        }),
    );
    const pending = client.requestPasswordReset("member@example.test");
    const rejected = expect(pending).rejects.toMatchObject({
      code: "UNAVAILABLE",
    });
    await vi.advanceTimersByTimeAsync(15_000);
    await rejected;
    expect(vi.getTimerCount()).toBe(0);
  });
});

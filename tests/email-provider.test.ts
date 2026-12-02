import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  EMAIL_AUTH_TIMEOUT_MS,
  MAX_PROVIDER_RESPONSE_BYTES,
  emailAuthInternals,
} from "../server/_core/email-auth";

const SUPABASE_AUTH_URL = "https://exampleprojectref000.supabase.co";
const config = {
  authUrl: SUPABASE_AUTH_URL,
  publishableKey: "sb_publishable_synthetic_deadline_fixture_only",
};
const email = "deadline@example.test";
const password = "synthetic-password";
const subject = "4a8b4821-a2bf-4a84-8dd7-e9f2723e5eb1";
const encoder = new TextEncoder();

function json(value: unknown) {
  return new Response(JSON.stringify(value));
}

function streamed(
  options: {
    status?: number;
    length?: number;
    chunk?: Uint8Array;
    drip?: boolean;
    stuckCancel?: boolean;
  } = {},
) {
  let interval: ReturnType<typeof setInterval> | undefined;
  const cancel = vi.fn(() => {
    if (interval) clearInterval(interval);
    if (options.stuckCancel) return new Promise<void>(() => undefined);
  });
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      if (options.chunk) controller.enqueue(options.chunk);
      if (options.drip) {
        interval = setInterval(
          () => controller.enqueue(encoder.encode(" ")),
          100,
        );
      }
    },
    cancel,
  });
  const response = new Response(body, {
    status: options.status ?? 200,
    headers: options.length ? { "content-length": String(options.length) } : {},
  });
  return { response, cancel };
}

function outcome<T>(promise: Promise<T>) {
  return promise.then(
    (value) => ({ value, error: undefined }),
    (error: unknown) => ({ value: undefined, error }),
  );
}

function passwordAuth(fetchImpl: typeof fetch, signal?: AbortSignal) {
  return emailAuthInternals.authenticateSupabasePassword(
    fetchImpl,
    config,
    email,
    password,
    signal,
  );
}

describe("AUTH-03 end-to-end provider deadline", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
  });

  it.each([false, true])(
    "bounds a settings body after immediate headers, including drip=%s",
    async (drip) => {
      const fixture = streamed({ drip });
      let signal: AbortSignal | undefined;
      const fetchImpl = vi.fn(async (_input, init) => {
        signal = init?.signal as AbortSignal;
        expect(init?.redirect).toBe("error");
        expect(String(_input)).toBe(`${SUPABASE_AUTH_URL}/auth/v1/settings`);
        return fixture.response;
      }) as typeof fetch;
      const result = outcome(
        emailAuthInternals.providerEmailAvailability(fetchImpl, config, 0),
      );
      await vi.advanceTimersByTimeAsync(EMAIL_AUTH_TIMEOUT_MS - 1);
      expect(signal?.aborted).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      expect((await result).value).toBe(false);
      expect(signal?.aborted).toBe(true);
      expect(fixture.cancel).toHaveBeenCalledTimes(1);
      expect(fixture.response.body?.locked).toBe(false);
      expect(vi.getTimerCount()).toBe(0);
    },
  );

  it("does not reset the deadline when delayed headers arrive", async () => {
    const fixture = streamed();
    const fetchImpl = vi.fn(
      () =>
        new Promise<Response>((resolve) =>
          setTimeout(() => resolve(fixture.response), 6_000),
        ),
    ) as typeof fetch;
    const result = outcome(passwordAuth(fetchImpl));
    await vi.advanceTimersByTimeAsync(EMAIL_AUTH_TIMEOUT_MS);
    expect((await result).error).toMatchObject({
      name: "ProviderTransportError",
    });
    expect(fixture.cancel).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("bounds a fetch that never returns headers and ignores AbortSignal", async () => {
    let signal: AbortSignal | undefined;
    const fetchImpl = vi.fn((_input, init) => {
      signal = init?.signal as AbortSignal;
      return new Promise<Response>(() => undefined);
    }) as typeof fetch;
    const result = outcome(passwordAuth(fetchImpl));
    await vi.advanceTimersByTimeAsync(EMAIL_AUTH_TIMEOUT_MS);
    expect((await result).error).toMatchObject({
      name: "ProviderTransportError",
    });
    expect(signal?.aborted).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("disposes late headers from a fetch that ignored timeout cancellation", async () => {
    const fixture = streamed();
    let resolve!: (response: Response) => void;
    const fetchImpl = vi.fn(
      () =>
        new Promise<Response>((done) => {
          resolve = done;
        }),
    ) as typeof fetch;
    const result = outcome(passwordAuth(fetchImpl));
    await vi.advanceTimersByTimeAsync(EMAIL_AUTH_TIMEOUT_MS);
    expect((await result).error).toMatchObject({
      name: "ProviderTransportError",
    });
    resolve(fixture.response);
    await vi.advanceTimersByTimeAsync(0);
    expect(fixture.cancel).toHaveBeenCalledOnce();
    expect(fixture.response.body?.locked).toBe(false);
  });

  it.each(["token", "user"])(
    "bounds the %s body and never returns an unverified identity",
    async (stage) => {
      const fixture = streamed();
      const fetchImpl = vi.fn(async (input) => {
        if (stage === "user" && String(input).includes("/token?")) {
          return json({
            access_token: "synthetic-provider-token-not-an-app-session",
          });
        }
        return fixture.response;
      }) as typeof fetch;
      const result = outcome(passwordAuth(fetchImpl));
      await vi.advanceTimersByTimeAsync(EMAIL_AUTH_TIMEOUT_MS);
      expect((await result).error).toMatchObject({
        name: "ProviderTransportError",
      });
      expect(fixture.cancel).toHaveBeenCalledOnce();
      expect(fetchImpl).toHaveBeenCalledTimes(stage === "token" ? 1 : 2);
    },
  );

  it.each([200, 400, 429, 500])(
    "bounds signup body consumption/disposal for HTTP %s",
    async (status) => {
      const fixture = streamed({ status, stuckCancel: status !== 400 });
      let signal: AbortSignal | undefined;
      const fetchImpl = vi.fn(async (_input, init) => {
        signal = init?.signal as AbortSignal;
        return fixture.response;
      }) as typeof fetch;
      const result = outcome(
        emailAuthInternals.requestSupabaseSignup(
          fetchImpl,
          config,
          email,
          password,
        ),
      );
      await vi.advanceTimersByTimeAsync(EMAIL_AUTH_TIMEOUT_MS);
      expect((await result).error).toMatchObject({
        name: "ProviderTransportError",
      });
      expect(signal?.aborted).toBe(true);
      expect(fixture.cancel).toHaveBeenCalledOnce();
      expect(fixture.response.body?.locked).toBe(false);
    },
  );

  it.each([false, true])(
    "cancels oversized responses (declared length=%s)",
    async (declared) => {
      const fixture = streamed({
        length: declared ? MAX_PROVIDER_RESPONSE_BYTES + 1 : undefined,
        chunk: declared
          ? undefined
          : new Uint8Array(MAX_PROVIDER_RESPONSE_BYTES + 1),
      });
      let signal: AbortSignal | undefined;
      const fetchImpl = vi.fn(async (_input, init) => {
        signal = init?.signal as AbortSignal;
        return fixture.response;
      }) as typeof fetch;
      const result = await outcome(passwordAuth(fetchImpl));
      expect(result.error).toMatchObject({ name: "ProviderTransportError" });
      expect(signal?.aborted).toBe(true);
      expect(fixture.cancel).toHaveBeenCalledOnce();
      expect(fixture.response.body?.locked).toBe(false);
      expect(vi.getTimerCount()).toBe(0);
    },
  );

  it("accepts complete valid JSON exactly at the existing byte cap", async () => {
    const token = JSON.stringify({
      access_token: "synthetic-provider-token-not-an-app-session",
    });
    const padded =
      token +
      " ".repeat(MAX_PROVIDER_RESPONSE_BYTES - Buffer.byteLength(token));
    const fetchImpl = vi.fn(async (input) =>
      String(input).includes("/token?")
        ? new Response(padded, {
            headers: { "content-length": String(MAX_PROVIDER_RESPONSE_BYTES) },
          })
        : json({
            id: subject,
            email,
            email_confirmed_at: "2026-11-11T00:00:00Z",
          }),
    ) as typeof fetch;
    await expect(passwordAuth(fetchImpl)).resolves.toMatchObject({
      subject,
      email,
    });
    expect(vi.getTimerCount()).toBe(0);
  });

  it("bounds cancellation itself after byte overflow", async () => {
    const fixture = streamed({
      chunk: new Uint8Array(MAX_PROVIDER_RESPONSE_BYTES + 1),
      stuckCancel: true,
    });
    const result = outcome(
      passwordAuth(vi.fn(async () => fixture.response) as typeof fetch),
    );
    await vi.advanceTimersByTimeAsync(EMAIL_AUTH_TIMEOUT_MS);
    expect((await result).error).toMatchObject({
      name: "ProviderTransportError",
    });
    expect(fixture.cancel).toHaveBeenCalledOnce();
    expect(fixture.response.body?.locked).toBe(false);
  });

  it("bounds rejected settings response disposal as well as successful JSON consumption", async () => {
    const fixture = streamed({ status: 503, stuckCancel: true });
    let signal: AbortSignal | undefined;
    const fetchImpl = vi.fn(async (_input, init) => {
      signal = init?.signal as AbortSignal;
      return fixture.response;
    }) as typeof fetch;
    const result = outcome(
      emailAuthInternals.providerEmailAvailability(fetchImpl, config, 0),
    );
    await vi.advanceTimersByTimeAsync(EMAIL_AUTH_TIMEOUT_MS);
    expect((await result).value).toBe(false);
    expect(signal?.aborted).toBe(true);
    expect(fixture.cancel).toHaveBeenCalledOnce();
    expect(fixture.response.body?.locked).toBe(false);
  });

  it("bounds stalled rejected token/user error bodies before interpreting error codes", async () => {
    for (const stage of ["token", "user"]) {
      const fixture = streamed({ status: 401 });
      const fetchImpl = vi.fn(async (input) => {
        if (stage === "user" && String(input).includes("/token?")) {
          return json({
            access_token: "synthetic-provider-token-not-an-app-session",
          });
        }
        return fixture.response;
      }) as typeof fetch;
      const result = outcome(passwordAuth(fetchImpl));
      await vi.advanceTimersByTimeAsync(EMAIL_AUTH_TIMEOUT_MS);
      expect((await result).error).toMatchObject({
        name: "ProviderTransportError",
      });
      expect(fixture.cancel).toHaveBeenCalledOnce();
    }
  });

  it("cancels a stalled reader immediately on caller disconnect, even if cancel acknowledgement stalls", async () => {
    const fixture = streamed({ stuckCancel: true });
    const caller = new AbortController();
    let signal: AbortSignal | undefined;
    const fetchImpl = vi.fn(async (_input, init) => {
      signal = init?.signal as AbortSignal;
      return fixture.response;
    }) as typeof fetch;
    const result = outcome(passwordAuth(fetchImpl, caller.signal));
    await vi.advanceTimersByTimeAsync(0);
    caller.abort();
    expect((await result).error).toMatchObject({
      name: "ProviderTransportError",
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(signal?.aborted).toBe(true);
    expect(fixture.cancel).toHaveBeenCalledOnce();
    expect(fixture.response.body?.locked).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("rejects a pre-disconnected caller before provider work", async () => {
    const caller = new AbortController();
    caller.abort();
    const fetchImpl = vi.fn() as typeof fetch;
    const result = await outcome(passwordAuth(fetchImpl, caller.signal));
    expect(result.error).toMatchObject({ name: "ProviderTransportError" });
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("clears both request deadlines after complete token/user verification", async () => {
    const fetchImpl = vi.fn(async (input) =>
      String(input).includes("/token?")
        ? json({ access_token: "synthetic-provider-token-not-an-app-session" })
        : json({
            id: subject,
            email,
            email_confirmed_at: "2026-11-11T00:00:00Z",
            identities: [{ provider: "email" }],
          }),
    ) as typeof fetch;
    await expect(passwordAuth(fetchImpl)).resolves.toMatchObject({
      subject,
      email,
    });
    expect(vi.getTimerCount()).toBe(0);
    for (const [input, init] of vi.mocked(fetchImpl).mock.calls) {
      expect(new URL(String(input)).origin).toBe(SUPABASE_AUTH_URL);
      expect(init?.redirect).toBe("error");
      expect(init?.signal?.aborted).toBe(false);
    }
  });
});

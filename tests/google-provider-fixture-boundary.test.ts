import { describe, expect, it, vi } from "vitest";
import {
  configuredGoogleProvider,
  exchangeGoogleCode,
  googleFlowSecret,
} from "../server/_core/google-provider";
const config = configuredGoogleProvider({
  NODE_ENV: "test",
  CIRCLES_GOOGLE_AUTH_ENABLED: "true",
  CIRCLES_GOOGLE_CLIENT_ID: "synthetic.apps.googleusercontent.com",
  CIRCLES_GOOGLE_CLIENT_SECRET: "synthetic-provider-secret",
  CIRCLES_GOOGLE_CALLBACK_URI:
    "https://auth.synthetic.invalid/api/auth/google/callback",
  CIRCLES_GOOGLE_FRONTEND_ORIGIN: "https://auth.synthetic.invalid",
})!;
const state = "s".repeat(43);
describe("Google exchange provider fixture contract (doubles only; no Google network)", () => {
  it("pins endpoint/redirect policy/timeout and binds original code to exact callback and S256 verifier", async () => {
    const provider = vi.fn(
      async (url: RequestInfo | URL, init?: RequestInit) => {
        expect(url).toBe("https://oauth2.googleapis.com/token");
        expect(init?.method).toBe("POST");
        expect(init?.redirect).toBe("error");
        expect(init?.signal).toBeInstanceOf(AbortSignal);
        const form = new URLSearchParams(String(init?.body));
        expect(form.get("code")).toBe("synthetic-code");
        expect(form.get("redirect_uri")).toBe(config.callbackUri);
        expect(form.get("grant_type")).toBe("authorization_code");
        expect(form.get("code_verifier")).toBe(googleFlowSecret(state, "pkce"));
        expect(form.has("refresh_token")).toBe(false);
        // No id_token means no call to the remote JWK loader is possible.
        return Response.json({ access_token: "synthetic-provider-bearer" });
      },
    );
    await expect(
      exchangeGoogleCode(config, "synthetic-code", state, provider),
    ).rejects.toThrow("proof unavailable");
    expect(provider).toHaveBeenCalledTimes(1);
  });
  it.each(["", "contains whitespace", "contains\nnewline", "x".repeat(4097)])(
    "rejects invalid authorization code before any provider call",
    async (code) => {
      const provider = vi.fn();
      await expect(
        exchangeGoogleCode(config, code, state, provider),
      ).rejects.toThrow("code not accepted");
      expect(provider).not.toHaveBeenCalled();
    },
  );
  it.each([204, 205, 400, 401, 429, 503])(
    "rejects HTTP %s without manufacturing identity",
    async (status) => {
      await expect(
        exchangeGoogleCode(
          config,
          "synthetic-code",
          state,
          async () => new Response(null, { status }),
        ),
      ).rejects.toThrow("exchange unavailable");
    },
  );
  it("cancels oversize responses and rejects malformed or missing immutable identity before JWK fetch", async () => {
    const cancel = vi.fn();
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array(65537));
      },
      cancel,
    });
    await expect(
      exchangeGoogleCode(
        config,
        "synthetic-code",
        state,
        async () => new Response(stream),
      ),
    ).rejects.toThrow("response unavailable");
    expect(cancel).toHaveBeenCalled();
    await expect(
      exchangeGoogleCode(
        config,
        "synthetic-code",
        state,
        async () => new Response("not-json"),
      ),
    ).rejects.toThrow();
    for (const body of [
      { id_token: null },
      { id_token: 3 },
      { access_token: "synthetic", refresh_token: "synthetic" },
    ])
      await expect(
        exchangeGoogleCode(config, "synthetic-code", state, async () =>
          Response.json(body),
        ),
      ).rejects.toThrow("proof unavailable");
  });
});

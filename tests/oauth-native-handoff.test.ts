import { createCipheriv, createHmac, randomBytes } from "node:crypto";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { ENV } from "../server/_core/env";
import {
  createNativeOAuthHandoff,
  MAX_NATIVE_OAUTH_HANDOFF_LENGTH,
  NATIVE_OAUTH_HANDOFF_TTL_MS,
  readNativeOAuthHandoff,
} from "../server/_core/oauth-native-handoff";
import { fingerprintOAuthPendingStateSecret } from "../server/_core/oauth-pending-state";

vi.hoisted(() => {
  process.env.CIRCLES_SESSION_SECRET =
    "synthetic-native-handoff-unit-test-secret";
});
const flow = fingerprintOAuthPendingStateSecret(
  "original-flow-token-abcdefghijklmnopqrstuvwxyz",
);
const otherFlow = fingerprintOAuthPendingStateSecret(
  "different-flow-token-abcdefghijklmnopqrstuvwxyz",
);
const now = 1_800_000_000_000;
const session = {
  sessionToken: "synthetic-app-session",
  userId: 31,
  openId: "synthetic-actor",
};

// Deliberately bypass the issuer's validator with a test-only server key. This
// proves the decoder checks authenticated payload types/lifetime too, not just
// GCM integrity. It is not a production ticket-minting API.
function authenticatedPayload(
  value: unknown,
  domain = "circles.oauth.native-handoff.v1",
): string {
  const key = createHmac("sha256", ENV.cookieSecret)
    .update(`${domain}.key\0`)
    .update(flow, "ascii")
    .digest();
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from(domain));
  const ciphertext = Buffer.concat([
    cipher.update(JSON.stringify(value)),
    cipher.final(),
  ]);
  return `v1.${Buffer.concat([iv, cipher.getAuthTag(), ciphertext]).toString("base64url")}`;
}
const payload = () => ({
  ...session,
  v: 1,
  issuedAt: now,
  expiresAt: now + NATIVE_OAUTH_HANDOFF_TTL_MS,
});

beforeAll(() => {
  expect(ENV.cookieSecret).toBeTruthy();
});
describe("native OAuth encrypted handoff tickets", () => {
  it("uses randomized AEAD ciphertext bound to the exact original flow fingerprint", () => {
    const ticket = createNativeOAuthHandoff(session, flow, now);
    const second = createNativeOAuthHandoff(session, flow, now);
    expect(ticket).not.toBe(second);
    expect(ticket.length).toBeLessThanOrEqual(MAX_NATIVE_OAUTH_HANDOFF_LENGTH);
    expect(ticket).not.toContain(session.sessionToken);
    expect(ticket).not.toContain(session.openId);
    expect(ticket).not.toContain(flow);
    expect(readNativeOAuthHandoff(ticket, flow, now)).toEqual(session);
    expect(readNativeOAuthHandoff(ticket, flow, now + 1)).toEqual(session);
    expect(readNativeOAuthHandoff(ticket, otherFlow, now)).toBeNull();
    expect(readNativeOAuthHandoff(ticket, "raw-flow-token", now)).toBeNull();
  });
  it("expires at exactly two minutes and rejects tickets issued in the future", () => {
    const ticket = createNativeOAuthHandoff(session, flow, now);
    expect(
      readNativeOAuthHandoff(
        ticket,
        flow,
        now + NATIVE_OAUTH_HANDOFF_TTL_MS - 1,
      ),
    ).toEqual(session);
    expect(
      readNativeOAuthHandoff(ticket, flow, now + NATIVE_OAUTH_HANDOFF_TTL_MS),
    ).toBeNull();
    expect(readNativeOAuthHandoff(ticket, flow, now - 1)).toBeNull();
  });
  it.each([0, 12, 28, 35])(
    "authenticates every IV/tag/ciphertext component (byte %s)",
    (index) => {
      const ticket = createNativeOAuthHandoff(session, flow, now);
      const bytes = Buffer.from(ticket.slice(3), "base64url");
      bytes[index] ^= 1;
      expect(
        readNativeOAuthHandoff(`v1.${bytes.toString("base64url")}`, flow, now),
      ).toBeNull();
    },
  );
  it("does not accept a different cryptographic domain", () => {
    expect(
      readNativeOAuthHandoff(
        authenticatedPayload(payload(), "circles.other-ticket.v1"),
        flow,
        now,
      ),
    ).toBeNull();
  });
  it.each([
    null,
    [],
    {},
    { ...payload(), v: 2 },
    { ...payload(), sessionToken: 1 },
    { ...payload(), sessionToken: "" },
    { ...payload(), sessionToken: "bearer with spaces" },
    { ...payload(), sessionToken: "a".repeat(4_097) },
    { ...payload(), userId: "31" },
    { ...payload(), userId: 0 },
    { ...payload(), userId: 1.2 },
    { ...payload(), openId: null },
    { ...payload(), openId: "" },
    { ...payload(), openId: "a".repeat(65) },
    { ...payload(), issuedAt: String(now) },
    { ...payload(), issuedAt: now + 1 },
    { ...payload(), expiresAt: String(now + 1) },
    { ...payload(), expiresAt: now },
    { ...payload(), expiresAt: now + NATIVE_OAUTH_HANDOFF_TTL_MS + 1 },
  ])(
    "rejects even authenticated payloads with invalid types, identity or lifetime (%#)",
    (value) => {
      expect(
        readNativeOAuthHandoff(authenticatedPayload(value), flow, now),
      ).toBeNull();
    },
  );
  it.each([
    null,
    {},
    [],
    4,
    "",
    "v2.AAAA",
    "v1.AA=",
    "v1.A",
    "v1.AAAA.extra",
    `v1.${"a".repeat(MAX_NATIVE_OAUTH_HANDOFF_LENGTH)}`,
  ])("bounds/rejects malformed wire tickets (%#)", (ticket) => {
    expect(readNativeOAuthHandoff(ticket, flow, now)).toBeNull();
  });
  it("refuses to mint unbounded or invalid sessions", () => {
    expect(() =>
      createNativeOAuthHandoff(
        { ...session, sessionToken: "a".repeat(4_097) },
        flow,
        now,
      ),
    ).toThrow();
    expect(() =>
      createNativeOAuthHandoff({ ...session, userId: -1 }, flow, now),
    ).toThrow();
    expect(() =>
      createNativeOAuthHandoff(session, "invalid-fingerprint", now),
    ).toThrow();
  });
});

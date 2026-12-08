import { describe, expect, it } from "vitest";

import {
  flattenPostMedia,
  POST_EXTRA_MEDIA_MAX,
} from "../shared/post-extra-media";
import {
  circleInvitePath,
  CIRCLE_INVITE_CODE_MIN,
} from "../shared/circle-invites";
import {
  generateTotpSecret,
  otpauthUrl,
  verifyTotpCode,
} from "../server/member-totp";
import { rankPeopleSuggestionScores } from "../server/people-suggestions";
import {
  buildCircleDigestEmail,
  digestEmailConfigured,
} from "../server/circle-digest";
import { localizeForLocale } from "../server/member-locale";
import { videoTrimIssue } from "../lib/video-trim";
import { splitMultiPhotoSelection } from "../lib/multi-photo-selection";
import { createHmac } from "node:crypto";

describe("multi-photo helpers", () => {
  it("flattens primary and extras without duplicates", () => {
    expect(
      flattenPostMedia({
        primary: "/media/social-encrypted/1/a.jpg.enc",
        extras: [
          "/media/social-encrypted/1/b.jpg.enc",
          "/media/social-encrypted/1/a.jpg.enc",
        ],
      }),
    ).toEqual([
      "/media/social-encrypted/1/a.jpg.enc",
      "/media/social-encrypted/1/b.jpg.enc",
    ]);
  });

  it("splits a multi-select into primary + capped extras", () => {
    const assets = Array.from({ length: POST_EXTRA_MEDIA_MAX + 3 }, (_, i) => ({
      uri: `file://${i}.jpg`,
      type: "image",
      mimeType: "image/jpeg",
    }));
    const split = splitMultiPhotoSelection(assets);
    expect(split?.primary.uri).toBe("file://0.jpg");
    expect(split?.extras).toHaveLength(POST_EXTRA_MEDIA_MAX);
  });
});

describe("circle invites", () => {
  it("builds an invite path from a code", () => {
    expect(circleInvitePath("Abcd1234")).toBe("/invite/Abcd1234");
    expect(CIRCLE_INVITE_CODE_MIN).toBe(8);
  });
});

describe("member TOTP", () => {
  it("generates a base32 secret and verifies a matching code", () => {
    const secret = generateTotpSecret();
    expect(secret).toMatch(/^[A-Z2-7]+$/);
    expect(otpauthUrl(secret, "member@example.test")).toContain(
      "otpauth://totp/",
    );

    // Build a code the same way as the server for the current step.
    const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
    let bits = 0;
    let value = 0;
    const bytes: number[] = [];
    for (const char of secret) {
      const idx = alphabet.indexOf(char);
      value = (value << 5) | idx;
      bits += 5;
      if (bits >= 8) {
        bytes.push((value >>> (bits - 8)) & 0xff);
        bits -= 8;
      }
    }
    const key = Buffer.from(bytes);
    const step = Math.floor(Date.now() / 1000 / 30);
    const buf = Buffer.alloc(8);
    buf.writeBigUInt64BE(BigInt(step));
    const digest = createHmac("sha1", key).update(buf).digest();
    const offset = digest[digest.length - 1]! & 0xf;
    const code = String(
      ((digest[offset]! & 0x7f) << 24) |
        ((digest[offset + 1]! & 0xff) << 16) |
        ((digest[offset + 2]! & 0xff) << 8) |
        (digest[offset + 3]! & 0xff),
    )
      .slice(-6)
      .padStart(6, "0");
    expect(verifyTotpCode(secret, code)).toBe(true);
    expect(verifyTotpCode(secret, "000000")).toBe(false);
  });
});

describe("people suggestions ranking", () => {
  it("orders by mutual count then id", () => {
    const scores = new Map([
      [3, 1],
      [9, 4],
      [2, 4],
    ]);
    expect(rankPeopleSuggestionScores(scores, 2)).toEqual([9, 2]);
  });
});

describe("weekly digest", () => {
  it("fails closed when Resend is not configured", () => {
    expect(digestEmailConfigured({})).toBe(false);
    expect(
      digestEmailConfigured({
        RESEND_API_KEY: "re_test",
        CIRCLES_DIGEST_FROM: "Circles <digest@example.test>",
      }),
    ).toBe(true);
  });

  it("builds a digest email body", () => {
    const body = buildCircleDigestEmail({
      recipientName: "Ada",
      locale: "en",
      weekOf: "2026-12-01",
      items: [
        {
          circleId: 1,
          circleName: "Hikers",
          postCount: 2,
          sampleTexts: ["Summit views"],
        },
      ],
    });
    expect(body.subject).toContain("2026-12-01");
    expect(body.text).toContain("Hikers");
    expect(body.html).toContain("Summit views");
  });
});

describe("member locale localisation", () => {
  it("falls back to English for unknown keys and localises known ones", () => {
    expect(localizeForLocale("en", "common.tryAgain")).toMatch(/try again/i);
    expect(localizeForLocale("es", "missing.nope")).toBe("missing.nope");
  });
});

describe("video trim window", () => {
  it("rejects inverted or too-long ranges", () => {
    expect(videoTrimIssue({ startMs: 10, endMs: 5 })).toMatch(/starts before/i);
    expect(videoTrimIssue({ startMs: 0, endMs: 120_000 })).toMatch(
      /60 seconds/i,
    );
    expect(videoTrimIssue({ startMs: 0, endMs: 5_000 })).toBeNull();
  });
});

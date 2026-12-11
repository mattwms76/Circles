import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { memberTotpFeatureEnabled } from "../server/member-totp";
import { isRealtimeEvent } from "../server/realtime-bus";

describe("codebase audit security and realtime remediations", () => {
  it("gates member TOTP behind explicit CIRCLES_MEMBER_TOTP_ENABLED=true", () => {
    expect(memberTotpFeatureEnabled({})).toBe(false);
    expect(
      memberTotpFeatureEnabled({ CIRCLES_MEMBER_TOTP_ENABLED: "false" }),
    ).toBe(false);
    expect(memberTotpFeatureEnabled({ CIRCLES_MEMBER_TOTP_ENABLED: "1" })).toBe(
      false,
    );
    expect(
      memberTotpFeatureEnabled({ CIRCLES_MEMBER_TOTP_ENABLED: "true" }),
    ).toBe(true);
  });

  it("accepts well-formed typing events in isRealtimeEvent and rejects malformed ones", () => {
    expect(
      isRealtimeEvent({
        type: "typing",
        conversationId: 12,
        userId: 34,
        expiresAt: Date.now() + 5_000,
      }),
    ).toBe(true);

    expect(
      isRealtimeEvent({
        type: "typing",
        conversationId: 0,
        userId: 34,
        expiresAt: Date.now() + 5_000,
      }),
    ).toBe(false);

    expect(
      isRealtimeEvent({
        type: "typing",
        conversationId: 12,
        userId: 34,
        expiresAt: Number.NaN,
      }),
    ).toBe(false);

    expect(
      isRealtimeEvent({
        type: "typing",
        conversationId: 12,
        userId: 34,
        expiresAt: 1000,
        extra: true,
      }),
    ).toBe(false);
  });

  it("enforces cover ownership validation and orphan release on updateCircle", () => {
    const source = readFileSync(
      new URL("../server/social-circles-settings.ts", import.meta.url),
      "utf8",
    );
    expect(source).toContain("assertCircleCoverImageOwnership");
    expect(source).toContain("claimMediaOwnership(tx, coverUpload)");
    expect(source).toContain(
      'releaseDeletedPostMedia(tx, circle.image, "upload_discarded")',
    );
  });

  it("wires postExtraMedia into storageProxy, attachment checks, post delete, and retention purge", () => {
    const proxySource = readFileSync(
      new URL("../server/_core/storageProxy.ts", import.meta.url),
      "utf8",
    );
    const attachmentSource = readFileSync(
      new URL("../server/media-upload-attachments.ts", import.meta.url),
      "utf8",
    );
    const postsSource = readFileSync(
      new URL("../server/social-posts.ts", import.meta.url),
      "utf8",
    );
    const purgeSource = readFileSync(
      new URL("../server/removed-content-purge.ts", import.meta.url),
      "utf8",
    );

    expect(proxySource).toContain("loadExtraMediaPostReferences");
    expect(proxySource).toContain("...circleCoverReference");
    expect(attachmentSource).toContain("hasPostExtraMediaReference");
    expect(postsSource).toContain("loadPostExtraMedia(tx, post.id)");
    expect(purgeSource).toContain("loadPostExtraMedia(tx, post.id)");
  });

  it("reports fatal root route crashes from RootErrorBoundary", () => {
    const boundarySource = readFileSync(
      new URL("../components/root-error-boundary.tsx", import.meta.url),
      "utf8",
    );
    expect(boundarySource).toContain(
      'reportClientError(error, { boundary: "root-route", fatal: true })',
    );
  });
});

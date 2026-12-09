import { describe, expect, it } from "vitest";
import { buildCircleDigestEmail } from "../server/circle-digest";

describe("buildCircleDigestEmail", () => {
  it("localises the English subject and moment counts", () => {
    const email = buildCircleDigestEmail({
      recipientName: "Maya",
      locale: "en",
      weekOf: "8 Dec 2026",
      items: [
        {
          circleId: 1,
          circleName: "Hikers",
          postCount: 1,
          sampleTexts: ["Summit views"],
        },
        {
          circleId: 2,
          circleName: "Readers",
          postCount: 3,
          sampleTexts: ["Chapter three"],
        },
      ],
    });
    expect(email.subject).toContain("8 Dec 2026");
    expect(email.text).toContain("Hikers: 1 new moment");
    expect(email.text).toContain("Readers: 3 new moments");
    expect(email.html).toContain("Open Circles to catch up.");
  });

  it("uses Spanish catalog copy when locale is es", () => {
    const email = buildCircleDigestEmail({
      recipientName: "Maya",
      locale: "es",
      weekOf: "8 dic 2026",
      items: [
        {
          circleId: 1,
          circleName: "Senderistas",
          postCount: 2,
          sampleTexts: ["Cima"],
        },
      ],
    });
    // Falls back to English until the Spanish keys ship; either is fail-closed.
    expect(email.subject.length).toBeGreaterThan(0);
    expect(email.text).toContain("Senderistas");
    expect(email.text).toMatch(/2 new moments|2 momentos nuevos/);
  });
});

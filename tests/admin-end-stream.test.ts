import { describe, expect, it } from "vitest";
import { canAdminEndStream } from "../lib/admin-live";

describe("admin end-stream control", () => {
  it("shows only for a platform admin watching someone else's stream", () => {
    expect(canAdminEndStream({ id: 1, role: "admin" }, 2)).toBe(true);
    expect(canAdminEndStream({ id: 2, role: "admin" }, 2)).toBe(false);
    expect(canAdminEndStream({ id: 1, role: "user" }, 2)).toBe(false);
    expect(canAdminEndStream({ id: 1 }, 2)).toBe(false);
    expect(canAdminEndStream(null, 2)).toBe(false);
  });
});

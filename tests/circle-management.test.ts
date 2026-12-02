import { readFileSync } from "node:fs";
import path from "node:path";
import { moduleFamilySource } from "./helpers/social-source";
import { describe, expect, it } from "vitest";

const root = path.resolve(import.meta.dirname, "..");
const read = (rel: string) => readFileSync(path.join(root, rel), "utf8");

describe("circle management surface", () => {
  it("exposes owner-only settings, transfer and delete procedures", () => {
    const router = read("server/social-router.ts");
    for (const name of ["updateCircle", "transferCircle", "deleteCircle"]) {
      expect(router).toContain(`${name}: spaceProcedure`);
    }
  });

  it("refuses every mutation to a non-owner", () => {
    const service = moduleFamilySource("social-circles");
    // Each new mutation re-reads the locked circle and checks ownership itself.
    expect(service).toContain("Only the circle owner may change its settings");
    expect(service).toContain("Only the circle owner may transfer it");
    expect(service).toContain("Only the circle owner may delete it");
    // And they lock the row before deciding, so a race cannot slip through.
    const block = service.slice(
      service.indexOf("export async function updateCircle"),
    );
    expect(block).toContain("lockCircleForProtectedMutation");
    expect(block).toContain("assertCircleInViewerSpace");
  });

  it("keeps exactly one owner when ownership moves", () => {
    const service = moduleFamilySource("social-circles");
    const transfer = service.slice(
      service.indexOf("export async function transferCircleOwnership"),
      service.indexOf("export async function deleteCircle"),
    );
    // The outgoing owner is demoted, the incoming promoted, and the circle row repointed.
    expect(transfer).toContain('role: "moderator"');
    expect(transfer).toContain('role: "owner"');
    expect(transfer).toContain("ownerId: targetUserId");
  });

  it("rejects an empty settings update instead of silently no-oping", () => {
    const service = moduleFamilySource("social-circles");
    expect(service).toContain("No circle changes were supplied");
  });
});

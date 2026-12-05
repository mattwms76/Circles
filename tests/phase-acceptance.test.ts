import { afterEach, describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { createHash } from "node:crypto";
import {
  APP_IDENTITY,
  buildAcceptanceTemplate,
  evaluatePhaseAcceptance,
  verifyAcceptanceArtifacts,
  type PhaseAcceptance,
} from "../scripts/check-phase-acceptance.mjs";
import { syntheticObservedAcceptance } from "./helpers/phase-acceptance-fixture";
const directories: string[] = [];
afterEach(() => {
  for (const directory of directories.splice(0))
    fs.rmSync(directory, { recursive: true, force: true });
});
describe("phase acceptance evidence validator (synthetic inputs, not external proof)", () => {
  it("ships only pending states and no fabricated pass booleans", () => {
    const template = buildAcceptanceTemplate();
    expect(template.identity).toEqual(APP_IDENTITY);
    expect(template.checks).toHaveLength(49);
    expect(
      template.checks.every(
        (item) => item.status === "pending" && item.evidence === null,
      ),
    ).toBe(true);
    expect(evaluatePhaseAcceptance(template).status).toBe("pending");
    expect(JSON.stringify(template)).not.toContain('"passed":true');
  });
  it("accepts a complete structurally valid owner attestation but does not call it independent observation", () => {
    const result = evaluatePhaseAcceptance(syntheticObservedAcceptance());
    expect(result.status).toBe("owner_attested");
    expect(result.assurance).toContain("not_independent");
  });
  it("cannot omit, duplicate, substitute or reclassify a criterion", () => {
    for (const edit of [
      (value: PhaseAcceptance) => value.checks.pop(),
      (value: PhaseAcceptance) => value.checks.push(value.checks[0]),
      (value: PhaseAcceptance) => {
        value.checks[0].boundary = "source";
      },
      (value: PhaseAcceptance) => {
        value.identity.scheme = "other";
      },
    ]) {
      const document = syntheticObservedAcceptance();
      edit(document);
      expect(evaluatePhaseAcceptance(document).status).toBe("failed");
    }
  });
  it("fixture proof cannot close a provider/device/schema requirement and stale/wrong-source evidence fails", () => {
    for (const change of [
      (value: PhaseAcceptance) => {
        value.checks.find(
          (item) => item.boundary === "provider",
        )!.evidence!.boundary = "http_pg";
      },
      (value: PhaseAcceptance) => {
        value.checks[0].evidence!.sourceCommit = "d".repeat(40);
      },
      (value: PhaseAcceptance) => {
        value.checks[0].evidence!.sourceTreeSha256 = "d".repeat(64);
      },
      (value: PhaseAcceptance) => {
        value.checks[0].evidence!.observedAt = "2000-01-01T00:00:00.000Z";
      },
      (value: PhaseAcceptance) => {
        value.checks[0].evidence!.evidenceRef =
          "https://private.example.invalid/token";
      },
    ]) {
      const document = syntheticObservedAcceptance();
      change(document);
      expect(evaluatePhaseAcceptance(document).status).toBe("failed");
    }
  });
  it("actually hashes local artifact bytes and rejects changed files and symlinks", () => {
    const directory = fs.mkdtempSync(
      path.join(os.tmpdir(), "circles-acceptance-test-"),
    );
    directories.push(directory);
    const document = syntheticObservedAcceptance();
    for (const item of document.checks.filter(
      (row) => row.boundary === "artifact",
    )) {
      const artifact = item.evidence!.artifact!;
      const bytes = Buffer.from("synthetic-not-a-native-package:" + item.id);
      fs.writeFileSync(path.join(directory, artifact.path), bytes);
      artifact.sha256 = createHash("sha256").update(bytes).digest("hex");
    }
    expect(verifyAcceptanceArtifacts(document, directory)).toBe(true);
    fs.appendFileSync(path.join(directory, "android.aab"), "changed");
    expect(verifyAcceptanceArtifacts(document, directory)).toBe(false);
    fs.unlinkSync(path.join(directory, "android.aab"));
    fs.symlinkSync(
      path.join(directory, "ios.ipa"),
      path.join(directory, "android.aab"),
    );
    expect(verifyAcceptanceArtifacts(document, directory)).toBe(false);
  });
  it("rejects unsigned JS bundles, arbitrary artifact paths and missing identity/source binding", () => {
    const document = syntheticObservedAcceptance();
    const item = document.checks.find((row) => row.boundary === "artifact")!;
    item.evidence!.artifact!.path = "../escape.ipa";
    expect(evaluatePhaseAcceptance(document).status).toBe("failed");
    expect(verifyAcceptanceArtifacts(document, "/tmp")).toBe(false);
    const template = buildAcceptanceTemplate();
    template.sourceCommit = "a".repeat(40);
    expect(evaluatePhaseAcceptance(template).status).not.toBe("owner_attested");
  });
});

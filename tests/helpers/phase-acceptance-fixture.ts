import {
  buildAcceptanceTemplate,
  type PhaseAcceptance,
} from "../../scripts/check-phase-acceptance.mjs";
/** Structurally complete fake assertions for validator tests, never delivered as real evidence. */
export function syntheticObservedAcceptance(): PhaseAcceptance {
  const document = buildAcceptanceTemplate();
  document.sourceCommit = "a".repeat(40);
  document.sourceTreeSha256 = "b".repeat(64);
  document.reviewerRef = "evidence://synthetic/reviewer";
  for (const item of document.checks) {
    item.status = "observed";
    item.evidence = {
      boundary: item.boundary,
      sourceCommit: document.sourceCommit,
      sourceTreeSha256: document.sourceTreeSha256,
      observedAt: new Date().toISOString(),
      evidenceRef: `evidence://synthetic/${item.id.replaceAll(".", "-")}`,
      artifact:
        item.boundary === "artifact"
          ? {
              path: item.id.includes("android") ? "android.aab" : "ios.ipa",
              sha256: "c".repeat(64),
              signing: "signed",
              provenanceRef: "evidence://synthetic/build",
              signingEvidenceRef: "evidence://synthetic/signing",
            }
          : null,
    };
  }
  return document;
}

export type AcceptanceBoundary =
  | "http_pg"
  | "provider"
  | "schema"
  | "device"
  | "network"
  | "source"
  | "hosting"
  | "artifact"
  | "store";
export type AcceptanceArtifact = {
  path: string;
  sha256: string;
  signing: "signed";
  provenanceRef: string;
  signingEvidenceRef: string;
};
export type AcceptanceProof = {
  boundary: AcceptanceBoundary;
  sourceCommit: string;
  sourceTreeSha256: string;
  observedAt: string;
  evidenceRef: string;
  artifact: AcceptanceArtifact | null;
};
export type AcceptanceCriterion = {
  id: string;
  boundary: AcceptanceBoundary;
  criterion: string;
};
export type PhaseAcceptance = {
  format: string;
  sourceCommit: string | null;
  sourceTreeSha256: string | null;
  identity: Record<string, string | number>;
  reviewerRef: string | null;
  checks: (AcceptanceCriterion & {
    status: "pending" | "observed" | "failed";
    evidence: AcceptanceProof | null;
  })[];
};
export const APP_IDENTITY: Readonly<Record<string, string | number>>;
export const PHASE_ACCEPTANCE_CRITERIA: readonly AcceptanceCriterion[];
export function buildAcceptanceTemplate(): PhaseAcceptance;
export function evaluatePhaseAcceptance(
  input: unknown,
  options?: { now?: number },
): {
  status: "failed" | "pending" | "owner_attested";
  errors: string[];
  pending: string[];
  assurance: string;
};
export function verifyAcceptanceArtifacts(
  input: PhaseAcceptance,
  artifactRoot: string,
): boolean;
export function runPhaseAcceptanceCli(argv?: string[]): number;

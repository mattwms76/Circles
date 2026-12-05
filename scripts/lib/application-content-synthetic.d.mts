import type { RecoveryExport } from "../application-content-recovery.mjs";
export const SYNTHETIC_POST_A: string;
export const SYNTHETIC_POST_B: string;
export interface SyntheticApplicationArchive {
  archiveFile: string;
  identityFile: string;
  recipientFile: string;
  exported: RecoveryExport;
  root: string;
}
export function withSyntheticApplicationArchive<T>(
  pgMajor: 16 | 17,
  operation: (fixture: SyntheticApplicationArchive) => Promise<T>,
): Promise<T>;

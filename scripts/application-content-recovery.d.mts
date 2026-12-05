import type { Client } from "pg";
import type { CirclesDatabase } from "../server/db";
import type { RuntimeRolePool } from "../server/runtime-role-pool";
export const APPLICATION_ARCHIVE_FORMAT: string;
export const SELECTED_LINEAGE: string;
export const RECREATE_EMPTY_AUTH: readonly string[];
export const SUPPLEMENTAL_DURABLE: readonly string[];
export const FULL_LINEAGE_PREREQUISITES: readonly string[];
export interface ApplicationRecoveryFixture {
  owner: Client;
  runtime: RuntimeRolePool;
  db: CirclesDatabase;
  major: 16 | 17;
  migrations: { path: string; sha256: string }[];
}
export interface RecoverySource {
  readonly fixture: ApplicationRecoveryFixture;
  readonly binding: unknown;
}
export interface RecoveryCoverage {
  present: string[];
  retained: string[];
  recreate_empty: string[];
  missing_declared: string[];
  provider_owned_exclusions: string[];
}
export interface RecoveryExport {
  format: string;
  encrypted_archive_sha256: string;
  scope: string;
  full_r5_complete: false;
  relations: { relation: string; rows: number; sha256: string }[];
  sequences: number;
  coverage: RecoveryCoverage;
  objects: number;
  references: number;
}
export interface RecoveryImport<T> {
  format: string;
  scope: string;
  full_r5_complete: false;
  full_operational_lineage: false;
  exact_catalog_verified: true;
  all_retained_rows_verified: true;
  sequences_verified: number;
  coverage: RecoveryCoverage;
  relation_counts: { relation: string; rows: number }[];
  media: {
    objects: number;
    references: number;
    original_keys_verified: true;
    key_material_authenticated: true;
    plaintext_media_written: false;
  };
  application: T;
  prerequisites: readonly string[];
  target_destroyed_on_return: true;
}
export function withApplicationRecoverySource<T>(
  options: { pgMajor: 16 | 17; profile: string },
  operation: (source: RecoverySource) => Promise<T>,
): Promise<T>;
export function exportApplicationContentArchive(options: {
  source: RecoverySource;
  sourceDirectory: string;
  keyMaterialFile: string;
  recipientFile: string;
  outputFile: string;
}): Promise<RecoveryExport>;
export function importApplicationContentArchive(options: {
  archiveFile: string;
  identityFile: string;
  pgMajor: 16 | 17;
}): Promise<RecoveryImport<{ observed: false }>>;
export function importApplicationContentArchive<T>(
  options: { archiveFile: string; identityFile: string; pgMajor: 16 | 17 },
  verifyApplication: (fixture: ApplicationRecoveryFixture) => Promise<T>,
): Promise<RecoveryImport<T>>;
export function runApplicationRecoveryCli(argv?: string[]): Promise<number>;

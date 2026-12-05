import type { Client } from "pg";
export const CONTENT_SCHEMAS: readonly string[];
export function sha256(value: string | Buffer): string;
export function quoted(value: string): string;
export function relationSql(relation: string): string;
export interface ContentConstraint {
  schema: string;
  relation: string;
  name: string;
  type: string;
  definition: string;
  match_type: string;
  columns: string[];
  referenced_columns: string[];
  referenced_schema: string | null;
  referenced_relation: string | null;
}
export interface ContentCatalog {
  constraints: ContentConstraint[];
  [key: string]: unknown;
}
export function readContentCatalog(client: Client): Promise<ContentCatalog>;
export function assertForeignKeys(
  client: Client,
  catalog: ContentCatalog,
): Promise<void>;
export interface RelationRows {
  relation: string;
  columns: string[];
  rows: string[];
  sha256: string;
}
export function readRelationRows(
  client: Client,
  catalog: ContentCatalog,
  relation: string,
  budget: { rows: number; bytes: number },
): Promise<RelationRows>;

export type CatalogPolicy = {
  table_name: string;
  policy_name: string;
  policy_command: string;
  policy_permissive: boolean;
  policy_roles: string[];
  using_expression: string | null;
  with_check_expression: string | null;
};
export const REQUIRED_IDENTITY_SEQUENCES: Readonly<Record<string, string>>;
export const REQUIRED_IDENTITY_TABLES: readonly string[];
export const REQUIRED_APPLICATION_COLUMNS: Readonly<
  Record<string, readonly string[]>
>;
export const REQUIRED_APPLICATION_TABLES: readonly string[];
export const REQUIRED_RUNTIME_POLICIES: Readonly<
  Record<string, { name: string; command: string }>
>;
export const REQUIRED_TABLE_DML: Readonly<Record<string, readonly string[]>>;
export const APPLICATION_POLICY_VARIANTS: Readonly<
  Record<string, CatalogPolicy[]>
>;

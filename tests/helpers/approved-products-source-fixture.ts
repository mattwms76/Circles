import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { Pool } from "pg";
import { APPROVED_PRODUCTS_READINESS_SQL } from "../../server/_core/approved-products-operations-contract";

/** These are complete current cohorts, not permissive product-column overlays. */
export type ApprovedProductsFixtureCohort =
  "approved-products-with-old-hold" | "approved-products-without-old-hold";

const APP = fileURLToPath(new URL("../../", import.meta.url));
const ADMIN = resolve(APP, "../Circles-Admin");
const APPROVAL =
  "SET circles.dbpolicy_approval='DBPOLICY_OWNER_APPROVED_V1';\n";
const INSTALLERS = [
  [
    ADMIN,
    "integration/prepared-cross-app-20261205/000_current_source_binding.sql",
  ],
  [ADMIN, "drizzle/migrations/0004_admin_review_handoffs.sql"],
  [ADMIN, "drizzle/migrations/0009_admin_review_assignment.sql"],
  [ADMIN, "drizzle/migrations/0010_admin_step_up_windows.sql"],
  [ADMIN, "drizzle/migrations/0012_admin_source_identity_boundary.sql"],
  [
    ADMIN,
    "integration/prepared-removal-hold-20261203/001_native_removal_hold.sql",
  ],
  [
    ADMIN,
    "integration/prepared-cross-app-20261205/006_feature_settings_current_owner.sql",
  ],
  [
    ADMIN,
    "integration/prepared-cross-app-20261205/002_native_account_safety.sql",
  ],
  [
    ADMIN,
    "integration/prepared-cross-app-20261205/003_native_post_takedown.sql",
  ],
  [
    ADMIN,
    "integration/prepared-cross-app-20261205/004_native_restore_replay.sql",
  ],
  [ADMIN, "integration/prepared-cross-app-20261205/005_retained_metrics.sql"],
  [APP, "operations/migrations/0061_circles_source_actual49_operations.sql"],
  [APP, "operations/migrations/0062_circles_approved_product_fields.sql"],
  [
    ADMIN,
    "integration/prepared-approved-products-20261205/007_report_review_threshold.sql",
  ],
  [
    ADMIN,
    "integration/prepared-approved-products-20261205/008_native_operator_verification.sql",
  ],
  [
    ADMIN,
    "integration/prepared-approved-products-20261205/009_native_circle_pause.sql",
  ],
  [ADMIN, "drizzle/migrations/0013_admin_review_assignment_origin.sql"],
  [
    ADMIN,
    "integration/prepared-approved-products-20261205/010_native_product_replay.sql",
  ],
  [
    ADMIN,
    "integration/prepared-approved-products-20261205/011_native_report_threshold_authority.sql",
  ],
  [APP, "operations/migrations/0063_circles_approved_products_operations.sql"],
] as const;

/** No inherited connection service, password, DSN or provider credentials. */
export function fixturePostgresEnvironment(bin: string): NodeJS.ProcessEnv {
  return {
    NODE_ENV: "test",
    HOME: "/nonexistent/circles-fixture-home",
    PATH: "/usr/bin:/bin",
    LANG: "C.UTF-8",
    LD_LIBRARY_PATH: [
      join(bin, "..", "lib"),
      resolve(bin, "../../../x86_64-linux-gnu"),
    ]
      .filter(existsSync)
      .join(":"),
    PGPASSFILE: "/nonexistent/no-pgpass",
    PGSERVICEFILE: "/nonexistent/no-pgservice",
  };
}

export async function installApprovedProductsFixture(options: {
  cohort: ApprovedProductsFixtureCohort;
  pool: Pool;
  bin: string;
  root: string;
  socket: string;
  port: number;
}) {
  const { cohort, pool, bin, root, socket, port } = options;
  const files = INSTALLERS.filter(
    ([, path]) =>
      cohort === "approved-products-with-old-hold" ||
      !path.endsWith("/001_native_removal_hold.sql"),
  ).map(([base, path]) => {
    const file = join(base, path);
    const bytes = readFileSync(file);
    return {
      file,
      path,
      bytes,
      sha256: createHash("sha256").update(bytes).digest("hex"),
    };
  });
  for (const [index, input] of files.entries()) {
    const local = join(
      root,
      `approved-${index.toString().padStart(2, "0")}.sql`,
    );
    writeFileSync(local, APPROVAL + input.bytes.toString("utf8"), {
      mode: 0o600,
    });
    execFileSync(
      join(bin, "psql"),
      [
        "-X",
        "-w",
        "-v",
        "ON_ERROR_STOP=1",
        "-h",
        socket,
        "-p",
        String(port),
        "-U",
        "postgres",
        "-d",
        "postgres",
        "-f",
        local,
      ],
      {
        env: fixturePostgresEnvironment(bin),
        timeout: 60_000,
        maxBuffer: 8 * 1024 * 1024,
        stdio: "pipe",
      },
    );
  }
  // The real runtime evaluates the entire exact catalog and the owner-only0063 seal.
  const client = await pool.connect();
  try {
    await client.query("BEGIN; SET LOCAL ROLE circles_app_runtime");
    const result = await client.query(APPROVED_PRODUCTS_READINESS_SQL);
    if (result.rows.length !== 1 || result.rows[0]?.ready !== true)
      throw new Error("Whole approved product fixture readiness refused");
  } finally {
    await client.query("ROLLBACK");
    client.release();
  }
  for (const input of files) {
    if (
      createHash("sha256").update(readFileSync(input.file)).digest("hex") !==
      input.sha256
    )
      throw new Error(
        "Approved product installer changed during fixture creation",
      );
  }
  const receipt = {
    cohort,
    installers: files.map(({ path, sha256 }) => ({ path, sha256 })),
    ready: true,
  };
  writeFileSync(
    join(root, "approved-fixture-installation.json"),
    JSON.stringify(receipt, null, 2) + "\n",
    { mode: 0o600 },
  );
  return receipt;
}

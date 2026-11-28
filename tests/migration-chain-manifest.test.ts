import { describe, expect, it } from "vitest";
import {
  chainManifestProblems,
  listMigrationFiles,
  loadChainManifest,
} from "../scripts/lib/migration-chain-manifest.mjs";

const ROOT = process.cwd();

type Manifest = ReturnType<typeof loadChainManifest>;

function withMigrations(manifest: Manifest, names: string[]): Manifest {
  return {
    ...manifest,
    migrations: names.map((name) => ({
      path: `operations/migrations/${name}`,
      rerun: "idempotent",
    })),
  };
}

describe("migration chain manifest", () => {
  const manifest = loadChainManifest(ROOT);
  const files = listMigrationFiles(ROOT);
  const listed = manifest.migrations.map((entry: { path: string }) =>
    entry.path.replace("operations/migrations/", ""),
  );

  it("lists every migration file exactly once", () => {
    expect([...listed].sort()).toEqual(files);
    expect(chainManifestProblems(manifest, files)).toEqual([]);
  });

  it("keeps the recorded historical order", () => {
    expect(listed.indexOf("0003_circles_ops_history_fallback.sql")).toBe(
      listed.indexOf("0005_circles_message_trigger_least_privilege.sql") + 1,
    );
    expect(
      listed.filter((name: string) => /^001[67]_/.test(name)),
    ).toEqual([
      "0016_circles_validate_constraints.sql",
      "0017_circles_dedicated_app_login.sql",
      "0016_audit_remediation.sql",
      "0017_member_features.sql",
    ]);
  });

  it("rejects a new duplicate prefix", () => {
    const extra = "0050_circles_another_feature.sql";
    const problems = chainManifestProblems(
      withMigrations(manifest, [...listed, extra]),
      [...files, extra].sort(),
    );
    expect(problems.join("\n")).toMatch(/duplicate migration prefix 0050/);
  });

  it("rejects a file that is not in the manifest", () => {
    const extra = "0099_circles_unlisted.sql";
    expect(
      chainManifestProblems(manifest, [...files, extra].sort()),
    ).toContain(`${extra} is not in the manifest`);
  });

  it("rejects a new migration slotted in before the end", () => {
    const extra = "0099_circles_new.sql";
    const reordered = [...listed];
    reordered.splice(reordered.length - 1, 0, extra);
    const problems = chainManifestProblems(
      withMigrations(manifest, reordered),
      [...files, extra].sort(),
    );
    expect(problems.join("\n")).toMatch(/out of numeric order/);
  });

  it("rejects swapping a grandfathered pair", () => {
    const swapped = listed.map((name: string) =>
      name === "0016_circles_validate_constraints.sql"
        ? "0016_audit_remediation.sql"
        : name === "0016_audit_remediation.sql"
          ? "0016_circles_validate_constraints.sql"
          : name,
    );
    expect(
      chainManifestProblems(withMigrations(manifest, swapped), files).join(
        "\n",
      ),
    ).toMatch(/prefix 0016 must list exactly/);
  });
});

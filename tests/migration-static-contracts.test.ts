import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// Static checks only: these read SQL text and never open a database.
const migrationsDir = path.resolve(
  import.meta.dirname,
  "../operations/migrations",
);
const migrations = readdirSync(migrationsDir)
  .filter((name) => name.endsWith(".sql"))
  .sort();

function sqlWithoutComments(text: string): string {
  return text
    .split("\n")
    .map((line) => line.replace(/--.*$/, ""))
    .join("\n");
}

describe("migration static contracts", () => {
  it("finds no dotted table alias, which PostgreSQL rejects", () => {
    // `AS ordinality.key(...)` is a syntax error; an alias cannot contain a dot. This is the defect
    // in 0016_audit_remediation.sql. That file is installed history and must not be edited in
    // place. The corrected alias is in docs/database-audit-2026-11-30.md.
    const knownInstalledDefect = new Set(["0016_audit_remediation.sql"]);
    const dottedAlias = /\bAS\s+\w+\.\w+\s*\(/;
    const offenders = migrations.filter((name) => {
      const stripped = sqlWithoutComments(
        readFileSync(path.join(migrationsDir, name), "utf8"),
      );
      return dottedAlias.test(stripped) && !knownInstalledDefect.has(name);
    });
    expect(offenders).toEqual([]);
  });

  it("would flag the installed 0016 defect if it were not allowlisted", () => {
    const stripped = sqlWithoutComments(
      readFileSync(
        path.join(migrationsDir, "0016_audit_remediation.sql"),
        "utf8",
      ),
    );
    expect(/\bAS\s+\w+\.\w+\s*\(/.test(stripped)).toBe(true);
  });

  it("uses only the duplicate migration numbers that are already on record", () => {
    // 0016 and 0017 each appear twice in installed history. Ordering between them follows filename
    // sort. New migrations must take a fresh number, never reuse one.
    const allowedDuplicates = new Set(["0016", "0017"]);
    const counts = new Map<string, number>();
    for (const name of migrations) {
      const number = name.slice(0, 4);
      counts.set(number, (counts.get(number) ?? 0) + 1);
    }
    const unexpected = [...counts].filter(
      ([number, count]) => count > 1 && !allowedDuplicates.has(number),
    );
    expect(unexpected).toEqual([]);
  });

  it("keeps the prepared files from claiming they were applied", () => {
    const newer = migrations.filter(
      (name) => Number(name.slice(0, 4)) >= 52 && name.endsWith(".sql"),
    );
    expect(newer.length).toBeGreaterThan(0);
    for (const name of newer) {
      const head = readFileSync(path.join(migrationsDir, name), "utf8")
        .split("\n")
        .slice(0, 3)
        .join("\n");
      expect(head, name).toMatch(
        /PREPARED ONLY|RETIRED|APPLIED live on \d{1,2} \w{3} \d{4} as migration version \d{14}\b|APPLIED live outside the tracked migration history: confirmed in the live catalog on\n-- \d{1,2} \w{3} \d{4}\./,
      );
    }
  });

  it("keeps retired 0060 as a read-only check that creates nothing", () => {
    const text = readFileSync(
      path.join(migrationsDir, "0060_circles_fk_covering_indexes.sql"),
      "utf8",
    );
    expect(text.split("\n")[0]).toMatch(/^-- RETIRED\./);
    const statements = sqlWithoutComments(text);
    expect(statements).not.toMatch(
      /\b(CREATE|ALTER|DROP|INSERT|UPDATE|DELETE|GRANT|REVOKE|TRUNCATE)\b/i,
    );
    expect(statements).toMatch(/RAISE EXCEPTION/);
  });

  it("records the live migration version for every file marked applied", () => {
    const applied: Record<string, string> = {
      "0061_circles_validate_stream_host_fk.sql": "20261203122307",
      "0062_circles_health_runs_force_rls.sql": "20261203122330",
      "0063_circles_ops_health_contract_refresh.sql": "20261203133355",
      "0064_circles_category_list.sql": "20261203133444",
    };
    for (const [name, version] of Object.entries(applied)) {
      const head = readFileSync(path.join(migrationsDir, name), "utf8")
        .split("\n")
        .slice(0, 3)
        .join("\n");
      expect(head, name).toMatch(
        new RegExp(
          `^-- APPLIED live on 3 Dec 2026 as migration version ${version},`,
        ),
      );
      expect(head, name).not.toMatch(/PREPARED ONLY/);
    }
  });

  it("requires owner approval before every prepared change", () => {
    for (const name of [
      "0061_circles_validate_stream_host_fk.sql",
      "0062_circles_health_runs_force_rls.sql",
      "0063_circles_ops_health_contract_refresh.sql",
      "0064_circles_category_list.sql",
    ]) {
      const text = readFileSync(path.join(migrationsDir, name), "utf8");
      expect(text, name).toMatch(/DBPOLICY_OWNER_APPROVED_V1/);
      expect(text, name).toMatch(/session_user <> 'postgres'/);
    }
  });
});

import fs from "node:fs";
import path from "node:path";

/** Local disposable fixtures only. Caller owns target isolation; never a migration CLI. */
export async function replayFixtureMigration(
  client,
  projectRoot,
  relativePath,
) {
  if (
    typeof relativePath !== "string" ||
    relativePath.includes("..") ||
    !/^(?:operations\/migrations|drizzle\/postgres|drizzle)\/[a-zA-Z0-9_.-]+\.sql$/.test(
      relativePath,
    )
  )
    throw new Error("fixture_migration_path_invalid");
  const text = fs.readFileSync(path.join(projectRoot, relativePath), "utf8");
  await client.query(
    "SET circles.dbpolicy_approval = 'DBPOLICY_OWNER_APPROVED_V1'",
  );
  const enumAdds = [
    ...text.matchAll(
      /^ALTER TYPE [a-zA-Z0-9_."]+ ADD VALUE IF NOT EXISTS '[a-zA-Z0-9_]+';\s*$/gm,
    ),
  ];
  if (!enumAdds.length) {
    await client.query(text);
    return;
  }
  // ALTER TYPE ADD VALUE must commit before the new labels are used by subsequent SQL.
  // The approved 0048 file has a guarded DO prelude and three standalone enum statements.
  // Reject any unfamiliar mixed layout instead of executing it with speculative splitting.
  const start = enumAdds[0].index;
  const tail = text.slice(start);
  const expected = enumAdds.map((match) => match[0]).join("");
  if (tail.replace(/\s/g, "") !== expected.replace(/\s/g, ""))
    throw new Error("fixture_enum_layout_unreviewed");
  await client.query(text.slice(0, start));
  for (const statement of enumAdds) await client.query(statement[0]);
}

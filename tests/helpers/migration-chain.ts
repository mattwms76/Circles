import { readFileSync } from "node:fs";
import type { PoolClient } from "pg";

/** Synthetic disposable fixtures only; no DSN/config/provider input or production migration API. */
export async function replayLocalFixtureMigration(
  client: Pick<PoolClient, "query">,
  relativePath: string,
): Promise<void> {
  if (
    !/^(?:operations\/migrations|drizzle\/postgres|drizzle|tests\/fixtures)\/[A-Za-z0-9_.-]+\.sql$/.test(
      relativePath,
    ) ||
    relativePath.includes("..")
  )
    throw new Error("Invalid fixture migration path");
  const source = readFileSync(relativePath, "utf8");
  await client.query(
    "SET circles.dbpolicy_approval = 'DBPOLICY_OWNER_APPROVED_V1'",
  );
  const additions = [
    ...source.matchAll(
      /^ALTER TYPE [A-Za-z0-9_."]+ ADD VALUE IF NOT EXISTS '[A-Za-z0-9_]+';\s*$/gm,
    ),
  ];
  if (!additions.length) {
    await client.query(source);
    return;
  }
  const start = additions[0].index!;
  if (
    source.slice(start).replace(/\s/g, "") !==
    additions
      .map((match) => match[0])
      .join("")
      .replace(/\s/g, "")
  )
    throw new Error("Unreviewed mixed enum migration layout");
  await client.query(source.slice(0, start));
  for (const addition of additions) await client.query(addition[0]);
}

import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import type { z } from "zod";
import { appRouter } from "../server/routers";

const root = resolve(__dirname, "..");

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.(ts|tsx)$/.test(name) ? [path] : [];
  });
}

/** Every `trpc.<path>.useInfiniteQuery(` call in client code. */
function infiniteQueryPaths(): string[] {
  const paths = new Set<string>();
  for (const dir of ["app", "components", "hooks", "lib"]) {
    for (const file of sourceFiles(join(root, dir))) {
      const source = readFileSync(file, "utf8");
      for (const match of source.matchAll(
        /trpc\.([\w.]+)\.useInfiniteQuery\(/g,
      )) {
        paths.add(match[1]);
      }
    }
  }
  return [...paths].sort();
}

type ProcedureLike = { _def: { inputs: z.ZodType[] } };

function procedureAt(path: string): ProcedureLike {
  const procedures = appRouter._def.procedures as Record<string, unknown>;
  const procedure = procedures[path];
  if (!procedure) throw new Error(`No tRPC procedure at ${path}`);
  return procedure as ProcedureLike;
}

describe("infinite query inputs", () => {
  const paths = infiniteQueryPaths();

  it("finds the client infinite queries", () => {
    expect(paths).toEqual(
      expect.arrayContaining([
        "activity.list",
        "moderation.list",
        "stories.rail",
        "social.feedPage",
      ]),
    );
  });

  it.each(paths)(
    "%s accepts the direction key tRPC adds to every page",
    (path) => {
      for (const direction of ["forward", "backward"] as const) {
        for (const input of procedureAt(path)._def.inputs) {
          const parsed = input.safeParse({ direction });
          const unrecognized = parsed.success
            ? []
            : parsed.error.issues.filter(
                (issue) => issue.code === "unrecognized_keys",
              );
          expect(unrecognized).toEqual([]);
        }
      }
    },
  );

  it("still rejects unknown keys and unknown directions on strict inputs", () => {
    for (const path of ["activity.list", "moderation.list", "stories.rail"]) {
      for (const input of procedureAt(path)._def.inputs) {
        const extra = input.safeParse({ direction: "forward", actorId: 9 });
        expect(extra.success).toBe(false);
        const sideways = input.safeParse({ direction: "sideways" });
        expect(sideways.success).toBe(false);
      }
    }
  });
});

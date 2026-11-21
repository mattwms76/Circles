/**
 * Permissive stand-in for server/age-gate.ts for pre-existing fake-database router tests. It keeps
 * the real sign-in requirement (protectedProcedure) and only skips the age-record lookup those
 * fakes cannot answer. The real gate is covered in tests/phase1-age-spaces.test.ts.
 */
import { protectedProcedure } from "../../server/_core/trpc";

export const spaceProcedure = protectedProcedure.use(({ ctx, next }) =>
  next({ ctx: { ...ctx, user: ctx.user, ageBand: "adult" as const } }),
);

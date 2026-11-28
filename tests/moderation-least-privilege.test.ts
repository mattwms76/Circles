import { describe, expect, it } from "vitest";
import { runtimeTablePrivileges } from "../scripts/recover-api.mjs";
const { evaluateRuntimePrivileges } = await import(
  new URL("../scripts/circles-supabase-security-audit.mjs", import.meta.url)
    .href
);
const evaluate = (rows: ReturnType<typeof evidence>) =>
  evaluateRuntimePrivileges(
    ["moderationCases", "moderationActions"],
    "_dataMigrations",
    rows,
    runtimeTablePrivileges,
  ).status;
function evidence() {
  return ["moderationCases", "moderationActions", "_dataMigrations"].map(
    (table_name) => ({
      table_name,
      can_select: true,
      can_insert: table_name !== "_dataMigrations",
      can_update: table_name === "moderationCases",
      // Cases are closed, never erased, by the runtime role (0051).
      can_delete: false,
      can_truncate: false,
      can_references: false,
      can_trigger: false,
      can_maintain: false,
    }),
  );
}
describe("moderation action least-privilege evidence", () => {
  it("requires history SELECT/INSERT, case insert/update without delete, and read-only markers", () => {
    expect(
      evaluateRuntimePrivileges(
        ["moderationCases", "moderationActions"],
        "_dataMigrations",
        evidence(),
        runtimeTablePrivileges,
      ).status,
    ).toBe("pass");
  });
  it.each([
    "can_update",
    "can_delete",
    "can_truncate",
    "can_references",
    "can_trigger",
    "can_maintain",
  ])("rejects excess %s on moderation actions", (privilege) => {
    const rows = evidence();
    Object.assign(rows[1], { [privilege]: true });
    expect(
      evaluateRuntimePrivileges(
        ["moderationCases", "moderationActions"],
        "_dataMigrations",
        rows,
        runtimeTablePrivileges,
      ).status,
    ).toBe("fail");
  });
  it("rejects a runtime role that can still delete a moderation case", () => {
    const rows = evidence();
    Object.assign(rows[0], { can_delete: true });
    expect(evaluate(rows)).toBe("fail");
  });
  it("rejects missing action insert or ordinary case update", () => {
    for (const [index, privilege] of [
      [1, "can_insert"],
      [0, "can_update"],
    ] as const) {
      const rows = evidence();
      Object.assign(rows[index], { [privilege]: false });
      expect(
        evaluateRuntimePrivileges(
          ["moderationCases", "moderationActions"],
          "_dataMigrations",
          rows,
          runtimeTablePrivileges,
        ).status,
      ).toBe("fail");
    }
  });
});

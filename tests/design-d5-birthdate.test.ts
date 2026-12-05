import { afterEach, describe, expect, it } from "vitest";
import {
  birthdatePreview,
  updateBirthdateEntry,
} from "../lib/design-d5-birthdate-entry";
import { assessDateOfBirth, parseDateOfBirth } from "../shared/age";
import { setLocale } from "../lib/i18n";

afterEach(() => setLocale("en"));
describe("D5.1 year-first numeric entry (pure JS, not native keyboard proof)", () => {
  it("types ordinary digits with predictable separators and caret placement", () => {
    let entry = { value: "", selection: { start: 0, end: 0 } };
    const values = [
      "2",
      "20",
      "200",
      "2008",
      "2008-0",
      "2008-05",
      "2008-05-2",
      "2008-05-21",
    ];
    for (const [index, digit] of [..."20080521"].entries()) {
      entry = updateBirthdateEntry(
        entry.value,
        entry.value + digit,
        entry.selection,
      );
      expect(entry.value).toBe(values[index]);
      expect(entry.selection.start).toBe(entry.value.length);
    }
  });
  it.each(["20080521", "2008-05-21", "2008/05/21", " 2008-05-21 "])(
    "accepts unambiguous year-first paste %s",
    (paste) => {
      expect(updateBirthdateEntry("", paste).value).toBe("2008-05-21");
    },
  );
  it("retains overlong/malformed/day-first paste as invalid instead of guessing or truncating", () => {
    for (const paste of ["200805219", "2008x05x21", "21/05/2008"]) {
      const value = updateBirthdateEntry("", paste).value;
      expect(parseDateOfBirth(value)).toBeNull();
    }
  });
  it("supports selected middle correction, repeated digits and backspace/delete around separators", () => {
    expect(
      updateBirthdateEntry("2008-05-21", "2008-06-21", { start: 6, end: 7 }),
    ).toEqual({ value: "2008-06-21", selection: { start: 7, end: 7 } });
    expect(
      updateBirthdateEntry("2008-11-21", "2008-1-21", { start: 5, end: 6 }),
    ).toEqual({ value: "2008-12-1", selection: { start: 4, end: 4 } });
    expect(
      updateBirthdateEntry("2008-05", "200805", { start: 5, end: 5 }),
    ).toEqual({ value: "2000-5", selection: { start: 3, end: 3 } });
    expect(
      updateBirthdateEntry("2008-05", "200805", { start: 4, end: 4 }),
    ).toEqual({ value: "2008-5", selection: { start: 4, end: 4 } });
    expect(updateBirthdateEntry("2008-05-21", "2008-05-2").value).toBe(
      "2008-05-2",
    );
    expect(
      updateBirthdateEntry("2008-05-21", "", { start: 0, end: 10 }).value,
    ).toBe("");
  });
  it("preserves strict leap/calendar/future/eligibility rules", () => {
    const now = new Date("2026-12-05T12:00:00Z");
    for (const date of [
      "2009-02-29",
      "2008-02-30",
      "2008-13-01",
      "2008-04-31",
      "2008-00-01",
      "2008-01-00",
    ])
      expect(assessDateOfBirth(date, now).kind).toBe("invalid");
    expect(parseDateOfBirth("2008-02-29")).toEqual({
      year: 2008,
      month: 2,
      day: 29,
    });
    expect(assessDateOfBirth("2027-01-01", now).kind).toBe("invalid");
    expect(assessDateOfBirth("2012-01-01", now).kind).toBe("under_minimum");
    expect(assessDateOfBirth("2009-12-05", now)).toMatchObject({
      kind: "band",
      band: "teen",
    });
  });
  it("previews the complete interpreted date in English and Spanish without timezone shifts", () => {
    expect(birthdatePreview("2008-05-21")).toBe("May 21, 2008");
    setLocale("es");
    expect(birthdatePreview("2008-05-21")).toBe("21 de mayo de 2008");
    expect(birthdatePreview("2008-02-30")).toBeNull();
  });
});

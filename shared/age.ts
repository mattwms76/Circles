/**
 * Circles keeps two spaces that never mix: Teen Space (16-17) and Adult Space (18+).
 * People under 16 cannot use Circles. This module is the single pure definition of
 * those rules; the server re-derives everything from its own stored date of birth and
 * never trusts a band sent by a client.
 */
export const AGE_BANDS = ["teen", "adult"] as const;
export type AgeBand = (typeof AGE_BANDS)[number];

/** Youngest age that may hold a Circles account. */
export const MINIMUM_ACCOUNT_AGE = 16;
/** Age at which a person moves from Teen Space to Adult Space. */
export const ADULT_AGE = 18;
/** Oldest plausible declared age; anything older is treated as a typing error. */
const MAXIMUM_DECLARED_AGE = 120;

export const AGE_BAND_LABELS: Record<AgeBand, string> = {
  teen: "Teen Space (16–17)",
  adult: "Adult Space (18+)",
};

export const UNDER_MINIMUM_AGE_MESSAGE =
  "Circles is only for people aged 16 and over.";
export const AGE_STEP_REQUIRED_MESSAGE =
  "Confirm your date of birth to continue using Circles.";

type CalendarDate = { year: number; month: number; day: number };

type AgeAssessment =
  | { kind: "band"; band: AgeBand; age: number }
  | { kind: "under_minimum"; age: number }
  | { kind: "invalid"; reason: string };

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Strict `YYYY-MM-DD` parser that rejects impossible calendar dates such as 2009-02-30. */
export function parseDateOfBirth(value: string): CalendarDate | null {
  const match = ISO_DATE.exec(value.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1) return null;
  const probe = new Date(Date.UTC(year, month - 1, day));
  if (
    probe.getUTCFullYear() !== year ||
    probe.getUTCMonth() !== month - 1 ||
    probe.getUTCDate() !== day
  ) {
    return null;
  }
  return { year, month, day };
}

/**
 * Shapes what someone types into the date-of-birth field as `YYYY-MM-DD`. The iOS number pad
 * has no "-" key, so the separators are inserted as digits are typed; pasted or hand-typed
 * separators ("2008/05/21", "2008-05-21") are normalised the same way. Only the first eight
 * digits are kept and no trailing hyphen is added, so backspace removes digits naturally.
 */
export function formatDateOfBirthInput(raw: string): string {
  const digits = raw.replace(/\D/g, "").slice(0, 8);
  if (digits.length <= 4) return digits;
  if (digits.length <= 6) return `${digits.slice(0, 4)}-${digits.slice(4)}`;
  return `${digits.slice(0, 4)}-${digits.slice(4, 6)}-${digits.slice(6)}`;
}

/** The calendar date of `instant` in UTC, which is the zone the database also uses. */
function utcCalendarDate(instant: Date): CalendarDate {
  return {
    year: instant.getUTCFullYear(),
    month: instant.getUTCMonth() + 1,
    day: instant.getUTCDate(),
  };
}

/**
 * Whole years completed on `today`. A 29 February birthday completes a year on 1 March in
 * non-leap years, which matches PostgreSQL's `current_date - interval 'N years'` rule.
 */
export function completedYears(
  dateOfBirth: CalendarDate,
  today: CalendarDate,
): number {
  let years = today.year - dateOfBirth.year;
  if (
    today.month < dateOfBirth.month ||
    (today.month === dateOfBirth.month && today.day < dateOfBirth.day)
  ) {
    years -= 1;
  }
  return years;
}

export function ageBandForAge(age: number): AgeBand | null {
  if (age >= ADULT_AGE) return "adult";
  if (age >= MINIMUM_ACCOUNT_AGE) return "teen";
  return null;
}

export function assessDateOfBirth(
  value: string,
  now: Date = new Date(),
): AgeAssessment {
  const dateOfBirth = parseDateOfBirth(value);
  if (!dateOfBirth) {
    return {
      kind: "invalid",
      reason: "Enter your date of birth as YYYY-MM-DD.",
    };
  }
  const today = utcCalendarDate(now);
  const age = completedYears(dateOfBirth, today);
  if (age < 0) {
    return {
      kind: "invalid",
      reason: "Date of birth cannot be in the future.",
    };
  }
  if (age > MAXIMUM_DECLARED_AGE) {
    return { kind: "invalid", reason: "Check the year of your date of birth." };
  }
  const band = ageBandForAge(age);
  if (!band) return { kind: "under_minimum", age };
  return { kind: "band", band, age };
}

export const ACCOUNT_SUSPENDED_MESSAGE =
  "This account has been suspended for breaking the Circles rules.";

/** Public, client-safe status. It never includes the date of birth itself. */
export type AgeStatus =
  | { state: "required" }
  | { state: "pending_verification" }
  | { state: "refused" }
  | { state: "suspended" }
  | { state: "accepted"; band: AgeBand };

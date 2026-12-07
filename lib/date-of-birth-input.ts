/**
 * Turns whatever was typed or pasted into the date-of-birth field into `YYYY-MM-DD` progressively.
 * The iPhone number pad has no hyphen key, so the hyphens are added as digits arrive.
 */
export function formatDateOfBirthInput(raw: string): string {
  const digits = raw.replace(/\D/g, "").slice(0, 8);
  if (digits.length <= 4) return digits;
  if (digits.length <= 6) return `${digits.slice(0, 4)}-${digits.slice(4)}`;
  return `${digits.slice(0, 4)}-${digits.slice(4, 6)}-${digits.slice(6)}`;
}

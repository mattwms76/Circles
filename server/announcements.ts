import { sql, type SQL } from "drizzle-orm";
import { isRecord } from "../shared/guards";
import { requireDb } from "./require-db";

export type AnnouncementExecutor = { execute(query: SQL): Promise<unknown> };

export type ActiveAnnouncement = {
  id: string;
  title: string;
  body: string;
  severity: "info" | "warning" | "critical";
  startsAt: string;
  endsAt: string;
};

const SEVERITIES = new Set(["info", "warning", "critical"]);

function firstRow(result: unknown): unknown {
  if (isRecord(result) && Array.isArray(result.rows)) return result.rows[0];
  if (Array.isArray(result)) return result[0];
  return undefined;
}

function textField(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  const text = value.trim();
  if (text.length === 0 || text.length > max) return null;
  return text;
}

/** Accepts only the bounded objects the reader is allowed to return. */
export function parseActiveAnnouncements(value: unknown): ActiveAnnouncement[] {
  if (!Array.isArray(value) || value.length > 3) return [];
  const parsed: ActiveAnnouncement[] = [];
  for (const item of value) {
    if (!isRecord(item)) return [];
    const id = textField(item.id, 80);
    const title = textField(item.title, 80);
    const body = textField(item.body, 500);
    const severity = item.severity;
    const startsAt = textField(item.startsAt, 40);
    const endsAt = textField(item.endsAt, 40);
    if (
      !id ||
      !title ||
      !body ||
      typeof severity !== "string" ||
      !SEVERITIES.has(severity) ||
      !startsAt ||
      !endsAt
    )
      return [];
    parsed.push({
      id,
      title,
      body,
      severity: severity as ActiveAnnouncement["severity"],
      startsAt,
      endsAt,
    });
  }
  return parsed;
}

/**
 * Fail closed. A missing function, a timeout, or a malformed payload is an
 * empty list, so a read problem never blocks the rest of the app.
 */
export async function readActiveAnnouncements(
  executor: AnnouncementExecutor,
): Promise<ActiveAnnouncement[]> {
  try {
    const result = await executor.execute(sql`
      SELECT circles_admin.read_active_announcements() AS announcements
    `);
    const row = firstRow(result);
    if (!isRecord(row)) return [];
    return parseActiveAnnouncements(row.announcements);
  } catch {
    return [];
  }
}

export async function getActiveAnnouncements(): Promise<ActiveAnnouncement[]> {
  try {
    // requireDb() is the single database-down path. A failure here is an empty
    // list, so a status banner never turns into an error for the rest of the app.
    const db = await requireDb();
    return await readActiveAnnouncements(db);
  } catch {
    return [];
  }
}

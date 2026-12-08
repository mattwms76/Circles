/**
 * Preferred locale (en/es) for push and known server error localisation (migration 0076).
 * Probes for the column and falls back to English when missing or unset.
 */
import { eq, sql } from "drizzle-orm";

import { en } from "../lib/i18n/catalog/en";
import { es } from "../lib/i18n/catalog/es";
import type { Message, PluralForms } from "../lib/i18n/types";
import { apiError } from "./api-error";
import type { CirclesDatabase, CirclesTransaction } from "./db";
import { requireDb } from "./require-db";
import { ensureProfileWithDb } from "./social-core";

export type MemberLocale = "en" | "es";

type LocaleDatabase = CirclesDatabase | CirclesTransaction;

const MISSING_SCHEMA_RECHECK_MS = 60_000;
let readyProbe: { ready: boolean; checkedAt: number } | null = null;

export function resetMemberLocaleSchemaProbe(): void {
  readyProbe = null;
}

export async function memberLocaleColumnReady(
  db: LocaleDatabase,
): Promise<boolean> {
  const now = Date.now();
  if (readyProbe?.ready) return true;
  if (readyProbe && now - readyProbe.checkedAt < MISSING_SCHEMA_RECHECK_MS)
    return false;
  const result = await db.execute<{ ready: boolean }>(sql`
    select exists (
      select 1 from pg_catalog.pg_attribute a
      where a.attrelid = 'circles_app.profiles'::pg_catalog.regclass
        and a.attname = 'preferredLocale'
        and a.attnum > 0 and not a.attisdropped
    ) as ready
  `);
  const ready = result.rows[0]?.ready === true;
  readyProbe = { ready, checkedAt: now };
  return ready;
}

export function isMemberLocale(value: unknown): value is MemberLocale {
  return value === "en" || value === "es";
}

export async function getMemberPreferredLocale(
  userId: number,
): Promise<MemberLocale | null> {
  const db = await requireDb();
  if (!(await memberLocaleColumnReady(db))) return null;
  const result = await db.execute<{ preferredLocale: string | null }>(sql`
    select "preferredLocale" from circles_app.profiles where "userId" = ${userId} limit 1
  `);
  const value = result.rows[0]?.preferredLocale;
  return isMemberLocale(value) ? value : null;
}

export async function setMemberPreferredLocale(
  userId: number,
  locale: MemberLocale,
): Promise<{ preferredLocale: MemberLocale }> {
  const db = await requireDb();
  if (!(await memberLocaleColumnReady(db))) {
    apiError(
      "PRECONDITION_FAILED",
      "Locale preference is not available yet",
    );
  }
  await ensureProfileWithDb(db, userId);
  await db.execute(sql`
    update circles_app.profiles
       set "preferredLocale" = ${locale}, "updatedAt" = now()
     where "userId" = ${userId}
  `);
  return { preferredLocale: locale };
}

type Catalog = Record<string, Record<string, Message>>;

function catalogFor(locale: MemberLocale): Catalog {
  return (locale === "es" ? es : en) as unknown as Catalog;
}

function formatMessage(
  message: Message,
  params?: Record<string, string | number>,
): string {
  if (typeof message !== "string") {
    const forms = message as PluralForms;
    const count = Number(params?.count ?? 0);
    const pick =
      count === 1 && forms.one ? forms.one : forms.other ?? forms.one ?? "";
    return pick.replace(/\{(\w+)\}/g, (_, key: string) =>
      String(params?.[key] ?? ""),
    );
  }
  return message.replace(/\{(\w+)\}/g, (_, key: string) =>
    String(params?.[key] ?? ""),
  );
}

/**
 * Localises a known catalog key for a member. Falls back to English, then the key itself.
 * Safe for push titles/bodies and known error strings — never invents copy.
 */
export function localizeForLocale(
  locale: MemberLocale | null | undefined,
  key: string,
  params?: Record<string, string | number>,
): string {
  const [namespace, name] = key.split(".", 2);
  if (!namespace || !name) return key;
  const preferred = catalogFor(locale === "es" ? "es" : "en");
  const english = catalogFor("en");
  const message =
    preferred[namespace]?.[name] ?? english[namespace]?.[name];
  if (!message) return key;
  return formatMessage(message, params);
}

export async function localizeForMember(
  userId: number,
  key: string,
  params?: Record<string, string | number>,
): Promise<string> {
  const locale = await getMemberPreferredLocale(userId);
  return localizeForLocale(locale, key, params);
}

/**
 * Weekly circle digest email. Builds a plain HTML summary and sends through Resend when
 * configured. Fails closed (no send, no throw to callers of the maintenance job) when
 * RESEND_API_KEY / CIRCLES_DIGEST_FROM are missing.
 */
import { and, desc, eq, gte, inArray, sql } from "drizzle-orm";

import { circles, memberships, posts, users } from "../drizzle/schema";
import { localizeForLocale, type MemberLocale } from "./member-locale";
import type { CirclesDatabase } from "./db";
import { errorKind, logWarning } from "./log";

export type DigestSendResult = {
  attempted: number;
  sent: number;
  skippedUnconfigured: number;
  skippedNoEmail: number;
  failed: number;
};

export type CircleDigestItem = {
  circleId: number;
  circleName: string;
  postCount: number;
  sampleTexts: string[];
};

export type DigestEmailPayload = {
  to: string;
  subject: string;
  html: string;
  text: string;
};

const RESEND_URL = "https://api.resend.com/emails";

export function digestEmailConfigured(
  env: Record<string, string | undefined> = process.env,
): boolean {
  return Boolean(env.RESEND_API_KEY?.trim() && env.CIRCLES_DIGEST_FROM?.trim());
}

/** Pure template builder so tests can assert copy without a network. */
export function buildCircleDigestEmail(input: {
  recipientName: string;
  locale: MemberLocale;
  items: CircleDigestItem[];
  weekOf: string;
}): DigestEmailPayload["subject"] extends string
  ? { subject: string; html: string; text: string }
  : never {
  const subject = localizeForLocale(
    input.locale,
    "circle.weeklyDigestHeading",
    { week: input.weekOf },
  );
  const intro = localizeForLocale(input.locale, "circle.weeklyDigestIntro", {
    week: input.weekOf,
  });
  const openLine = localizeForLocale(input.locale, "circle.weeklyDigestOpen");
  const lines = input.items.map((item) => {
    const countLabel = localizeForLocale(
      input.locale,
      "circle.weeklyDigestMomentCount",
      { count: item.postCount },
    );
    const samples = item.sampleTexts
      .map((text) => `  · ${text.slice(0, 120)}`)
      .join("\n");
    return `${item.circleName}: ${countLabel}\n${samples}`;
  });
  const text = [
    `Hi ${input.recipientName},`,
    "",
    intro,
    "",
    ...lines,
    "",
    openLine,
  ].join("\n");
  const html = `
    <div style="font-family: system-ui, sans-serif; line-height: 1.5;">
      <p>Hi ${escapeHtml(input.recipientName)},</p>
      <p>${escapeHtml(intro)}</p>
      ${input.items
        .map((item) => {
          const countLabel = localizeForLocale(
            input.locale,
            "circle.weeklyDigestMomentCount",
            { count: item.postCount },
          );
          return `
        <h3 style="margin-bottom: 0.25rem;">${escapeHtml(item.circleName)}</h3>
        <p style="margin-top: 0; color: #555;">${escapeHtml(countLabel)}</p>
        <ul>${item.sampleTexts
          .map((sample) => `<li>${escapeHtml(sample.slice(0, 120))}</li>`)
          .join("")}</ul>
      `;
        })
        .join("")}
      <p>${escapeHtml(openLine)}</p>
    </div>
  `.trim();
  return { subject, html, text };
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

async function sendResendEmail(
  payload: DigestEmailPayload,
  env: Record<string, string | undefined>,
): Promise<boolean> {
  const apiKey = env.RESEND_API_KEY?.trim();
  const from = env.CIRCLES_DIGEST_FROM?.trim();
  if (!apiKey || !from) return false;
  const response = await fetch(RESEND_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from,
      to: [payload.to],
      subject: payload.subject,
      html: payload.html,
      text: payload.text,
    }),
  });
  return response.ok;
}

/**
 * Collects per-member digests for circles they belong to with activity in the last seven days.
 * Does not send when email is unconfigured — counts those as skippedUnconfigured.
 */
export async function runWeeklyCircleDigests(
  db: CirclesDatabase,
  env: Record<string, string | undefined> = process.env,
  options: { limitMembers?: number; now?: Date } = {},
): Promise<DigestSendResult> {
  const result: DigestSendResult = {
    attempted: 0,
    sent: 0,
    skippedUnconfigured: 0,
    skippedNoEmail: 0,
    failed: 0,
  };
  if (!digestEmailConfigured(env)) {
    result.skippedUnconfigured = 1;
    return result;
  }

  const now = options.now ?? new Date();
  const since = new Date(now.getTime() - 7 * 86_400_000);
  const weekOf = since.toISOString().slice(0, 10);
  const memberCap = Math.min(Math.max(options.limitMembers ?? 200, 1), 2_000);

  const activeCircleIds = await db
    .selectDistinct({ circleId: posts.circleId })
    .from(posts)
    .where(
      and(gte(posts.createdAt, since), sql`${posts.circleId} is not null`),
    );
  const circleIds = activeCircleIds
    .map((row) => row.circleId)
    .filter((id): id is number => typeof id === "number");
  if (!circleIds.length) return result;

  const members = await db
    .select({
      userId: memberships.userId,
      circleId: memberships.circleId,
      email: users.email,
      name: users.name,
    })
    .from(memberships)
    .innerJoin(users, eq(users.id, memberships.userId))
    .where(
      and(
        inArray(memberships.circleId, circleIds),
        inArray(memberships.role, ["owner", "moderator", "member"]),
      ),
    )
    .limit(memberCap * 20);

  const byUser = new Map<
    number,
    { email: string | null; name: string | null; circleIds: Set<number> }
  >();
  for (const row of members) {
    const entry = byUser.get(row.userId) ?? {
      email: row.email,
      name: row.name,
      circleIds: new Set<number>(),
    };
    entry.circleIds.add(row.circleId);
    entry.email = row.email;
    entry.name = row.name;
    byUser.set(row.userId, entry);
  }

  let processed = 0;
  for (const [userId, info] of byUser) {
    if (processed >= memberCap) break;
    processed += 1;
    result.attempted += 1;
    if (!info.email?.includes("@")) {
      result.skippedNoEmail += 1;
      continue;
    }

    const items: CircleDigestItem[] = [];
    for (const circleId of info.circleIds) {
      const circleRows = await db
        .select({ name: circles.name })
        .from(circles)
        .where(eq(circles.id, circleId))
        .limit(1);
      const name = circleRows[0]?.name;
      if (!name) continue;
      const recent = await db
        .select({ text: posts.text })
        .from(posts)
        .where(
          and(eq(posts.circleId, circleId), gte(posts.createdAt, since)),
        )
        .orderBy(desc(posts.createdAt))
        .limit(3);
      if (!recent.length) continue;
      items.push({
        circleId,
        circleName: name,
        postCount: recent.length,
        sampleTexts: recent.map((row) => row.text.trim()).filter(Boolean),
      });
    }
    if (!items.length) continue;

    const localeRows = await db.execute<{ preferredLocale: string | null }>(sql`
      select "preferredLocale" from circles_app.profiles
       where "userId" = ${userId} limit 1
    `).catch(() => ({ rows: [] as { preferredLocale: string | null }[] }));
    const locale =
      localeRows.rows[0]?.preferredLocale === "es" ? "es" : "en";
    const body = buildCircleDigestEmail({
      recipientName: info.name?.trim() || "there",
      locale,
      items,
      weekOf,
    });
    try {
      const ok = await sendResendEmail(
        { to: info.email, ...body },
        env,
      );
      if (ok) result.sent += 1;
      else result.failed += 1;
    } catch (error) {
      result.failed += 1;
      logWarning("circle_digest_send_failed", {
        kind: errorKind(error),
      });
    }
  }

  return result;
}

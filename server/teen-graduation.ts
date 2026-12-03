import { and, eq, isNull, sql } from "drizzle-orm";
import { circles, memberships } from "../drizzle/schema";
import {
  teenGraduationChoices,
  teenGraduationReminders,
} from "../drizzle/graduation-schema";
import { userAgeRecords } from "../drizzle/safety-schema";
import { ADULT_AGE } from "../shared/age";
import { viewerAgeBand } from "./age-space";
import { apiError } from "./api-error";
import type { CirclesDatabase, CirclesTransaction } from "./db";
import { requireDb } from "./require-db";
import { notifyUserPush } from "./push-notifications";
import { createCircleInTransaction } from "./social-circles";

/** Teens can choose for their circles this many days before their 18th birthday. */
export const GRADUATION_NOTICE_DAYS = 7;

const DAY_MS = 24 * 60 * 60 * 1000;

/** The 18th birthday as a UTC instant, from the stored YYYY-MM-DD date of birth. */
export function graduationBirthday(dateOfBirth: string): Date {
  const [year, month, day] = dateOfBirth.split("-").map(Number);
  return new Date(Date.UTC(year + ADULT_AGE, month - 1, day));
}

/**
 * Choices open a week before the birthday and close at it. Pure, so the window is testable
 * without a database or a clock.
 */
export function graduationNoticeOpen(dateOfBirth: string, now: Date): boolean {
  const birthday = graduationBirthday(dateOfBirth).getTime();
  return (
    now.getTime() >= birthday - GRADUATION_NOTICE_DAYS * DAY_MS &&
    now.getTime() < birthday
  );
}

type Db = CirclesDatabase | CirclesTransaction;

async function acceptedDateOfBirth(
  db: Db,
  userId: number,
): Promise<string | null> {
  const [row] = await db
    .select({
      status: userAgeRecords.status,
      dateOfBirth: userAgeRecords.dateOfBirth,
    })
    .from(userAgeRecords)
    .where(eq(userAgeRecords.userId, userId))
    .limit(1);
  if (row?.status !== "accepted" || !row.dateOfBirth) return null;
  return String(row.dateOfBirth);
}

async function ownedCircles(db: Db, userId: number) {
  return db
    .select({
      id: circles.id,
      name: circles.name,
      space: circles.space,
    })
    .from(memberships)
    .innerJoin(circles, eq(circles.id, memberships.circleId))
    .where(and(eq(memberships.userId, userId), eq(memberships.role, "owner")));
}

/**
 * What the graduation screen should show. Before the birthday: the teen's own Teen Space circles
 * and whether choices are open. After it: any moves still waiting to be created.
 */
export async function getTeenGraduationStatus(
  userId: number,
  now: Date = new Date(),
) {
  const db = await requireDb();
  const dateOfBirth = await acceptedDateOfBirth(db, userId);
  if (!dateOfBirth) return { phase: "none" as const };

  const band = await viewerAgeBand(db, userId);
  const choices = await db
    .select()
    .from(teenGraduationChoices)
    .where(eq(teenGraduationChoices.userId, userId));

  if (band === "teen") {
    const owned = (await ownedCircles(db, userId)).filter(
      (circle) => circle.space === "teen",
    );
    return {
      phase: "upcoming" as const,
      birthday: graduationBirthday(dateOfBirth).toISOString(),
      choicesOpen: graduationNoticeOpen(dateOfBirth, now),
      circles: owned.map((circle) => ({
        id: circle.id,
        name: circle.name,
        choice:
          choices.find((choice) => choice.circleId === circle.id)?.choice ??
          null,
      })),
    };
  }

  if (band === "adult") {
    const ownedTeenIds = new Set(
      (await ownedCircles(db, userId))
        .filter((circle) => circle.space === "teen")
        .map((circle) => circle.id),
    );
    const pending = choices.filter(
      (choice) =>
        choice.choice === "move" &&
        choice.movedAt === null &&
        ownedTeenIds.has(choice.circleId),
    );
    if (pending.length > 0) {
      return { phase: "moving" as const, pending: pending.length };
    }
  }
  return { phase: "none" as const };
}

/**
 * A teen chooses, for a circle they own in Teen Space, whether it moves to Adult Space after
 * their birthday. Refused outside the notice window, for non-owners, and for non-Teen circles.
 */
export async function recordGraduationChoice(
  userId: number,
  input: { circleId: number; choice: "move" | "leave" },
  now: Date = new Date(),
) {
  const db = await requireDb();
  await db.transaction(async (tx) => {
    const dateOfBirth = await acceptedDateOfBirth(tx, userId);
    if (!dateOfBirth) apiError("FORBIDDEN", "No teen record for this account.");
    if ((await viewerAgeBand(tx, userId)) !== "teen") {
      apiError("FORBIDDEN", "Only a teen can choose before their birthday.");
    }
    if (!graduationNoticeOpen(dateOfBirth, now)) {
      apiError(
        "FORBIDDEN",
        `Choices open ${GRADUATION_NOTICE_DAYS} days before your birthday.`,
      );
    }

    const [circle] = await tx
      .select({ id: circles.id, space: circles.space })
      .from(circles)
      .where(eq(circles.id, input.circleId))
      .limit(1);
    if (!circle) apiError("NOT_FOUND", "Circle not found.");
    if (circle.space !== "teen") {
      apiError("FORBIDDEN", "Only Teen Space circles can graduate.");
    }

    const [owner] = await tx
      .select({ id: memberships.id })
      .from(memberships)
      .where(
        and(
          eq(memberships.circleId, input.circleId),
          eq(memberships.userId, userId),
          eq(memberships.role, "owner"),
        ),
      )
      .limit(1);
    if (!owner) {
      apiError("FORBIDDEN", "Only the owner can choose for this circle.");
    }

    await tx
      .insert(teenGraduationChoices)
      .values({
        userId,
        circleId: input.circleId,
        choice: input.choice,
        decidedAt: now,
      })
      .onConflictDoUpdate({
        target: [teenGraduationChoices.userId, teenGraduationChoices.circleId],
        set: { choice: input.choice, decidedAt: now },
        // A move that has already happened is final.
        setWhere: isNull(teenGraduationChoices.movedAt),
      });
  });
  return { success: true } as const;
}

/**
 * After the owner's 18th birthday, create each circle they chose to move as a new adult circle.
 * Only the circle's name, description, category and privacy carry over; members do not. Each move
 * is recorded as it happens, so a retry never creates a second copy.
 */
export async function runGraduationMoves(
  userId: number,
  now: Date = new Date(),
) {
  const db = await requireDb();
  if ((await viewerAgeBand(db, userId)) !== "adult") {
    apiError("FORBIDDEN", "Moves run after your 18th birthday.");
  }

  const pending = await db
    .select({
      id: teenGraduationChoices.id,
      circleId: teenGraduationChoices.circleId,
    })
    .from(teenGraduationChoices)
    .where(
      and(
        eq(teenGraduationChoices.userId, userId),
        eq(teenGraduationChoices.choice, "move"),
        isNull(teenGraduationChoices.movedAt),
      ),
    );

  let moved = 0;
  for (const candidate of pending) {
    // Claim and verify ownership/takedown under a per-user advisory lock so concurrent calls
    // cannot create duplicate adult circles and deleted adult circles never re-run a move.
    const won = await db.transaction(async (tx) => {
      await tx.execute(
        sql`select pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('circles.graduation.move', ${userId}))`,
      );
      const [choice] = await tx
        .select()
        .from(teenGraduationChoices)
        .where(
          and(
            eq(teenGraduationChoices.id, candidate.id),
            eq(teenGraduationChoices.userId, userId),
            eq(teenGraduationChoices.choice, "move"),
            isNull(teenGraduationChoices.movedAt),
          ),
        )
        .limit(1)
        .for("update");
      if (!choice) return false;

      const [source] = await tx
        .select({
          id: circles.id,
          name: circles.name,
          description: circles.description,
          category: circles.category,
          privacy: circles.privacy,
          space: circles.space,
        })
        .from(memberships)
        .innerJoin(circles, eq(circles.id, memberships.circleId))
        .where(
          and(
            eq(circles.id, choice.circleId),
            eq(circles.space, "teen"),
            eq(memberships.userId, userId),
            eq(memberships.role, "owner"),
          ),
        )
        .limit(1);
      if (!source) {
        await tx
          .update(teenGraduationChoices)
          .set({ choice: "leave", decidedAt: now })
          .where(
            and(
              eq(teenGraduationChoices.id, choice.id),
              isNull(teenGraduationChoices.movedAt),
            ),
          );
        return false;
      }

      const createdId = await createCircleInTransaction(tx, userId, {
        name: source.name,
        description: source.description,
        category: source.category,
        privacy: source.privacy,
      });

      const [updated] = await tx
        .update(teenGraduationChoices)
        .set({ movedCircleId: createdId, movedAt: now })
        .where(
          and(
            eq(teenGraduationChoices.id, choice.id),
            isNull(teenGraduationChoices.movedAt),
          ),
        )
        .returning({ id: teenGraduationChoices.id });
      return Boolean(updated);
    });
    if (won) moved += 1;
  }
  return { moved } as const;
}

/**
 * The graduation reminder job. A teen whose 18th birthday falls inside the notice window, and who
 * owns at least one Teen Space circle, gets one push. The reminder is claimed by inserting its log
 * row first, so overlapping runs cannot send it twice.
 */
export async function sendGraduationReminders(now: Date = new Date()) {
  const db = await requireDb();
  const candidates = await db
    .select({
      userId: userAgeRecords.userId,
      dateOfBirth: userAgeRecords.dateOfBirth,
    })
    .from(userAgeRecords)
    .where(
      and(
        eq(userAgeRecords.status, "accepted"),
        // Birthdays between today and one week away: the date of birth is 18 years earlier.
        sql`${userAgeRecords.dateOfBirth} between (current_date - make_interval(years => ${ADULT_AGE}))::date
          and (current_date - make_interval(years => ${ADULT_AGE}) + interval '${sql.raw(String(GRADUATION_NOTICE_DAYS))} days')::date`,
      ),
    )
    .limit(200);

  let sent = 0;
  for (const candidate of candidates) {
    if (!candidate.dateOfBirth) continue;
    const dob = String(candidate.dateOfBirth);
    if (!graduationNoticeOpen(dob, now)) continue;

    const [owned] = await db
      .select({ id: circles.id })
      .from(memberships)
      .innerJoin(circles, eq(circles.id, memberships.circleId))
      .where(
        and(
          eq(memberships.userId, candidate.userId),
          eq(memberships.role, "owner"),
          eq(circles.space, "teen"),
        ),
      )
      .limit(1);
    if (!owned) continue;

    const [claimed] = await db
      .insert(teenGraduationReminders)
      .values({ userId: candidate.userId, sentAt: now })
      .onConflictDoNothing({ target: teenGraduationReminders.userId })
      .returning({ userId: teenGraduationReminders.userId });
    if (!claimed) continue;

    await notifyUserPush(candidate.userId, {
      title: "Teen Space closes on your birthday",
      body: "Choose what happens to your circles before then.",
      data: { kind: "teen_graduation_reminder" },
    });
    sent += 1;
  }
  return { sent } as const;
}

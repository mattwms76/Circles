/**
 * Circle events with going / maybe / no replies (migration 0070). Entry points probe for the
 * tables first: until the migration is applied, listing returns nothing and writes report that
 * events are not available yet.
 */
import { and, asc, eq, gte, inArray, sql } from "drizzle-orm";

import {
  circleEventRsvps,
  circleEvents,
} from "../drizzle/circle-events-schema";
import { profiles, users } from "../drizzle/schema";
import {
  CIRCLE_EVENT_DESCRIPTION_MAX,
  CIRCLE_EVENT_LINGER_HOURS,
  CIRCLE_EVENT_LOCATION_MAX,
  CIRCLE_EVENT_MAX_DAYS_AHEAD,
  CIRCLE_EVENT_MAX_UPCOMING,
  CIRCLE_EVENT_RSVP_STATUSES,
  CIRCLE_EVENT_TITLE_MAX,
  type CircleEvent,
  type CircleEventRsvp,
} from "../shared/circle-events";
import { apiError } from "./api-error";
import type { CirclesDatabase, CirclesTransaction } from "./db";
import {
  canModerateCircle,
  canReadCircleContent,
  isApprovedCircleRole,
  lockCircleAccessForProtectedMutation,
  lockCircleAccessForProtectedRead,
  requireDb,
} from "./social-core";

type EventsDatabase = CirclesDatabase | CirclesTransaction;

const MISSING_SCHEMA_RECHECK_MS = 60_000;
let readyProbe: { ready: boolean; checkedAt: number } | null = null;

export function resetCircleEventsSchemaProbe(): void {
  readyProbe = null;
}

export async function circleEventsReady(db: EventsDatabase): Promise<boolean> {
  const now = Date.now();
  if (readyProbe?.ready) return true;
  if (readyProbe && now - readyProbe.checkedAt < MISSING_SCHEMA_RECHECK_MS)
    return false;
  const result = await db.execute<{ ready: boolean }>(sql`
    select (pg_catalog.to_regclass('circles_app."circleEvents"') is not null
      and pg_catalog.to_regclass('circles_app."circleEventRsvps"') is not null) as ready
  `);
  const ready = result.rows[0]?.ready === true;
  readyProbe = { ready, checkedAt: now };
  return ready;
}

const NOT_AVAILABLE = "Circle events are not available yet";

export type NewCircleEvent = {
  title: string;
  description?: string;
  location?: string;
  startsAt: Date;
  endsAt?: Date | null;
};

/** Pure validation of a new event against the clock; returns an error message or null. */
export function circleEventTimingIssue(
  input: Pick<NewCircleEvent, "startsAt" | "endsAt">,
  now: Date,
): string | null {
  if (Number.isNaN(input.startsAt.getTime())) return "Choose a start time";
  if (input.startsAt.getTime() <= now.getTime())
    return "An event has to start in the future";
  const latest = now.getTime() + CIRCLE_EVENT_MAX_DAYS_AHEAD * 86_400_000;
  if (input.startsAt.getTime() > latest)
    return "Events can be scheduled up to a year ahead";
  if (input.endsAt && input.endsAt.getTime() <= input.startsAt.getTime())
    return "An event has to end after it starts";
  return null;
}

/** Upcoming events (and any started within the last few hours) for a circle you can read. */
export async function listCircleEvents(
  viewerId: number,
  circleId: number,
): Promise<CircleEvent[]> {
  const db = await requireDb();
  return db.transaction(async (tx) => {
    const { circle, role } = await lockCircleAccessForProtectedRead(
      tx,
      viewerId,
      circleId,
    );
    if (!canReadCircleContent(circle.privacy, role)) {
      apiError(
        "FORBIDDEN",
        "You must be an approved member to access this private circle",
      );
    }
    if (!(await circleEventsReady(tx))) return [];
    const since = new Date(Date.now() - CIRCLE_EVENT_LINGER_HOURS * 3_600_000);
    const rows = await tx
      .select({
        id: circleEvents.id,
        circleId: circleEvents.circleId,
        creatorId: circleEvents.creatorId,
        title: circleEvents.title,
        description: circleEvents.description,
        location: circleEvents.location,
        startsAt: circleEvents.startsAt,
        endsAt: circleEvents.endsAt,
        creatorName: profiles.name,
        creatorUserName: users.name,
      })
      .from(circleEvents)
      .innerJoin(users, eq(users.id, circleEvents.creatorId))
      .leftJoin(profiles, eq(profiles.userId, circleEvents.creatorId))
      .where(
        and(
          eq(circleEvents.circleId, circleId),
          gte(circleEvents.startsAt, since),
        ),
      )
      .orderBy(asc(circleEvents.startsAt), asc(circleEvents.id))
      .limit(CIRCLE_EVENT_MAX_UPCOMING + 10);
    if (!rows.length) return [];
    const replies = await tx
      .select({
        eventId: circleEventRsvps.eventId,
        userId: circleEventRsvps.userId,
        status: circleEventRsvps.status,
      })
      .from(circleEventRsvps)
      .where(
        inArray(
          circleEventRsvps.eventId,
          rows.map((row) => row.id),
        ),
      );
    const approved = isApprovedCircleRole(role);
    return rows.map((row) => {
      const mine = replies.find(
        (reply) => reply.eventId === row.id && reply.userId === viewerId,
      )?.status as CircleEventRsvp | undefined;
      return {
        id: row.id,
        circleId: row.circleId,
        title: row.title,
        description: row.description,
        location: row.location,
        startsAt: row.startsAt.toISOString(),
        endsAt: row.endsAt?.toISOString() ?? null,
        creatorName:
          row.creatorName?.trim() ||
          row.creatorUserName?.trim() ||
          "Circles member",
        going: replies.filter(
          (reply) => reply.eventId === row.id && reply.status === "going",
        ).length,
        maybe: replies.filter(
          (reply) => reply.eventId === row.id && reply.status === "maybe",
        ).length,
        mine: mine ?? null,
        canManage: canModerateCircle(role) || row.creatorId === viewerId,
        canRsvp: approved,
      };
    });
  });
}

/** Owners and moderators schedule events. */
export async function createCircleEvent(
  userId: number,
  circleId: number,
  input: NewCircleEvent,
): Promise<{ id: number }> {
  const title = input.title.trim();
  const description = (input.description ?? "").trim();
  const location = (input.location ?? "").trim();
  if (!title || title.length > CIRCLE_EVENT_TITLE_MAX)
    apiError("BAD_REQUEST", "Give the event a short title");
  if (description.length > CIRCLE_EVENT_DESCRIPTION_MAX)
    apiError("BAD_REQUEST", "That description is too long");
  if (location.length > CIRCLE_EVENT_LOCATION_MAX)
    apiError("BAD_REQUEST", "That location is too long");
  const timing = circleEventTimingIssue(input, new Date());
  if (timing) apiError("BAD_REQUEST", timing);
  const db = await requireDb();
  return db.transaction(async (tx) => {
    const { role } = await lockCircleAccessForProtectedMutation(
      tx,
      userId,
      circleId,
    );
    if (!canModerateCircle(role)) {
      apiError(
        "FORBIDDEN",
        "Only a circle owner or moderator may schedule events",
      );
    }
    if (!(await circleEventsReady(tx)))
      apiError("PRECONDITION_FAILED", NOT_AVAILABLE);
    const upcoming = await tx
      .select({ total: sql<number>`count(*)::int` })
      .from(circleEvents)
      .where(
        and(
          eq(circleEvents.circleId, circleId),
          gte(circleEvents.startsAt, new Date()),
        ),
      );
    if ((upcoming[0]?.total ?? 0) >= CIRCLE_EVENT_MAX_UPCOMING) {
      apiError(
        "PRECONDITION_FAILED",
        "This circle already has the most upcoming events it can hold",
      );
    }
    const created = await tx
      .insert(circleEvents)
      .values({
        circleId,
        creatorId: userId,
        title,
        description,
        location,
        startsAt: input.startsAt,
        endsAt: input.endsAt ?? null,
      })
      .returning({ id: circleEvents.id });
    return { id: created[0]!.id };
  });
}

/** The creator or a circle moderator removes an event; replies go with it. */
export async function deleteCircleEvent(
  userId: number,
  eventId: number,
): Promise<{ success: true }> {
  const db = await requireDb();
  await db.transaction(async (tx) => {
    if (!(await circleEventsReady(tx)))
      apiError("PRECONDITION_FAILED", NOT_AVAILABLE);
    const found = await tx
      .select({
        circleId: circleEvents.circleId,
        creatorId: circleEvents.creatorId,
      })
      .from(circleEvents)
      .where(eq(circleEvents.id, eventId))
      .limit(1);
    const event = found[0];
    if (!event) apiError("NOT_FOUND", "Event not found");
    const { role } = await lockCircleAccessForProtectedMutation(
      tx,
      userId,
      event.circleId,
    );
    if (!canModerateCircle(role) && event.creatorId !== userId) {
      apiError("FORBIDDEN", "You can't remove this event");
    }
    await tx.delete(circleEvents).where(eq(circleEvents.id, eventId));
  });
  return { success: true };
}

/** Approved members answer going / maybe / no, or clear their answer with `null`. */
export async function rsvpCircleEvent(
  userId: number,
  eventId: number,
  status: CircleEventRsvp | null,
): Promise<{ status: CircleEventRsvp | null }> {
  if (
    status !== null &&
    !(CIRCLE_EVENT_RSVP_STATUSES as readonly string[]).includes(status)
  ) {
    apiError("BAD_REQUEST", "That reply isn't available");
  }
  const db = await requireDb();
  await db.transaction(async (tx) => {
    if (!(await circleEventsReady(tx)))
      apiError("PRECONDITION_FAILED", NOT_AVAILABLE);
    const found = await tx
      .select({
        circleId: circleEvents.circleId,
        startsAt: circleEvents.startsAt,
      })
      .from(circleEvents)
      .where(eq(circleEvents.id, eventId))
      .limit(1);
    const event = found[0];
    if (!event) apiError("NOT_FOUND", "Event not found");
    const { role } = await lockCircleAccessForProtectedMutation(
      tx,
      userId,
      event.circleId,
    );
    if (!isApprovedCircleRole(role)) {
      apiError("FORBIDDEN", "Join this circle to reply to its events");
    }
    if (status === null) {
      await tx
        .delete(circleEventRsvps)
        .where(
          and(
            eq(circleEventRsvps.eventId, eventId),
            eq(circleEventRsvps.userId, userId),
          ),
        );
      return;
    }
    await tx
      .insert(circleEventRsvps)
      .values({ eventId, userId, status })
      .onConflictDoUpdate({
        target: [circleEventRsvps.eventId, circleEventRsvps.userId],
        set: { status, updatedAt: new Date() },
      });
  });
  return { status };
}

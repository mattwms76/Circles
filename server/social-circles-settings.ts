/**
 * Split from server/social-service.ts (13 Nov 2026 refactor).
 * social-service.ts remains the public entry point and re-exports this
 * module's public API; behaviour is unchanged.
 */
import { and, eq } from "drizzle-orm";

import { circles, memberships } from "../drizzle/schema";
import type { Circle } from "../shared/social";
import { assertCircleInViewerSpace } from "./age-space";
import { apiError } from "./api-error";
import {
  normalizeCirclePrompt,
  readCirclePrompt,
  writeCirclePrompt,
} from "./circle-prompt";
import {
  canModerateCircle,
  canReadCircleContent,
  lockCircleAccessForProtectedMutation,
  lockCircleAccessForProtectedRead,
  lockCircleForProtectedMutation,
  requireDb,
} from "./social-core";

import {
  circleOutputWithDb,
  normalizeCircleHomeId,
} from "./social-circles-core";
import { getActorAndTargetRoles } from "./social-circles-membership";

/** One active prompt per circle. An empty body clears it. Responses keep the prompt text they answered. */
export async function getCirclePrompt(
  viewerId: number | null,
  circleId: number,
) {
  const normalizedCircleId = normalizeCircleHomeId(circleId);
  const db = await requireDb();
  return db.transaction(async (tx) => {
    const { circle, role } = await lockCircleAccessForProtectedRead(
      tx,
      viewerId,
      normalizedCircleId,
    );
    if (!canReadCircleContent(circle.privacy, role)) {
      apiError(
        "FORBIDDEN",
        "You must be an approved member to access this private circle",
      );
    }
    return readCirclePrompt(tx, normalizedCircleId, viewerId);
  });
}

export async function setCirclePrompt(
  userId: number,
  circleId: number,
  rawBody: string,
): Promise<{ success: true }> {
  let body: string;
  try {
    body = normalizeCirclePrompt(rawBody);
  } catch {
    apiError("BAD_REQUEST", "Circle prompt is too long");
  }
  const normalizedCircleId = normalizeCircleHomeId(circleId);
  const db = await requireDb();
  await db.transaction(async (tx) => {
    const { role } = await lockCircleAccessForProtectedMutation(
      tx,
      userId,
      normalizedCircleId,
    );
    if (!canModerateCircle(role)) {
      apiError(
        "FORBIDDEN",
        "Only a circle owner or moderator may manage the circle prompt",
      );
    }
    await writeCirclePrompt(tx, normalizedCircleId, userId, body);
  });
  return { success: true };
}

/**
 * Owner-only circle settings. Rename, description and privacy are the properties a creator could
 * previously only choose once, at creation, with no way back. Every field is optional so a caller
 * can change one thing without resending the rest.
 */
export async function updateCircle(
  actorId: number,
  circleId: number,
  input: {
    name?: string;
    description?: string;
    category?: string;
    privacy?: "public" | "private";
  },
): Promise<Circle> {
  const db = await requireDb();
  const next = {
    ...(input.name !== undefined ? { name: input.name.trim() } : {}),
    ...(input.description !== undefined
      ? { description: input.description.trim() }
      : {}),
    ...(input.category !== undefined
      ? { category: input.category.trim() }
      : {}),
    ...(input.privacy !== undefined ? { privacy: input.privacy } : {}),
  };
  if (Object.keys(next).length === 0) {
    apiError("BAD_REQUEST", "No circle changes were supplied");
  }
  await db.transaction(async (tx) => {
    const circle = await lockCircleForProtectedMutation(tx, circleId);
    await assertCircleInViewerSpace(tx, actorId, circle);
    if (circle.ownerId !== actorId) {
      apiError("FORBIDDEN", "Only the circle owner may change its settings");
    }
    await tx
      .update(circles)
      .set({ ...next, updatedAt: new Date() })
      .where(eq(circles.id, circleId));
  });
  return circleOutputWithDb(db, circleId, actorId);
}

/**
 * Hands the circle to another approved member. The owner becomes a moderator so they keep a
 * presence but no authority; a circle can never be left without exactly one owner.
 */
export async function transferCircleOwnership(
  actorId: number,
  circleId: number,
  targetUserId: number,
): Promise<{ success: true }> {
  const db = await requireDb();
  await db.transaction(async (tx) => {
    const circle = await lockCircleForProtectedMutation(tx, circleId);
    await assertCircleInViewerSpace(tx, actorId, circle);
    if (circle.ownerId !== actorId) {
      apiError("FORBIDDEN", "Only the circle owner may transfer it");
    }
    if (targetUserId === actorId) {
      apiError("BAD_REQUEST", "You already own this circle");
    }
    const { targetRole } = await getActorAndTargetRoles(
      tx,
      actorId,
      circleId,
      targetUserId,
    );
    if (targetRole !== "member" && targetRole !== "moderator") {
      apiError(
        "PRECONDITION_FAILED",
        "Only an approved member can take ownership",
      );
    }
    await tx
      .update(memberships)
      .set({ role: "moderator", updatedAt: new Date() })
      .where(
        and(
          eq(memberships.circleId, circleId),
          eq(memberships.userId, actorId),
        ),
      );
    await tx
      .update(memberships)
      .set({ role: "owner", updatedAt: new Date() })
      .where(
        and(
          eq(memberships.circleId, circleId),
          eq(memberships.userId, targetUserId),
        ),
      );
    await tx
      .update(circles)
      .set({ ownerId: targetUserId, updatedAt: new Date() })
      .where(eq(circles.id, circleId));
  });
  return { success: true };
}

/**
 * Deletes a circle and everything hanging off it. Owner-only, and deliberately unambiguous: the
 * rows cascade, so this is offered only for a circle the owner actually wants gone.
 */
export async function deleteCircle(
  actorId: number,
  circleId: number,
): Promise<{ success: true }> {
  const db = await requireDb();
  await db.transaction(async (tx) => {
    const circle = await lockCircleForProtectedMutation(tx, circleId);
    await assertCircleInViewerSpace(tx, actorId, circle);
    if (circle.ownerId !== actorId) {
      apiError("FORBIDDEN", "Only the circle owner may delete it");
    }
    await tx.delete(circles).where(eq(circles.id, circleId));
  });
  return { success: true };
}

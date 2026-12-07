import { and, asc, eq, ne, sql } from "drizzle-orm";
import { circles, memberships } from "../drizzle/schema";
import {
  accountSuspensions,
  userAgeRecords,
  userBlocks,
} from "../drizzle/safety-schema";
import { ageBandSql, eligibleAgeRecord } from "./age-space";
import { apiError } from "./api-error";
import type { CirclesTransaction } from "./db";

type GovernedCircle = {
  id: number;
  ownerId: number;
  space: "teen" | "adult" | null;
};

/**
 * When a circle's owner is no longer in that circle's age space, hand it to the
 * longest-standing eligible moderator, then member. If nobody in the space can
 * take it, new posts, chat and live in the circle stop until someone eligible joins.
 */
export async function repairCircleGovernance(
  tx: CirclesTransaction,
  circleId: number,
  options: { freezeWrites: boolean },
): Promise<void> {
  const [circle] = await tx
    .select({ id: circles.id, ownerId: circles.ownerId, space: circles.space })
    .from(circles)
    .where(eq(circles.id, circleId))
    .limit(1);
  if (!circle?.space || circle.ownerId == null) return;
  const governed: GovernedCircle = circle;
  if (await ownerIsEligible(tx, governed)) return;
  const successor = await nextEligibleMember(tx, governed, circle.ownerId);
  if (!successor) {
    if (options.freezeWrites) {
      apiError(
        "FORBIDDEN",
        "This circle needs an eligible moderator in its age space before anything new can be posted.",
        "needs_moderator",
      );
    }
    return;
  }
  await tx
    .update(memberships)
    .set({ role: "member" })
    .where(
      and(
        eq(memberships.circleId, circleId),
        eq(memberships.userId, circle.ownerId),
        eq(memberships.role, "owner"),
      ),
    );
  await tx
    .update(memberships)
    .set({ role: "owner" })
    .where(
      and(
        eq(memberships.circleId, circleId),
        eq(memberships.userId, successor),
      ),
    );
  await tx
    .update(circles)
    .set({ ownerId: successor })
    .where(eq(circles.id, circleId));
}

/** A departure must leave somebody in the circle's age space who can moderate it. */
export async function assertDepartureKeepsEligibleModerator(
  tx: CirclesTransaction,
  circle: { id: number; space: "teen" | "adult" | null },
  departingUserId: number,
): Promise<void> {
  if (!circle.space) return;
  const rows = await tx.execute(sql`
    select 1 as ok
    from ${memberships} as staying
    where staying."circleId" = ${circle.id}
      and staying."userId" <> ${departingUserId}::integer
      and staying.role in ('owner', 'moderator', 'member')
      and exists (
        select 1 from ${userAgeRecords} as staying_age
        where staying_age."userId" = staying."userId"
          and ${eligibleAgeRecord("staying_age")}
          and ${ageBandSql(sql.raw('staying_age."dateOfBirth"'))} = ${circle.space}
      )
      and not exists (
        select 1 from ${accountSuspensions} as staying_suspension
        where staying_suspension."userId" = staying."userId"
      )
    limit 1
  `);
  if (!rows.rows.length) {
    apiError(
      "FORBIDDEN",
      "This circle needs another eligible moderator in its age space before you can leave.",
      "needs_moderator",
    );
  }
}

/** Hands every circle with an out-of-space owner to an eligible member. Writes stay frozen when nobody qualifies. */
export async function repairAllCircleGovernance(
  tx: CirclesTransaction,
): Promise<{ transferred: number; held: number }> {
  const owned = await tx
    .select({ id: circles.id })
    .from(circles)
    .where(sql`${circles.space} is not null`);
  let transferred = 0;
  let held = 0;
  for (const circle of owned) {
    const [before] = await tx
      .select({ ownerId: circles.ownerId })
      .from(circles)
      .where(eq(circles.id, circle.id))
      .limit(1);
    await repairCircleGovernance(tx, circle.id, { freezeWrites: false });
    const [after] = await tx
      .select({ ownerId: circles.ownerId })
      .from(circles)
      .where(eq(circles.id, circle.id))
      .limit(1);
    if (before && after && before.ownerId !== after.ownerId) transferred += 1;
    else if (
      before &&
      !(await ownerIsEligible(tx, {
        id: circle.id,
        ownerId: after?.ownerId ?? before.ownerId,
        space:
          (
            await tx
              .select({ space: circles.space })
              .from(circles)
              .where(eq(circles.id, circle.id))
              .limit(1)
          )[0]?.space ?? null,
      }))
    ) {
      held += 1;
    }
  }
  return { transferred, held };
}

async function ownerIsEligible(
  tx: CirclesTransaction,
  circle: GovernedCircle,
): Promise<boolean> {
  if (!circle.space) return false;
  const rows = await tx.execute(sql`
    select 1 as ok
    from ${memberships} as owner_membership
    where owner_membership."circleId" = ${circle.id}
      and owner_membership."userId" = ${circle.ownerId}::integer
      and owner_membership.role = 'owner'
      and exists (
        select 1 from ${userAgeRecords} as owner_age
        where owner_age."userId" = owner_membership."userId"
          and ${eligibleAgeRecord("owner_age")}
          and ${ageBandSql(sql.raw('owner_age."dateOfBirth"'))} = ${circle.space}
      )
      and not exists (
        select 1 from ${accountSuspensions} as owner_suspension
        where owner_suspension."userId" = owner_membership."userId"
      )
  `);
  return rows.rows.length > 0;
}

async function nextEligibleMember(
  tx: CirclesTransaction,
  circle: GovernedCircle,
  ownerId: number,
): Promise<number | null> {
  if (!circle.space) return null;
  const [successor] = await tx
    .select({ userId: memberships.userId })
    .from(memberships)
    .where(
      and(
        eq(memberships.circleId, circle.id),
        ne(memberships.userId, ownerId),
        sql`${memberships.role} in ('moderator', 'member')`,
        sql`not exists (
          select 1 from ${accountSuspensions} as successor_suspension
          where successor_suspension."userId" = ${memberships.userId}
        )`,
        sql`exists (
          select 1 from ${userAgeRecords} as successor_age
          where successor_age."userId" = ${memberships.userId}
            and ${eligibleAgeRecord("successor_age")}
            and ${ageBandSql(sql.raw('successor_age."dateOfBirth"'))} = ${circle.space}
        )`,
        sql`not exists (
          select 1 from ${userBlocks} as successor_block
          where (successor_block."blockerId" = ${ownerId}::integer and successor_block."blockedId" = ${memberships.userId})
             or (successor_block."blockerId" = ${memberships.userId} and successor_block."blockedId" = ${ownerId}::integer)
        )`,
      ),
    )
    .orderBy(
      sql`case when ${memberships.role} = 'moderator' then 0 else 1 end`,
      asc(memberships.createdAt),
      asc(memberships.id),
    )
    .limit(1);
  return successor?.userId ?? null;
}

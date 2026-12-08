/**
 * Split from server/social-service.ts (13 Nov 2026 refactor).
 * social-service.ts remains the public entry point and re-exports this
 * module's public API; behaviour is unchanged.
 */
import { repairCircleGovernance } from "./circle-governance";
import { loadPostMediaAlt } from "./post-media-alts";
import { loadPostVideoPoster } from "./post-video-posters";
import { SocialMediaEncryptionUnavailableError } from "./media-errors";
import { and, eq, getTableColumns, sql } from "drizzle-orm";

import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
} from "node:crypto";

import {
  isTrustedStarterMediaUrl,
  managedSocialMediaKeyFromUrl,
} from "../shared/media";
import {
  bookmarks,
  circles,
  comments,
  follows,
  memberships,
  mediaDeletionJobs,
  posts,
  profiles,
  reactions,
  socialUploads,
  users,
} from "../drizzle/schema";
import type { Post, Profile } from "../shared/social";
import { type CirclesDatabase, type CirclesTransaction } from "./db";
import { requireDb } from "./require-db";
import { notMutedByViewerSql } from "./dm-safety-service";
import {
  assertCircleInViewerSpace,
  assertContentInViewerSpace,
  assertUserVisibleToViewer,
  isTakenDown,
  notTakenDownSql,
  viewerCanSeeUserSql,
} from "./age-space";
import { apiError } from "./api-error";
import { assertPlatformUploadSize } from "./platform-settings";
import { appColumnInstalled } from "./undefined-column";

export type CircleRole = "owner" | "moderator" | "member" | "pending";

type ApprovedCircleRole = Exclude<CircleRole, "pending">;

export type Database = CirclesDatabase;

export type SocialTransaction = CirclesTransaction;

export const APPROVED_ROLES: readonly ApprovedCircleRole[] = [
  "owner",
  "moderator",
  "member",
];

export const DEFAULT_AVATAR = "";

/**
 * Escapes SQL LIKE/ILIKE wildcard characters in user-supplied search text so a
 * literal `%` or `_` in a query matches itself instead of acting as a wildcard.
 * Callers wrap the result in their own `%...%` needles.
 */
export function escapeSearchLikePattern(value: string): string {
  return value.replace(/[\\%_]/g, "\\$&");
}

const MEDIA_ENCRYPTION_MAGIC = Buffer.from("CIRMED01", "ascii");

const MEDIA_ENCRYPTION_IV_BYTES = 12;

const MEDIA_ENCRYPTION_TAG_BYTES = 16;

export const SOCIAL_MEDIA_FRAME_OVERHEAD =
  MEDIA_ENCRYPTION_MAGIC.length +
  MEDIA_ENCRYPTION_IV_BYTES +
  MEDIA_ENCRYPTION_TAG_BYTES;

const MEDIA_KEY_LABEL = "circles-media-v1";

/** Legacy frames were sealed with SHA-256(session secret || "circles-media-v1"). Decrypt still accepts them. */
export function legacyMediaEncryptionKey(secret: string): Buffer {
  return createHash("sha256").update(secret).update(MEDIA_KEY_LABEL).digest();
}

/**
 * Dedicated key for new media. A 32-byte standard base64 value is used as-is.
 * A passphrase of at least 32 characters is hashed so operators are not forced
 * to invent raw key bytes. The session secret is no longer the key for new writes,
 * so rotating it no longer orphans stored uploads.
 */
export function dedicatedMediaEncryptionKey(
  env: NodeJS.ProcessEnv = process.env,
): Buffer | null {
  const raw = env.CIRCLES_MEDIA_ENCRYPTION_KEY;
  if (typeof raw !== "string" || raw.length === 0) return null;
  if (raw !== raw.trim() || /[\u0000-\u001F\u007F]/.test(raw)) {
    throw new SocialMediaEncryptionUnavailableError();
  }
  const decoded = Buffer.from(raw, "base64");
  if (
    decoded.length === 32 &&
    decoded.toString("base64").replace(/=+$/, "") === raw.replace(/=+$/, "")
  ) {
    return decoded;
  }
  if (raw.length >= 32) return createHash("sha256").update(raw).digest();
  throw new SocialMediaEncryptionUnavailableError();
}

function frameWithKey(plaintext: Buffer, key: Buffer): Buffer {
  const iv = randomBytes(MEDIA_ENCRYPTION_IV_BYTES);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  return Buffer.concat([
    MEDIA_ENCRYPTION_MAGIC,
    iv,
    cipher.getAuthTag(),
    ciphertext,
  ]);
}

function openFrame(framed: Buffer, key: Buffer): Buffer {
  if (
    framed.length < SOCIAL_MEDIA_FRAME_OVERHEAD ||
    !framed
      .subarray(0, MEDIA_ENCRYPTION_MAGIC.length)
      .equals(MEDIA_ENCRYPTION_MAGIC)
  ) {
    throw new Error("Invalid encrypted social media frame");
  }
  const ivStart = MEDIA_ENCRYPTION_MAGIC.length;
  const tagStart = ivStart + MEDIA_ENCRYPTION_IV_BYTES;
  const ciphertextStart = tagStart + MEDIA_ENCRYPTION_TAG_BYTES;
  const decipher = createDecipheriv(
    "aes-256-gcm",
    key,
    framed.subarray(ivStart, tagStart),
  );
  decipher.setAuthTag(framed.subarray(tagStart, ciphertextStart));
  return Buffer.concat([
    decipher.update(framed.subarray(ciphertextStart)),
    decipher.final(),
  ]);
}

export function encryptSocialMedia(
  plaintext: Buffer,
  secret: string | undefined = process.env.CIRCLES_SESSION_SECRET,
): Buffer {
  const dedicated = dedicatedMediaEncryptionKey();
  const key = dedicated ?? (secret ? legacyMediaEncryptionKey(secret) : null);
  if (!key) throw new SocialMediaEncryptionUnavailableError();
  return frameWithKey(plaintext, key);
}

export function decryptSocialMedia(
  framed: Buffer,
  secret: string | undefined = process.env.CIRCLES_SESSION_SECRET,
): Buffer {
  const keys: Buffer[] = [];
  const dedicated = dedicatedMediaEncryptionKey();
  if (dedicated) keys.push(dedicated);
  if (secret) keys.push(legacyMediaEncryptionKey(secret));
  if (!keys.length) throw new SocialMediaEncryptionUnavailableError();
  let last: unknown;
  for (const key of keys) {
    try {
      return openFrame(framed, key);
    } catch (error) {
      last = error;
    }
  }
  throw last instanceof Error
    ? last
    : new Error("Invalid encrypted social media frame");
}

export { requireDb };

export function countValue(value: unknown): number {
  const count = Number(value ?? 0);
  return Number.isFinite(count) ? count : 0;
}

export function toIso(value: Date): string {
  return value.toISOString();
}

export function isApprovedCircleRole(
  role: CircleRole | null | undefined,
): role is ApprovedCircleRole {
  return (
    role !== null &&
    role !== undefined &&
    APPROVED_ROLES.includes(role as ApprovedCircleRole)
  );
}

export function canModerateCircle(
  role: CircleRole | null | undefined,
): boolean {
  return role === "owner" || role === "moderator";
}

export function canViewPendingMembers(
  role: CircleRole | null | undefined,
): boolean {
  return canModerateCircle(role);
}

export function canSetCircleRole(
  actorRole: CircleRole | null | undefined,
  targetRole: CircleRole | null | undefined,
): boolean {
  return (
    actorRole === "owner" &&
    targetRole !== null &&
    targetRole !== undefined &&
    targetRole !== "owner"
  );
}

export function canRemoveCircleMember(
  actorRole: CircleRole | null | undefined,
  targetRole: CircleRole | null | undefined,
): boolean {
  if (!targetRole || targetRole === "owner") return false;
  if (actorRole === "owner") return true;
  return (
    actorRole === "moderator" &&
    (targetRole === "member" || targetRole === "pending")
  );
}

export function canReadCircleContent(
  privacy: "public" | "private",
  role: CircleRole | null | undefined,
): boolean {
  return privacy === "public" || isApprovedCircleRole(role);
}

export async function membershipRoleWithDb(
  db: Database | SocialTransaction,
  userId: number | null | undefined,
  circleId: number,
): Promise<CircleRole | null> {
  if (!userId) return null;
  const rows = await db
    .select({ role: memberships.role })
    .from(memberships)
    .where(
      and(eq(memberships.circleId, circleId), eq(memberships.userId, userId)),
    )
    .limit(1);
  return (rows[0]?.role as CircleRole | undefined) ?? null;
}

const circleColumnsBeforePause = {
  id: circles.id,
  ownerId: circles.ownerId,
  name: circles.name,
  description: circles.description,
  category: circles.category,
  privacy: circles.privacy,
  image: circles.image,
  color: circles.color,
  createdAt: circles.createdAt,
  updatedAt: circles.updatedAt,
  welcomeMessage: circles.welcomeMessage,
  rules: circles.rules,
  pinnedPostId: circles.pinnedPostId,
  space: circles.space,
};

/**
 * 0062 adds circles.paused. Fixtures that predate it have no pause flag, and adding the
 * column alone makes the approved-product catalog fail closed. A missing column is the
 * pre-0062 shape (nothing is paused), not a boolean we invent while the column exists.
 */
type CircleRow = typeof circles.$inferSelect;

async function readLockedCircle(
  db: Database | SocialTransaction,
  circleId: number,
  mode: "update" | "share" | "none",
): Promise<CircleRow> {
  const legacy = (await appColumnInstalled(db, "circles", "paused")) === false;
  const load = (executor: Database | SocialTransaction) => {
    const query = legacy
      ? executor
          .select(circleColumnsBeforePause)
          .from(circles)
          .where(eq(circles.id, circleId))
          .limit(1)
      : executor
          .select()
          .from(circles)
          .where(eq(circles.id, circleId))
          .limit(1);
    if (mode === "update") return query.for("update");
    if (mode === "share") return query.for("share");
    return query;
  };
  const rows = await load(db);
  const circle = rows[0];
  if (!circle) apiError("NOT_FOUND", "Circle not found");
  const paused = "paused" in circle ? circle.paused : false;
  return { ...circle, paused: typeof paused === "boolean" ? paused : false };
}

export async function readCircleById(
  db: Database | SocialTransaction,
  circleId: number,
) {
  return readLockedCircle(db, circleId, "none");
}

export async function lockCircleForProtectedMutation(
  tx: SocialTransaction,
  circleId: number,
) {
  return readLockedCircle(tx, circleId, "update");
}

async function lockCircleForProtectedRead(
  tx: SocialTransaction,
  circleId: number,
) {
  return readLockedCircle(tx, circleId, "share");
}

export async function lockCircleAccessForProtectedMutation(
  tx: SocialTransaction,
  userId: number,
  circleId: number,
) {
  const circle = await lockCircleForProtectedMutation(tx, circleId);
  await assertCircleInViewerSpace(tx, userId, circle);
  const role = await membershipRoleWithDb(tx, userId, circleId);
  if (isApprovedCircleRole(role)) {
    await repairCircleGovernance(tx, circleId, { freezeWrites: true });
  }
  return { circle, role };
}

export async function lockCircleAccessForProtectedRead(
  tx: SocialTransaction,
  userId: number | null,
  circleId: number,
) {
  const circle = await lockCircleForProtectedRead(tx, circleId);
  await assertCircleInViewerSpace(tx, userId, circle);
  const role = await membershipRoleWithDb(tx, userId, circleId);
  return { circle, role };
}

export async function getCircleContentAccessForProtectedRead(
  tx: SocialTransaction,
  userId: number | null,
  circleId: number,
): Promise<{ privacy: "public" | "private"; role: CircleRole | null } | null> {
  const { circle, role } = await lockCircleAccessForProtectedRead(
    tx,
    userId,
    circleId,
  );
  if (!canReadCircleContent(circle.privacy, role)) return null;
  return { privacy: circle.privacy, role };
}

export async function postRowOrThrow(
  db: Database | SocialTransaction,
  postId: number,
) {
  const rows = await db
    .select()
    .from(posts)
    .where(eq(posts.id, postId))
    .limit(1);
  if (!rows[0]) apiError("NOT_FOUND", "Post not found");
  // Taken-down posts are gone for everyone, including their author.
  if (await isTakenDown(db, "post", postId)) {
    apiError("NOT_FOUND", "Post not found");
  }
  return rows[0];
}

export async function ensureProfileWithDb(
  db: Database | SocialTransaction,
  userId: number,
): Promise<Profile> {
  const existing = await findProfileWithDb(db, userId, userId);
  if (existing) return existing;

  const userRows = await db
    .select({ name: users.name })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  const user = userRows[0];
  if (!user) apiError("NOT_FOUND", "User not found");

  const name = user.name?.trim() || "Circles member";
  for (let attempt = 0; attempt < 16; attempt++) {
    // Keep the historical default when free; unpredictable fallback handles cannot be
    // preclaimed en masse. The unique indexes arbitrate both collisions atomically.
    const handle =
      attempt === 0
        ? `member-${userId}`
        : `member-${userId}-${randomBytes(12).toString("hex")}`;
    await db
      .insert(profiles)
      .values({ userId, name, handle, bio: "", avatar: DEFAULT_AVATAR })
      .onConflictDoNothing();
    // A userId conflict means another initializer won; a handle conflict means retry.
    // DO NOTHING avoids poisoning an enclosing transaction with a unique violation.
    const profile = await findProfileWithDb(db, userId, userId);
    if (profile) return profile;
  }
  apiError("CONFLICT", "Unable to allocate a profile handle; try again");
}

export async function displayProfileWithDb(
  db: Database | SocialTransaction,
  userId: number,
  viewerId: number | null = null,
): Promise<Profile> {
  const existing = await findProfileWithDb(db, userId, viewerId);
  if (existing) return existing;

  const badgeInstalled = await appColumnInstalled(
    db,
    "users",
    "operatorVerified",
  );
  const userRows =
    badgeInstalled === false
      ? await db
          .select({ name: users.name })
          .from(users)
          .where(eq(users.id, userId))
          .limit(1)
      : await db
          .select({
            name: users.name,
            operatorVerified: users.operatorVerified,
          })
          .from(users)
          .where(eq(users.id, userId))
          .limit(1);
  const user = userRows[0];
  const name = user?.name?.trim() || "Circles member";
  const operatorVerified =
    user &&
    "operatorVerified" in user &&
    typeof user.operatorVerified === "boolean"
      ? user.operatorVerified
      : undefined;
  return {
    id: userId,
    name,
    handle: `member-${userId}`,
    bio: "",
    avatar: DEFAULT_AVATAR,
    followers: 0,
    following: 0,
    ...(operatorVerified === undefined ? {} : { operatorVerified }),
    ...(viewerId ? { isFollowing: false } : {}),
  };
}

export type DateIdCursor = { createdAt: Date; id: number };

export type CircleDateIdCursor = DateIdCursor & { createdAtExact?: string };

export type IdCursor = { id: number };

export type CursorPage<Item, Cursor> = {
  items: Item[];
  nextCursor: Cursor | null;
  hasMore: boolean;
};

const SOCIAL_PAGE_DEFAULT_LIMIT = 20;

const SOCIAL_PAGE_MAX_LIMIT = 50;

export const SOCIAL_LEGACY_LIST_MAX_LIMIT = SOCIAL_PAGE_MAX_LIMIT;

export function socialPageLimit(value: number | undefined): number {
  return Math.min(
    Math.max(Math.floor(value ?? SOCIAL_PAGE_DEFAULT_LIMIT), 1),
    SOCIAL_PAGE_MAX_LIMIT,
  );
}

type DateIdPageRow = {
  id: number;
  createdAt: Date;
  preciseCreatedAt?: string | null;
};

export async function mapBoundedDateIdPage<Row extends DateIdPageRow, Item>(
  rows: readonly Row[],
  limit: number,
  mapItem: (row: Row) => Item | Promise<Item>,
): Promise<CursorPage<Item, CircleDateIdCursor>> {
  const pageRows = rows.slice(0, limit);
  const hasMore = rows.length > limit;
  const last = pageRows[pageRows.length - 1];
  return {
    items: await Promise.all(pageRows.map(mapItem)),
    nextCursor:
      hasMore && last
        ? {
            createdAt: last.createdAt,
            id: last.id,
            ...(last.preciseCreatedAt
              ? { createdAtExact: last.preciseCreatedAt }
              : {}),
          }
        : null,
    hasMore,
  };
}

export async function assertPostAccessForProtectedMutation(
  tx: SocialTransaction,
  userId: number,
  postId: number,
) {
  const post = await postRowOrThrow(tx, postId);
  await assertUserVisibleToViewer(tx, userId, post.authorId, "Post not found");
  await assertContentInViewerSpace(tx, userId, post, "Post not found");
  if (!post.circleId) {
    return { post, circle: null, role: null as CircleRole | null };
  }
  const { circle, role } = await lockCircleAccessForProtectedMutation(
    tx,
    userId,
    post.circleId,
  );
  if (!canReadCircleContent(circle.privacy, role)) {
    apiError(
      "FORBIDDEN",
      "You must be an approved member to access this private circle",
    );
  }
  return { post, circle, role };
}

export async function postOutputWithDb(
  db: Database | SocialTransaction,
  postId: number,
  viewerId: number | null,
): Promise<Post> {
  const post = await postRowOrThrow(db, postId);
  // Every Post DTO passes through here, so it is the last line of Teen/Adult separation.
  await assertUserVisibleToViewer(
    db,
    viewerId,
    post.authorId,
    "Post not found",
  );
  await assertContentInViewerSpace(db, viewerId, post, "Post not found");
  const circle = post.circleId
    ? await db
        .select({ name: circles.name, space: circles.space })
        .from(circles)
        .where(eq(circles.id, post.circleId))
        .limit(1)
    : [];
  if (circle[0])
    await assertCircleInViewerSpace(db, viewerId, circle[0], "Post not found");
  const [author, likesResult, commentsResult, likedRows, savedRows] =
    await Promise.all([
      displayProfileWithDb(db, post.authorId, viewerId),
      db
        .select({ total: sql<number>`count(*)` })
        .from(reactions)
        .where(eq(reactions.postId, post.id)),
      db
        .select({ total: sql<number>`count(*)` })
        .from(comments)
        .where(
          and(
            eq(comments.postId, post.id),
            viewerCanSeeUserSql(viewerId, comments.authorId),
            notTakenDownSql("comment", comments.id),
            // The list excludes muted authors, so the count must too or the post shows a
            // number nobody can reconcile against the thread.
            viewerId
              ? notMutedByViewerSql(viewerId, comments.authorId)
              : sql`true`,
          ),
        ),
      viewerId
        ? db
            .select({ id: reactions.id })
            .from(reactions)
            .where(
              and(
                eq(reactions.postId, post.id),
                eq(reactions.userId, viewerId),
              ),
            )
            .limit(1)
        : Promise.resolve([]),
      viewerId
        ? db
            .select({ id: bookmarks.id })
            .from(bookmarks)
            .where(
              and(
                eq(bookmarks.postId, post.id),
                eq(bookmarks.userId, viewerId),
              ),
            )
            .limit(1)
        : Promise.resolve([]),
    ]);
  const mediaPoster =
    post.mediaType === "video" ? await loadPostVideoPoster(db, post.id) : null;
  const mediaAlt = post.media ? await loadPostMediaAlt(db, post.id) : null;
  const { loadPostExtraMedia } = await import("./post-extra-media");
  const mediaExtras =
    post.mediaType === "photo" ? await loadPostExtraMedia(db, post.id) : [];

  return {
    id: post.id,
    author,
    circleId: post.circleId,
    circleName: circle[0]?.name ?? null,
    text: post.text,
    media: post.media,
    mediaType: post.mediaType,
    ...(mediaPoster ? { mediaPoster } : {}),
    ...(mediaAlt ? { mediaAlt } : {}),
    ...(mediaExtras.length ? { mediaExtras } : {}),
    likes: countValue(likesResult[0]?.total),
    comments: countValue(commentsResult[0]?.total),
    liked: likedRows.length > 0,
    saved: savedRows.length > 0,
    createdAt: toIso(post.createdAt),
    // Creation can touch the row a moment later (poster, receipt), so only a clear gap counts.
    ...(post.updatedAt &&
    post.updatedAt.getTime() - post.createdAt.getTime() > 60_000
      ? { edited: true }
      : {}),
  };
}

export type LockedManagedUpload = {
  id: number;
  storageKey: string;
  url: string;
  mimeType: string;
};

export async function assertMediaOwnership(
  db: SocialTransaction,
  userId: number,
  media?: string,
): Promise<LockedManagedUpload | undefined> {
  if (!media) return;
  const key = managedSocialMediaKeyFromUrl(media);
  if (!key) {
    if (!isTrustedStarterMediaUrl(media)) {
      apiError(
        "BAD_REQUEST",
        "Media must be a canonical managed upload or an approved starter asset",
      );
    }
    return;
  }
  const owned = await db
    .select({
      id: socialUploads.id,
      storageKey: socialUploads.storageKey,
      url: socialUploads.url,
      mimeType: socialUploads.mimeType,
      bytes: socialUploads.bytes,
    })
    .from(socialUploads)
    .where(
      and(eq(socialUploads.userId, userId), eq(socialUploads.storageKey, key)),
    )
    .limit(1)
    .for("update");
  const upload = owned[0];
  if (!upload)
    apiError("FORBIDDEN", "You can only attach your own uploaded media");
  const deletion = await db
    .select({ id: mediaDeletionJobs.id })
    .from(mediaDeletionJobs)
    .where(eq(mediaDeletionJobs.storageKey, key))
    .limit(1);
  if (deletion.length) {
    apiError("CONFLICT", "This upload is pending or has completed deletion");
  }
  if (upload.storageKey !== key || upload.url !== media) {
    apiError("FORBIDDEN", "Media must match the recorded managed upload URL");
  }
  // Storage admission is not a permanent attachment permission. Recheck the
  // recorded verified byte count while the existing owner upload lock is held.
  // The v2 settings reader adds no settings-row lock to this lock order.
  await assertPlatformUploadSize(db, upload.bytes);
  return upload;
}

export async function findProfileWithDb(
  db: Database | SocialTransaction,
  userId: number,
  viewerId: number | null = null,
): Promise<Profile | null> {
  const profileSelection = {
    ...getTableColumns(profiles),
    // Public presentation only. Callers retain their existing Profile/author
    // visibility checks; no identity, age or authorization derives from this.
    operatorVerified: sql<
      boolean | null
    >`(SELECT ${users.operatorVerified} FROM ${users} WHERE ${users.id} = ${profiles.userId} LIMIT 1)`,
  };
  const loadProfile = (
    executor: Database | SocialTransaction,
    legacy: boolean,
  ) => {
    if (!legacy) {
      return executor
        .select(profileSelection)
        .from(profiles)
        .where(eq(profiles.userId, userId))
        .limit(1);
    }
    // Pre-0062 fixtures have no badge column. Omit it instead of failing the profile read.
    const { operatorVerified: _badge, ...legacyProfileColumns } =
      profileSelection;
    return executor
      .select({
        ...legacyProfileColumns,
        operatorVerified: sql<boolean | null>`NULL`,
      })
      .from(profiles)
      .where(eq(profiles.userId, userId))
      .limit(1);
  };
  const profileRows = await loadProfile(
    db,
    (await appColumnInstalled(db, "users", "operatorVerified")) === false,
  );
  const profile = profileRows[0];
  if (!profile) return null;

  const [followersResult, followingResult, followingRows] = await Promise.all([
    db
      .select({ total: sql<number>`count(*)` })
      .from(follows)
      .where(eq(follows.followingId, userId)),
    db
      .select({ total: sql<number>`count(*)` })
      .from(follows)
      .where(eq(follows.followerId, userId)),
    viewerId
      ? db
          .select({ id: follows.id })
          .from(follows)
          .where(
            and(
              eq(follows.followerId, viewerId),
              eq(follows.followingId, userId),
            ),
          )
          .limit(1)
      : Promise.resolve([]),
  ]);

  return {
    id: profile.userId,
    name: profile.name,
    handle: profile.handle,
    bio: profile.bio,
    avatar: profile.avatar,
    ...(profile.cover ? { cover: profile.cover } : {}),
    ...(typeof profile.operatorVerified === "boolean"
      ? { operatorVerified: profile.operatorVerified }
      : {}),
    followers: countValue(followersResult[0]?.total),
    following: countValue(followingResult[0]?.total),
    ...(viewerId ? { isFollowing: followingRows.length > 0 } : {}),
  };
}

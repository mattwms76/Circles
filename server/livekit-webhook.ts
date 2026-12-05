import express, { type Express, type Request, type Response } from "express";
import { and, eq, isNull } from "drizzle-orm";
import { WebhookReceiver, type WebhookEvent } from "livekit-server-sdk";
import { TRPCError } from "@trpc/server";
import { liveViewers, streams } from "../drizzle/live-schema";
import type { CirclesDatabase } from "./db";
import { requireDb } from "./require-db";
import { parseLiveProviderIdentity } from "../shared/live-provider-identity";
import { enqueueLiveParticipantCleanupInTransaction } from "./live-cleanup";
import { finalizeEndedStreamsPostCommit } from "./live-stream-ending";
import {
  LIVEKIT_GENERATION_ATTRIBUTE,
  LIVEKIT_ROLE_ATTRIBUTE,
  loadLiveKitConfiguration,
  parseLiveKitRoomName,
  parseLiveKitRoomGeneration,
  type LiveKitConfiguration,
} from "./livekit-config";
import {
  endHostStreamAtomically,
  lockLiveCircleAccess,
  lockLiveStream,
} from "./live-service";
import { notifyLiveViewersChanged } from "./live-realtime";
import { isLiveKitParticipantConnected } from "./livekit-rooms";

/**
 * Optional LiveKit webhook: turns SFU disconnects into the same database
 * lifecycle the heartbeats already enforce, only sooner. Every event is
 * signature-verified (WebhookReceiver checks the JWT and body sha256) and is
 * generation-bound, so a delayed event for a replaced session is a no-op.
 *
 * `room_finished` is intentionally ignored: a room can be recreated for the
 * same stream after a host reload, and the host lease remains the authority.
 */
export const LIVEKIT_WEBHOOK_PATH = "/api/livekit/webhook";
const LIVEKIT_WEBHOOK_BODY_BYTES = 64 * 1024;

type LiveKitWebhookOutcome = "ignored" | "viewer-left" | "host-ended" | "stale";

type ParticipantLeft = Readonly<{
  streamId: number;
  userId: number;
  role: "host" | "viewer";
  generation: number;
  hostGeneration: number;
}>;

export function participantLeftFromEvent(
  event: Pick<WebhookEvent, "event" | "room" | "participant">,
): ParticipantLeft | null {
  if (event.event !== "participant_left") return null;
  const streamId = parseLiveKitRoomName(event.room?.name ?? "");
  const hostGeneration = parseLiveKitRoomGeneration(event.room?.name ?? "");
  const participant = parseLiveProviderIdentity(
    event.participant?.identity ?? "",
  );
  const generation = Number(
    event.participant?.attributes?.[LIVEKIT_GENERATION_ATTRIBUTE],
  );
  if (
    streamId === null ||
    hostGeneration === null ||
    participant === null ||
    participant.streamId !== streamId ||
    participant.role !==
      event.participant?.attributes?.[LIVEKIT_ROLE_ATTRIBUTE] ||
    participant.generation !== generation ||
    (participant.role === "host" && generation !== hostGeneration) ||
    !Number.isSafeInteger(generation) ||
    generation <= 0
  ) {
    return null;
  }
  return {
    streamId,
    userId: participant.userId,
    role: participant.role,
    generation,
    hostGeneration,
  };
}

export async function applyLiveKitParticipantLeft(
  db: CirclesDatabase,
  left: ParticipantLeft,
  config: LiveKitConfiguration,
): Promise<LiveKitWebhookOutcome> {
  const [stream] = await db
    .select({
      id: streams.id,
      hostId: streams.hostId,
      circleId: streams.circleId,
      status: streams.status,
      hostGeneration: streams.hostGeneration,
    })
    .from(streams)
    .where(eq(streams.id, left.streamId))
    .limit(1);
  if (
    !stream ||
    stream.status !== "live" ||
    stream.hostGeneration !== left.hostGeneration
  )
    return "stale";
  // A full reconnect can outlive the old connection's departure event.
  if (await isLiveKitParticipantConnected(config, left)) {
    return "stale";
  }

  if (stream.hostId === left.userId) {
    if (left.role !== "host" || left.generation !== stream.hostGeneration) {
      return "stale";
    }
    try {
      // Same CAS as the host's own end(): a reload that already bumped the
      // generation makes this a FORBIDDEN no-op instead of ending the stream.
      const notices = await endHostStreamAtomically(
        db,
        stream.hostId,
        stream.id,
        stream.circleId,
        left.generation,
      );
      await finalizeEndedStreamsPostCommit(notices);
    } catch (error) {
      if (error instanceof TRPCError) return "stale";
      throw error;
    }
    return "host-ended";
  }

  if (left.role !== "viewer") return "stale";
  const viewer = await db.transaction(async (tx) => {
    await lockLiveCircleAccess(tx, left.userId, stream.circleId);
    const current = await lockLiveStream(tx, stream.id);
    if (
      current.circleId !== stream.circleId ||
      current.status !== "live" ||
      current.hostGeneration !== left.hostGeneration
    )
      return undefined;
    const [changed] = await tx
      .update(liveViewers)
      .set({ leftAt: new Date() })
      .where(
        and(
          eq(liveViewers.streamId, stream.id),
          eq(liveViewers.userId, left.userId),
          eq(liveViewers.generation, left.generation),
          isNull(liveViewers.leftAt),
        ),
      )
      .returning({ generation: liveViewers.generation });
    if (changed)
      await enqueueLiveParticipantCleanupInTransaction(
        tx,
        left,
        left.hostGeneration,
      );
    return changed;
  });
  if (viewer) notifyLiveViewersChanged(stream.id);
  return viewer ? "viewer-left" : "stale";
}

type LiveKitWebhookDependencies = Readonly<{
  loadConfiguration?: () => LiveKitConfiguration | null;
  database?: () => Promise<CirclesDatabase>;
}>;

export async function handleLiveKitWebhook(
  body: unknown,
  authorization: string | undefined,
  dependencies: LiveKitWebhookDependencies = {},
): Promise<{ status: number; outcome?: LiveKitWebhookOutcome }> {
  let config: LiveKitConfiguration | null;
  try {
    config = (dependencies.loadConfiguration ?? loadLiveKitConfiguration)();
  } catch {
    return { status: 503 };
  }
  if (!config) return { status: 404 };
  if (typeof body !== "string" || body.length === 0 || !authorization) {
    return { status: 401 };
  }
  let event: WebhookEvent;
  try {
    event = await new WebhookReceiver(config.apiKey, config.apiSecret).receive(
      body,
      authorization,
    );
  } catch {
    return { status: 401 };
  }
  const left = participantLeftFromEvent(event);
  if (!left) return { status: 200, outcome: "ignored" };
  const db = await (dependencies.database ?? requireDb)();
  return {
    status: 200,
    outcome: await applyLiveKitParticipantLeft(db, left, config),
  };
}

export function registerLiveKitWebhookRoutes(app: Express): void {
  app.post(
    LIVEKIT_WEBHOOK_PATH,
    express.text({
      type: "application/webhook+json",
      limit: LIVEKIT_WEBHOOK_BODY_BYTES,
    }),
    async (req: Request, res: Response) => {
      res.setHeader("Cache-Control", "no-store");
      try {
        const result = await handleLiveKitWebhook(
          req.body,
          typeof req.headers.authorization === "string"
            ? req.headers.authorization
            : undefined,
        );
        res.status(result.status).json({ ok: result.status === 200 });
      } catch (error) {
        // LiveKit retries non-2xx deliveries; never echo internals.
        console.warn(
          "[livekit] webhook processing failed:",
          error instanceof Error ? error.name : "unknown",
        );
        res.status(500).json({ ok: false });
      }
    },
  );
}

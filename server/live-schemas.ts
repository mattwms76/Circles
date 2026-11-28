import { z } from "zod";
import { DATABASE_ID_MAX } from "../shared/limits";
import { MAX_SIGNAL_BYTES } from "./live-limits";

/** Input schemas for the live router. */
export const idInput = z.object({
  streamId: z.number().int().positive().max(DATABASE_ID_MAX),
});
export const listInput = z
  .object({
    search: z.string().trim().max(80).optional(),
    hostIds: z
      .array(z.number().int().positive().max(DATABASE_ID_MAX))
      .min(1)
      .max(100)
      .transform((hostIds) => [...new Set(hostIds)])
      .optional(),
    /** Restricts discovery to media-ready streams with a current host lease. */
    readyOnly: z.boolean().optional(),
    /** Optional client affinity check; request context remains authoritative. */
    viewerScope: z
      .number()
      .int()
      .positive()
      .max(DATABASE_ID_MAX)
      .nullable()
      .optional(),
  })
  .optional();
export const signalKind = z.enum(["offer", "answer", "ice"]);

export const liveListInput = listInput;

export const liveCreateInput = z.object({
  title: z.string().trim().min(1).max(160),
  circleId: z.number().int().positive().max(DATABASE_ID_MAX).optional(),
  thumbnail: z.string().trim().max(2048).optional(),
});

export const liveEndInput = idInput.extend({
  generation: z.number().int().positive().max(DATABASE_ID_MAX),
});

export const liveHeartbeatInput = idInput.extend({
  ready: z.boolean().optional(),
  /** Hosts renew this only while waiting for capture permission/media. */
  setup: z.literal(true).optional(),
  // Every media lifecycle, including a host's lease renewal, is bound to
  // the generation allocated by join. Legacy host calls fail closed.
  generation: z.number().int().positive().max(DATABASE_ID_MAX),
});

export const liveJoinInput = idInput;

export const liveRelayInput = idInput.extend({
  generation: z.number().int().positive().max(DATABASE_ID_MAX),
});

export const livePeerAuthorityInput = idInput.extend({
  generation: z.number().int().positive().max(DATABASE_ID_MAX),
});

export const liveLeaveInput = idInput.extend({
  generation: z.number().int().positive().max(DATABASE_ID_MAX),
});

export const liveSignalsInput = idInput.extend({
  generation: z.number().int().positive().max(DATABASE_ID_MAX),
  afterId: z.number().int().nonnegative().optional(),
});

export const liveSignalInput = idInput.extend({
  toId: z.number().int().positive().max(DATABASE_ID_MAX),
  kind: signalKind,
  generation: z.number().int().positive().max(DATABASE_ID_MAX),
  payload: z.string().min(2).max(MAX_SIGNAL_BYTES),
});

export const liveChatInput = idInput;

export const liveSendChatInput = idInput.extend({
  text: z.string().trim().min(1).max(500),
});

export const liveReactInput = idInput;

/** Removing one live chat line: the stream it belongs to, and the line itself. */
export const liveRemoveChatInput = idInput.extend({
  chatId: z.number().int().positive().max(DATABASE_ID_MAX),
});

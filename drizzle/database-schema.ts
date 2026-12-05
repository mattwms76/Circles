import * as core from "./schema";
import * as live from "./live-schema";
import * as sessions from "./session-schema";
import * as activity from "./activity-schema";
import * as moderation from "./moderation-schema";
import * as mediaBudget from "./media-upload-budget-schema";
import * as publication from "./post-publish-receipt-schema";
import * as stories from "./stories-schema";
import * as memberFeatures from "./member-features-schema";
import * as authLifecycle from "./auth-lifecycle-schema";
import * as writeReceipts from "./write-receipt-schema";
import * as invitations from "./circle-invite-schema";
import * as safety from "./safety-schema";
import * as graduation from "./graduation-schema";

/** Shared source aggregate; direct table queries and fixtures use the same admitted declarations. */
export const databaseSchema = {
  ...core,
  ...live,
  ...sessions,
  ...activity,
  ...moderation,
  ...mediaBudget,
  ...publication,
  ...stories,
  ...memberFeatures,
  ...authLifecycle,
  ...writeReceipts,
  ...invitations,
  ...safety,
  ...graduation,
};

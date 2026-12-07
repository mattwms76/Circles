import { account } from "./account";
import { activity } from "./activity";
import { ageGate } from "./ageGate";
import { announcements } from "./announcements";
import { auth } from "./auth";
import { categories } from "./categories";
import { chat } from "./chat";
import { circle } from "./circle";
import { common } from "./common";
import { counts } from "./counts";
import { create } from "./create";
import { dev } from "./dev";
import { discover } from "./discover";
import { errorReasons } from "./errorReasons";
import { feed } from "./feed";
import { live } from "./live";
import { liveStatus } from "./liveStatus";
import { moderation } from "./moderation";
import { onboarding } from "./onboarding";
import { profile } from "./profile";
import { recording } from "./recording";
import { safeErrors } from "./safeErrors";
import { safety } from "./safety";
import { shell } from "./shell";
import { stories } from "./stories";
import { tabs } from "./tabs";
import { time } from "./time";

/**
 * The English source catalog: one flat namespace per feature area. English is
 * the fallback for every other locale, and its keys and `{variables}` define
 * what translations may contain (see docs/translations.md).
 */
export const en = {
  account,
  activity,
  ageGate,
  announcements,
  auth,
  categories,
  chat,
  circle,
  common,
  counts,
  create,
  dev,
  discover,
  errorReasons,
  feed,
  live,
  liveStatus,
  moderation,
  onboarding,
  profile,
  recording,
  safeErrors,
  safety,
  shell,
  stories,
  tabs,
  time,
} as const;

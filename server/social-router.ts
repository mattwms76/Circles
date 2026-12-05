import { router } from "./_core/trpc";

import { socialInviteProcedures } from "./social-router-invites";

import { socialCircleProcedures } from "./social-router-circles";
import { socialMessageProcedures } from "./social-router-messages";
import { socialPeopleProcedures } from "./social-router-people";
import { socialPostProcedures } from "./social-router-posts";
import { socialSafetyProcedures } from "./social-router-safety";
import { socialUploadProcedures } from "./social-router-uploads";
import { socialWriteProcedures } from "./social-router-writes";

// Split on 2 Dec 2026 into input schemas and upload checks (social-router-inputs.ts) and six procedure groups, spread back into one router. Procedure names and behaviour are unchanged.
export {
  circlesPageInput,
  commentsPageInput,
  conversationsInput,
  conversationsPageInput,
  createPostInput,
  markReadInput,
  messagesInput,
  sendMessageInput,
  validateMediaUpload,
  validateVideoPosterUpload,
} from "./social-router-inputs";

export const socialRouter = router({
  ...socialSafetyProcedures,
  ...socialPeopleProcedures,
  ...socialCircleProcedures,
  ...socialInviteProcedures,
  ...socialPostProcedures,
  ...socialMessageProcedures,
  ...socialUploadProcedures,
  ...socialWriteProcedures,
});

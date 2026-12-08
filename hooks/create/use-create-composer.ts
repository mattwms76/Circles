import { useCreateBase } from "./use-create-base";
import { useCreateLifecycle } from "./use-create-lifecycle";
import { useCreateFocus } from "./use-create-focus";
import { useCreateGuards } from "./use-create-guards";
import { useCreateMedia } from "./use-create-media";
import { useCreateSubmit } from "./use-create-submit";
import { useCreatePublish } from "./use-create-publish";
import { useConfirmBeforeLeave } from "../use-confirm-before-leave";
import { t } from "../../lib/i18n";

export function useCreateComposer() {
  const g0 = useCreateBase();
  const g1 = useCreateLifecycle(g0);
  const draftDirty =
    g0.authenticated &&
    (g0.draftText.trim().length > 0 ||
      g0.name.trim().length > 0 ||
      g1.asset !== null ||
      g1.recordedDraft !== null);
  const { allowLeave } = useConfirmBeforeLeave(draftDirty, {
    title: t("create.discardThisDraftQuestion"),
    message: t("create.discardThisDraftNote"),
    confirmLabel: t("create.discardDraft"),
  });
  const g2 = useCreateFocus({ ...g0, ...g1 });
  const g3 = useCreateGuards({ ...g0, ...g1 });
  const g4 = useCreateMedia({ ...g0, ...g1, ...g3 });
  const g5 = useCreateSubmit({ ...g0, ...g1, ...g3, ...g4, allowLeave });
  const g6 = useCreatePublish({ ...g0, ...g1, ...g2, ...g3, ...g5 });
  return { ...g0, ...g1, ...g2, ...g3, ...g4, ...g5, ...g6, allowLeave };
}

export type CreateComposer = ReturnType<typeof useCreateComposer>;

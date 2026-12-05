import { useCreateBase } from "./use-create-base";
import { useCreateLifecycle } from "./use-create-lifecycle";
import { useCreateFocus } from "./use-create-focus";
import { useCreateGuards } from "./use-create-guards";
import { useCreateMedia } from "./use-create-media";
import { useCreateSubmit } from "./use-create-submit";
import { useCreateTextQueue } from "./use-create-text-queue";
import { useCreatePublish } from "./use-create-publish";
import { useDesignD2DraftExit } from "../../lib/design-d2-draft-ownership";

export function useCreateComposer() {
  const g0 = useCreateBase();
  const g1 = useCreateLifecycle(g0);
  const g2 = useCreateFocus({ ...g0, ...g1 });
  const g3 = useCreateGuards({ ...g0, ...g1 });
  const g4 = useCreateMedia({ ...g0, ...g1, ...g3 });
  const g5 = useCreateSubmit({ ...g0, ...g1, ...g3, ...g4 });
  const g6 = useCreatePublish({ ...g0, ...g1, ...g2, ...g3, ...g5 });
  const queue = useCreateTextQueue({ ...g0, ...g1, ...g3 });
  const exit = useDesignD2DraftExit({ ...g0, ...g1, ...g3, ...g4 });
  return { ...g0, ...g1, ...g2, ...g3, ...g4, ...g5, ...g6, ...queue, ...exit };
}

export type CreateComposer = ReturnType<typeof useCreateComposer>;

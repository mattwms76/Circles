import { trpc } from "@/lib/trpc";

/** A teen's graduation status, plus the choice and move actions that refresh it. */
export function useTeenGraduation(enabled: boolean) {
  const utils = trpc.useUtils();
  const status = trpc.social.graduationStatus.useQuery(undefined, {
    enabled,
    retry: false,
    staleTime: 60_000,
  });
  const refresh = () => utils.social.graduationStatus.invalidate();
  const setChoice = trpc.social.setGraduationChoice.useMutation({
    onSuccess: refresh,
  });
  const runMoves = trpc.social.runGraduationMoves.useMutation({
    onSuccess: () => {
      void refresh();
      void utils.social.circles.invalidate();
    },
  });
  return { status, setChoice, runMoves };
}

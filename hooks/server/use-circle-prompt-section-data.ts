import { trpc } from "@/lib/trpc";

import { type CircleHome } from "@/shared/circle-home";

export function useCirclePromptSectionData({ home }: { home: CircleHome }) {
  const utils = trpc.useUtils();
  const prompt = trpc.circleHome.prompt.useQuery({ circleId: home.circleId });
  const setPrompt = trpc.circleHome.setPrompt.useMutation();
  return { utils, prompt, setPrompt };
}

import { useLayoutEffect, useRef } from "react";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { trpc } from "@/lib/trpc";
import { credentialAdmission } from "@/lib/credential-admission";

/** Query keys carry actor and credentials; a current response gates protected schedule data. */
export function useScheduledStreams({
  actorId,
  credentialGeneration,
  circleId,
  search,
  enabled,
}: {
  actorId: number;
  credentialGeneration: number;
  circleId: number | null;
  search: string;
  enabled: boolean;
}) {
  const utils = trpc.useUtils();
  const mounted = useRef(false);
  useLayoutEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, [actorId, credentialGeneration]);
  const guard = () => {
    if (
      !mounted.current ||
      !credentialAdmission.isGenerationAdmitted(credentialGeneration)
    )
      throw new Error("Live scheduling account changed.");
  };
  const upcoming = useQuery({
    queryKey: ["live-schedule-upcoming", actorId, credentialGeneration],
    enabled,
    queryFn: async () => {
      guard();
      const result = await utils.client.live.upcomingScheduledStreams.query({
        viewerScope: actorId,
      });
      guard();
      return result;
    },
    retry: false,
    staleTime: 0,
    refetchOnMount: "always",
  });
  const circles = useInfiniteQuery({
    queryKey: ["live-schedule-circles", actorId, credentialGeneration, search],
    enabled,
    initialPageParam: undefined as Parameters<
      typeof utils.client.social.circlesPage.query
    >[0]["cursor"],
    queryFn: async ({ pageParam }) => {
      guard();
      const result = await utils.client.social.circlesPage.query({
        joinedOnly: true,
        limit: 20,
        search,
        cursor: pageParam,
      });
      guard();
      return result;
    },
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    retry: false,
    staleTime: 0,
    refetchOnMount: "always",
  });
  const circle = useQuery({
    queryKey: ["live-schedule-circle", actorId, credentialGeneration, circleId],
    enabled: enabled && circleId !== null,
    queryFn: async () => {
      guard();
      if (circleId === null) throw new Error("No circle selected.");
      const result = await utils.client.social.circle.query({ id: circleId });
      guard();
      return result;
    },
    retry: false,
    staleTime: 0,
    refetchOnMount: "always",
  });
  const schedule = trpc.live.scheduleStream.useMutation();
  const cancel = trpc.live.cancelScheduledStream.useMutation();
  const start = trpc.live.create.useMutation();
  return { upcoming, circles, circle, schedule, cancel, start };
}

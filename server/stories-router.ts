import { publicProcedure, protectedProcedure, router } from "./_core/trpc";
import {
  createStory,
  deleteStory,
  getStoriesAuthor,
  getStoriesRail,
  watchStory,
} from "./stories-service";
import { getStoriesStatus } from "./stories-readiness";
import { recheckStoriesRequestSession } from "./stories-session";
import {
  assertStoriesViewerScope,
  storyCreateInput,
  storiesAuthorInput,
  storiesRailInput,
  storyWriteInput,
} from "./stories-input";

export {
  storyCreateInput,
  storiesAuthorInput,
  storiesRailInput,
  storyWriteInput,
} from "./stories-input";
export const storiesRouter = router({
  status: publicProcedure.query(() => getStoriesStatus()),
  rail: publicProcedure.input(storiesRailInput).query(({ ctx, input }) => {
    const viewerId = ctx.user?.id ?? null;
    assertStoriesViewerScope(input.viewerScope, viewerId);
    return getStoriesRail(viewerId, input);
  }),
  author: protectedProcedure
    .input(storiesAuthorInput)
    .query(({ ctx, input }) => {
      assertStoriesViewerScope(input.viewerScope, ctx.user.id);
      return getStoriesAuthor(ctx.user.id, input);
    }),
  create: protectedProcedure
    .input(storyCreateInput)
    .mutation(({ ctx, input }) => {
      assertStoriesViewerScope(input.viewerScope, ctx.user.id);
      return createStory(ctx.user.id, input, (tx) =>
        recheckStoriesRequestSession(tx, ctx),
      );
    }),
  watch: protectedProcedure
    .input(storyWriteInput)
    .mutation(({ ctx, input }) => {
      assertStoriesViewerScope(input.viewerScope, ctx.user.id);
      return watchStory(ctx.user.id, input, (tx) =>
        recheckStoriesRequestSession(tx, ctx),
      );
    }),
  delete: protectedProcedure
    .input(storyWriteInput)
    .mutation(({ ctx, input }) => {
      assertStoriesViewerScope(input.viewerScope, ctx.user.id);
      return deleteStory(ctx.user.id, input, (tx) =>
        recheckStoriesRequestSession(tx, ctx),
      );
    }),
});

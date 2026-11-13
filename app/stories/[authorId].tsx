import { Stack, useLocalSearchParams } from "expo-router";
import { StoriesViewer } from "@/components/stories-viewer";
import { parsePositiveSafeId } from "@/lib/feed-ui-helpers";

export default function StoriesScreen() {
  const { authorId, storyId } = useLocalSearchParams<{
    authorId?: string | string[];
    storyId?: string | string[];
  }>();
  return (
    <>
      <Stack.Screen
        options={{
          headerShown: false,
          animation: "fade",
          contentStyle: { backgroundColor: "#171A18" },
        }}
      />
      <StoriesViewer
        authorId={parsePositiveSafeId(authorId) ?? null}
        requestedStoryId={parsePositiveSafeId(storyId) ?? null}
      />
    </>
  );
}

import { Stack, useLocalSearchParams } from "expo-router";
import { C } from "@/lib/circles-theme";
import { StoriesViewer } from "@/components/stories-viewer";
import { parsePositiveSafeId } from "@/lib/feed-ui-helpers";
import { useLocale } from "../../lib/i18n/use-locale";

export default function StoriesScreen() {
  // Re-render this screen in place when the language changes.
  useLocale();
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
          contentStyle: { backgroundColor: C.ink },
        }}
      />
      <StoriesViewer
        authorId={parsePositiveSafeId(authorId) ?? null}
        requestedStoryId={parsePositiveSafeId(storyId) ?? null}
      />
    </>
  );
}

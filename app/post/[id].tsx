import { useLocalSearchParams, useRouter } from "expo-router";
import { View } from "react-native";

import { AppShell } from "@/components/app-shell";
import { Empty, Loading } from "@/components/circles-ui";
import { PostCard } from "@/components/post-card";
import { useCircles } from "@/hooks/circles-context";
import { trpc } from "@/lib/trpc";

import { parsePositiveSafeId } from "../../lib/feed-ui-helpers";
import { t } from "../../lib/i18n";
import { useLocale } from "../../lib/i18n/use-locale";

export default function PostPermalinkScreen() {
  // Re-render this screen in place when the language changes.
  useLocale();
  const { id } = useLocalSearchParams<{ id?: string | string[] }>();
  const postId = parsePositiveSafeId(id);
  const { user, showLogin } = useCircles();
  const router = useRouter();
  const post = trpc.social.post.useQuery(
    { postId: postId ?? 0 },
    { enabled: !!postId && !!user, retry: false },
  );

  return (
    <AppShell>
      <View style={{ paddingVertical: 16 }}>
        {!postId ? (
          <Empty
            icon="link-outline"
            title={t("feed.thatLinkDoesntLookRight")}
            text={t("feed.theMomentLinkIsMissingA")}
            action={t("feed.backToHome")}
            onAction={() => router.replace("/")}
          />
        ) : !user ? (
          <Empty
            title={t("feed.signInToSeeThisMoment")}
            text={t("feed.momentsAreSharedWithSignedIn")}
            action={t("common.signIn")}
            onAction={showLogin}
          />
        ) : post.isLoading ? (
          <Loading />
        ) : post.data ? (
          <PostCard post={post.data} />
        ) : (
          <Empty
            icon="leaf-outline"
            title={t("feed.thisMomentIsntAvailable")}
            text={
              post.isError
                ? t("common.checkYourConnectionAndTryAgain")
                : t("feed.itMayHaveBeenRemovedOr")
            }
            action={post.isError ? t("common.tryAgain") : t("feed.backToHome")}
            onAction={() =>
              post.isError ? void post.refetch() : router.replace("/")
            }
          />
        )}
      </View>
    </AppShell>
  );
}

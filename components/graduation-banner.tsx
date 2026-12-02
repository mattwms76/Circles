import { Pressable, View } from "react-native";
import { useRouter } from "expo-router";

import { C, Icon, T, s } from "@/components/circles-ui";
import { useCircles } from "@/hooks/circles-context";
import { useTeenGraduation } from "@/hooks/server/use-teen-graduation";
import { graduationNeedsAttention } from "@/lib/graduation-ui";
import { SPACE } from "@/lib/ui-scales";
import { t } from "@/lib/i18n";

/** Shown on Home when a teen's birthday is close, or when chosen circles are ready to move. */
export function GraduationBanner() {
  const router = useRouter();
  const { user } = useCircles();
  const { status } = useTeenGraduation(Boolean(user));
  const data = status.data;
  if (!graduationNeedsAttention(data)) return null;

  const moving = data?.phase === "moving";
  const title = moving
    ? t("account.graduationBannerMovingTitle")
    : t("account.graduationBannerUpcomingTitle");
  const body = moving
    ? t("account.graduationBannerMovingBody")
    : t("account.graduationBannerUpcomingBody");

  return (
    <Pressable
      onPress={() => router.push("/account/graduation")}
      accessibilityRole="button"
      accessibilityLabel={t("account.graduationBannerLabel", { title, body })}
      style={[
        s.row,
        {
          gap: SPACE[12],
          padding: SPACE[16],
          borderRadius: 16,
          backgroundColor: C.sage,
          marginBottom: SPACE[16],
        },
      ]}
    >
      <Icon name="school-outline" color={C.secondary} size={22} />
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <T style={{ fontWeight: "700" }}>{title}</T>
        <T variant="meta" style={{ color: C.secondary }}>
          {body}
        </T>
      </View>
      <Icon name="arrow-forward" color={C.secondary} size={18} />
    </Pressable>
  );
}

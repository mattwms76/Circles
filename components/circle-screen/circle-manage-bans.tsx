import { useState } from "react";
import { View } from "react-native";
import { StatusMessage } from "@/components/status-message";
import { UserAvatar } from "@/components/user-avatar";
import {
  Heading,
  Button,
  C,
  Empty,
  Loading,
  s,
  T,
} from "@/components/circles-ui";
import { useCircleBansData } from "../../hooks/server/use-circle-bans-data";
import { getFormattingLocale, t } from "../../lib/i18n";

type BanOutcome = { tone: "success" | "error"; message: string };

function bannedOnLabel(bannedAt: string): string | null {
  const date = new Date(bannedAt);
  if (!Number.isFinite(date.getTime())) return null;
  return t("circle.bannedOn", {
    date: date.toLocaleDateString(getFormattingLocale(), {
      day: "numeric",
      month: "short",
      year: "numeric",
    }),
  });
}

/**
 * Owners and moderators see who is banned from the circle and can lift a ban. Removing a member
 * bans them; this is the way back.
 */
export function CircleManageBans({
  canManageCircleContents,
  circleId,
  narrowActions,
  visible,
}: {
  canManageCircleContents: boolean;
  circleId: number;
  narrowActions: boolean;
  visible: boolean;
}) {
  const { bans, unban } = useCircleBansData({ circleId, enabled: visible });
  const [pendingUserId, setPendingUserId] = useState<number | null>(null);
  const [outcome, setOutcome] = useState<BanOutcome | null>(null);
  if (!visible) return null;

  const items = bans.data?.pages.flatMap((page) => page.items) ?? [];
  const liftBan = (user: { id: number; name: string }) => {
    if (pendingUserId !== null || !canManageCircleContents) return;
    setPendingUserId(user.id);
    setOutcome(null);
    unban.mutate(
      { circleId, userId: user.id },
      {
        onSuccess: () => {
          setOutcome({
            tone: "success",
            message: t("circle.banLifted", { name: user.name }),
          });
          void bans.refetch();
        },
        onError: () =>
          setOutcome({
            tone: "error",
            message: t("circle.weCouldntLiftBan", { name: user.name }),
          }),
        onSettled: () => setPendingUserId(null),
      },
    );
  };

  return (
    <View style={{ gap: 12 }}>
      <Heading level={2} style={{ fontSize: 17, fontWeight: "700" }}>
        {t("circle.bannedPeople")}
      </Heading>
      <T style={{ color: C.muted, fontSize: 14, lineHeight: 21 }}>
        {t("circle.peopleYouRemoveAreBanned")}
      </T>
      {outcome && (
        <StatusMessage message={outcome.message} tone={outcome.tone} />
      )}
      {bans.isLoading ? (
        <Loading />
      ) : bans.isError && items.length === 0 ? (
        <Empty
          headingLevel={2}
          icon="ban-outline"
          title={t("circle.weCouldntLoadBans")}
          text={t("common.checkYourConnectionAndTryAgain")}
          action={t("common.tryAgain")}
          onAction={() => void bans.refetch()}
        />
      ) : items.length === 0 ? (
        <T style={{ color: C.secondary, fontSize: 13, lineHeight: 19 }}>
          {t("circle.noOneIsBanned")}
        </T>
      ) : (
        <View style={{ gap: 12 }}>
          {items.map((ban) => {
            const lifting = pendingUserId === ban.user.id;
            const bannedOn = bannedOnLabel(ban.bannedAt);
            return (
              <View
                key={ban.user.id}
                style={[s.card, { padding: 15, gap: 12 }]}
              >
                <View style={[s.row, { alignItems: "flex-start", gap: 10 }]}>
                  <UserAvatar
                    uri={ban.user.avatar}
                    name={ban.user.name}
                    size={35}
                    userId={ban.user.id}
                  />
                  <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                    <T
                      style={{
                        fontSize: 14,
                        lineHeight: 20,
                        fontWeight: "700",
                      }}
                    >
                      {ban.user.name}
                    </T>
                    {bannedOn && (
                      <T
                        style={{
                          color: C.secondary,
                          fontSize: 12,
                          lineHeight: 18,
                        }}
                      >
                        {bannedOn}
                      </T>
                    )}
                  </View>
                </View>
                <Button
                  title={lifting ? t("circle.liftingBan") : t("circle.liftBan")}
                  accessibilityLabel={t("circle.liftBanFor", {
                    name: ban.user.name,
                  })}
                  secondary
                  loading={lifting}
                  disabled={pendingUserId !== null || !canManageCircleContents}
                  onPress={() => liftBan(ban.user)}
                  style={{
                    flexGrow: 1,
                    flexBasis: narrowActions ? "100%" : 148,
                  }}
                />
              </View>
            );
          })}
          {bans.hasNextPage && (
            <Button
              title={t("circle.showMoreBans")}
              secondary
              loading={bans.isFetchingNextPage}
              onPress={() => void bans.fetchNextPage()}
              style={{ alignSelf: "center" }}
            />
          )}
        </View>
      )}
    </View>
  );
}

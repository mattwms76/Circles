import { View } from "react-native";
import { useRouter } from "expo-router";

import { AppShell } from "@/components/app-shell";
import {
  Button,
  C,
  Empty,
  Heading,
  Loading,
  T,
  s,
} from "@/components/circles-ui";
import { StatusMessage } from "@/components/status-message";
import { useCircles } from "@/hooks/circles-context";
import { useTeenGraduation } from "@/hooks/server/use-teen-graduation";
import { SPACE } from "@/lib/ui-scales";
import { getFormattingLocale, t } from "@/lib/i18n";
import { useLocale } from "../../lib/i18n/use-locale";

function birthdayLabel(iso: string): string {
  return new Date(iso).toLocaleDateString(getFormattingLocale(), {
    weekday: "long",
    day: "numeric",
    month: "long",
  });
}

/**
 * Teen to adult graduation. Before the 18th birthday, a teen chooses for each Teen Space circle
 * they own whether it moves to Adult Space. After it, they create the chosen circles. Members,
 * follows, messages and posts never move: they stay in Teen Space by design.
 */
export default function GraduationScreen() {
  // Re-render this screen in place when the language changes.
  useLocale();
  const router = useRouter();
  const { user } = useCircles();
  const { status, setChoice, runMoves } = useTeenGraduation(Boolean(user));
  const data = status.data;

  return (
    <AppShell sidebar={false}>
      <View style={{ gap: SPACE[16] }}>
        <Heading style={s.title}>{t("account.movingToAdultSpace")}</Heading>

        {status.isLoading ? (
          <Loading />
        ) : status.error ? (
          <Empty
            icon="alert-circle-outline"
            title={t("account.graduationLoadError")}
            text={t("account.checkYourConnectionAndTryAgain")}
            action={t("common.tryAgain")}
            onAction={() => void status.refetch()}
          />
        ) : data?.phase === "upcoming" ? (
          <>
            <T style={{ color: C.secondary }}>
              {t("account.graduationUpcoming", {
                birthday: birthdayLabel(data.birthday),
              })}
            </T>
            <T style={{ color: C.secondary }}>
              {t("account.graduationChooseCircles")}
            </T>
            {!data.choicesOpen ? (
              <T variant="meta" style={{ color: C.secondary }}>
                {t("account.graduationChoicesOpenSoon")}
              </T>
            ) : null}
            {data.circles.length === 0 ? (
              <Empty
                icon="people-outline"
                title={t("account.noCirclesToMove")}
                text={t("account.youDontOwnTeenSpaceCircles")}
              />
            ) : (
              data.circles.map((circle) => {
                const pending =
                  setChoice.isPending &&
                  setChoice.variables?.circleId === circle.id;
                return (
                  <View
                    key={circle.id}
                    style={[s.card, { padding: SPACE[16], gap: SPACE[12] }]}
                  >
                    <Heading level={2} variant="cardTitle">
                      {circle.name}
                    </Heading>
                    <T variant="meta" style={{ color: C.secondary }}>
                      {circle.choice === "move"
                        ? t("account.graduationChoiceMove")
                        : circle.choice === "leave"
                          ? t("account.graduationChoiceLeave")
                          : t("account.graduationChoiceNone")}
                    </T>
                    <View style={[s.row, { gap: SPACE[8], flexWrap: "wrap" }]}>
                      <Button
                        title={t("account.moveIt")}
                        secondary={circle.choice !== "move"}
                        disabled={!data.choicesOpen}
                        loading={
                          pending && setChoice.variables?.choice === "move"
                        }
                        accessibilityLabel={t(
                          "account.moveCircleToAdultSpace",
                          {
                            name: circle.name,
                          },
                        )}
                        onPress={() =>
                          setChoice.mutate({
                            circleId: circle.id,
                            choice: "move",
                          })
                        }
                      />
                      <Button
                        title={t("account.leaveIt")}
                        secondary={circle.choice !== "leave"}
                        disabled={!data.choicesOpen}
                        loading={
                          pending && setChoice.variables?.choice === "leave"
                        }
                        accessibilityLabel={t(
                          "account.leaveCircleInTeenSpace",
                          {
                            name: circle.name,
                          },
                        )}
                        onPress={() =>
                          setChoice.mutate({
                            circleId: circle.id,
                            choice: "leave",
                          })
                        }
                      />
                    </View>
                  </View>
                );
              })
            )}
            {setChoice.error ? (
              <StatusMessage
                tone="error"
                message={t("account.checkYourConnectionAndTryAgain")}
              />
            ) : null}
          </>
        ) : data?.phase === "moving" ? (
          <>
            <T style={{ color: C.secondary }}>
              {t("account.graduationMoving", { count: data.pending })}
            </T>
            <Button
              title={t("account.createMyAdultCircles")}
              icon="sparkles-outline"
              loading={runMoves.isPending}
              onPress={() => runMoves.mutate()}
            />
            {runMoves.error ? (
              <StatusMessage
                tone="error"
                message={t("account.checkYourConnectionAndTryAgain")}
              />
            ) : null}
          </>
        ) : (
          <Empty
            icon="checkmark-circle-outline"
            title={t("account.nothingToDo")}
            text={
              runMoves.isSuccess
                ? t("account.yourAdultCirclesAreReady")
                : t("account.nothingWaitingForYou")
            }
          />
        )}
        <Button
          title={t("account.backToProfile")}
          secondary
          onPress={() => router.replace("/profile")}
        />
      </View>
    </AppShell>
  );
}

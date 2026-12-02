import { View } from "react-native";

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
import { useCircles } from "@/hooks/circles-context";
import { useTeenGraduation } from "@/hooks/server/use-teen-graduation";
import { SPACE } from "@/lib/ui-scales";

function birthdayLabel(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, {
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
  const { user } = useCircles();
  const { status, setChoice, runMoves } = useTeenGraduation(Boolean(user));
  const data = status.data;

  return (
    <AppShell sidebar={false}>
      <View style={{ gap: SPACE[16] }}>
        <Heading style={s.title}>Moving to Adult Space</Heading>

        {status.isLoading ? (
          <Loading />
        ) : status.error ? (
          <Empty
            icon="alert-circle-outline"
            title="We couldn’t load this"
            text={status.error.message}
          />
        ) : data?.phase === "upcoming" ? (
          <>
            <T style={{ color: C.secondary }}>
              On {birthdayLabel(data.birthday)} you move to Adult Space. Teen
              Space closes for you then, along with your teen follows, messages
              and posts.
            </T>
            <T style={{ color: C.secondary }}>
              For each circle you own, choose whether to start a new adult
              version of it. Only its name, description and privacy carry over.
              Members are not moved and are not told.
            </T>
            {!data.choicesOpen ? (
              <T variant="meta" style={{ color: C.secondary }}>
                You can choose in the week before your birthday.
              </T>
            ) : null}
            {data.circles.length === 0 ? (
              <Empty
                icon="people-outline"
                title="No circles to move"
                text="You don’t own any Teen Space circles."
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
                        ? "A new adult version will be created after your birthday."
                        : circle.choice === "leave"
                          ? "This circle stays in Teen Space."
                          : "No choice yet. It stays in Teen Space unless you choose to move it."}
                    </T>
                    <View style={[s.row, { gap: SPACE[8], flexWrap: "wrap" }]}>
                      <Button
                        title="Move it"
                        secondary={circle.choice !== "move"}
                        disabled={!data.choicesOpen}
                        loading={
                          pending && setChoice.variables?.choice === "move"
                        }
                        accessibilityLabel={`Move ${circle.name} to Adult Space`}
                        onPress={() =>
                          setChoice.mutate({
                            circleId: circle.id,
                            choice: "move",
                          })
                        }
                      />
                      <Button
                        title="Leave it"
                        secondary={circle.choice !== "leave"}
                        disabled={!data.choicesOpen}
                        loading={
                          pending && setChoice.variables?.choice === "leave"
                        }
                        accessibilityLabel={`Leave ${circle.name} in Teen Space`}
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
              <T style={{ color: C.coral }} accessibilityRole="alert">
                {setChoice.error.message}
              </T>
            ) : null}
          </>
        ) : data?.phase === "moving" ? (
          <>
            <T style={{ color: C.secondary }}>
              Happy birthday. You chose to bring {data.pending}{" "}
              {data.pending === 1 ? "circle" : "circles"} with you. Each one
              starts fresh in Adult Space, with you as owner.
            </T>
            <Button
              title="Create my adult circles"
              icon="sparkles-outline"
              loading={runMoves.isPending}
              onPress={() => runMoves.mutate()}
            />
            {runMoves.error ? (
              <T style={{ color: C.coral }} accessibilityRole="alert">
                {runMoves.error.message}
              </T>
            ) : null}
          </>
        ) : (
          <Empty
            icon="checkmark-circle-outline"
            title="Nothing to do"
            text={
              runMoves.isSuccess
                ? "Your adult circles are ready."
                : "There’s nothing waiting for you here."
            }
          />
        )}
      </View>
    </AppShell>
  );
}

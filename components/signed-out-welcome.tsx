import React from "react";
import { ScrollView, useWindowDimensions, View } from "react-native";

import { Button, C, Heading, Icon, s, T, Wordmark } from "./circles-ui";
import { SPACE, TYPE } from "../lib/ui-scales";

/** Side-by-side copy and example card from this width; stacked below it. */
export const WELCOME_WIDE_BREAKPOINT = 880;

export const WELCOME_PRIVACY_COPY =
  "Circles is only open to signed-in members, so nobody can browse people, posts or live video without an account.";

/**
 * The only screen a prospective member sees before signing in. Phase 1 is
 * signed-in only, so nothing here reads from the server: the example circle is
 * static illustration, not community content.
 */
export function SignedOutWelcome({ onSignIn }: { onSignIn: () => void }) {
  const { width } = useWindowDimensions();
  const wide = width >= WELCOME_WIDE_BREAKPOINT;
  const compact = width < 360;
  const gutter = compact ? SPACE[20] : SPACE[24];
  const headingStyle = {
    ...TYPE.display,
    ...(wide
      ? { fontSize: 48, lineHeight: 58, letterSpacing: -1.8 }
      : compact
        ? { fontSize: 28, lineHeight: 38 }
        : null),
  };

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: C.bg }}
      contentContainerStyle={{
        flexGrow: 1,
        justifyContent: "center",
        paddingHorizontal: gutter,
        paddingVertical: wide ? 48 : 32,
        backgroundColor: C.bg,
      }}
    >
      <View
        style={{
          alignSelf: "center",
          width: "100%",
          maxWidth: wide ? 1040 : 480,
          flexDirection: wide ? "row" : "column",
          alignItems: wide ? "center" : "stretch",
          gap: wide ? 64 : SPACE[32],
        }}
      >
        <View style={{ flex: wide ? 1 : undefined, gap: SPACE[24] }}>
          <View accessibilityRole="image" accessibilityLabel="Circles">
            <Wordmark />
          </View>
          <View style={{ gap: SPACE[12] }}>
            <T variant="eyebrow" style={{ color: C.action }}>
              LESS SCROLLING. MORE BELONGING.
            </T>
            <Heading level={1} style={headingStyle}>
              Find your people, one small circle at a time
              <T style={[headingStyle, { color: C.coral }]}>.</T>
            </Heading>
            <T
              style={{
                color: C.secondary,
                fontSize: wide ? 17 : 16,
                lineHeight: wide ? 26 : 24,
              }}
            >
              A circle is a small group around something you share. Each week a
              new prompt gives everyone something real to talk about.
            </T>
          </View>
          <View
            style={{
              flexDirection: wide ? "row" : "column",
              gap: SPACE[12],
            }}
          >
            <Button
              title="Sign in"
              onPress={onSignIn}
              style={wide ? { minWidth: 168 } : undefined}
            />
            <Button
              title="Join Circles"
              accessibilityLabel="Join Circles, create your account"
              secondary
              onPress={onSignIn}
              style={wide ? { minWidth: 168 } : undefined}
            />
          </View>
          <View
            style={{
              flexDirection: "row",
              alignItems: "flex-start",
              gap: SPACE[8],
            }}
          >
            <View accessible={false} style={{ paddingTop: 1 }}>
              <Icon name="lock-closed-outline" size={16} color={C.muted} />
            </View>
            <T variant="meta" style={{ color: C.muted, flex: 1 }}>
              {WELCOME_PRIVACY_COPY}
            </T>
          </View>
        </View>
        <View
          style={{
            flex: wide ? 1 : undefined,
            maxWidth: wide ? 440 : undefined,
          }}
        >
          <T
            variant="eyebrow"
            style={{ color: C.secondary, marginBottom: SPACE[10] }}
          >
            WHAT A CIRCLE LOOKS LIKE
          </T>
          <ExampleCircleCard />
        </View>
      </View>
    </ScrollView>
  );
}

const EXAMPLE_MEMBERS = ["A", "J", "P", "R"] as const;

/** Static illustration of what a circle looks like. No data, no actions. */
export function ExampleCircleCard() {
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel="Example circle: Sunday Bakers, 12 members. This week’s prompt: What did you bake this weekend, and who did you share it with?"
      style={[s.card, { padding: SPACE[20], gap: SPACE[16] }]}
    >
      <View style={[s.row, { gap: SPACE[12] }]}>
        <View
          style={{
            width: 44,
            height: 44,
            borderRadius: 22,
            backgroundColor: C.soft,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <T style={{ ...TYPE.cardTitle, color: C.action }}>S</T>
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <T variant="cardTitle">Sunday Bakers</T>
          <T variant="meta" style={{ color: C.muted }}>
            12 members · Weekly prompt
          </T>
        </View>
      </View>
      <View
        style={{
          backgroundColor: C.bg,
          borderRadius: 14,
          padding: SPACE[16],
          gap: SPACE[6],
        }}
      >
        <T variant="eyebrow" style={{ color: C.secondary }}>
          THIS WEEK’S PROMPT
        </T>
        <T variant="bodyStrong" style={{ fontSize: 16, lineHeight: 24 }}>
          What did you bake this weekend, and who did you share it with?
        </T>
      </View>
      <View style={[s.row, { gap: SPACE[10] }]}>
        <View style={s.row}>
          {EXAMPLE_MEMBERS.map((initial, index) => (
            <View
              key={initial}
              style={{
                width: 30,
                height: 30,
                borderRadius: 15,
                marginLeft: index === 0 ? 0 : -8,
                backgroundColor: C.sage,
                borderWidth: 2,
                borderColor: C.paper,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <T variant="badge" style={{ color: C.secondary }}>
                {initial}
              </T>
            </View>
          ))}
        </View>
        <T variant="meta" style={{ color: C.muted, flex: 1 }}>
          5 replies this week
        </T>
      </View>
    </View>
  );
}

import { ScrollView, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Button, C, Heading, Icon, s, T, Wordmark } from "./circles-ui";
import { SPACE, TYPE } from "../lib/ui-scales";
import { t } from "../lib/i18n";

/** Side-by-side copy and example card from this width; stacked below it. */
const WELCOME_WIDE_BREAKPOINT = 880;

export const welcomePrivacyCopy = () =>
  t("onboarding.circlesIsOnlyOpenToSigned");

/**
 * The only screen a prospective member sees before signing in. Phase 1 is
 * signed-in only, so nothing here reads from the server: the example circle is
 * static illustration, not community content.
 */
export function SignedOutWelcome({ onSignIn }: { onSignIn: () => void }) {
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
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
        paddingLeft: gutter + insets.left,
        paddingRight: gutter + insets.right,
        paddingTop: Math.max(wide ? 48 : 32, insets.top + 16),
        paddingBottom: Math.max(wide ? 48 : 32, insets.bottom + 16),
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
              {t("onboarding.lessScrollingMoreBelonging")}
            </T>
            <Heading level={1} style={headingStyle}>
              {t("onboarding.findYourPeopleOneSmallCircle")}
              <T style={[headingStyle, { color: C.coral }]}>.</T>
            </Heading>
            <T
              style={{
                color: C.secondary,
                fontSize: wide ? 17 : 16,
                lineHeight: wide ? 26 : 24,
              }}
            >
              {t("onboarding.aCircleIsASmallGroup")}
            </T>
          </View>
          <View
            style={{
              flexDirection: wide ? "row" : "column",
              gap: SPACE[12],
            }}
          >
            <Button
              title={t("common.signIn")}
              onPress={onSignIn}
              style={wide ? { minWidth: 168 } : undefined}
            />
            <Button
              title={t("onboarding.joinCircles")}
              accessibilityLabel={t("onboarding.joinCirclesCreateYourAccount")}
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
              {welcomePrivacyCopy()}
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
            {t("onboarding.whatACircleLooksLike")}
          </T>
          <ExampleCircleCard />
        </View>
      </View>
    </ScrollView>
  );
}

const EXAMPLE_MEMBERS = ["A", "J", "P", "R"] as const;

/** Static illustration of what a circle looks like. No data, no actions. */
function ExampleCircleCard() {
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={t("onboarding.exampleCircleSundayBakers12Members")}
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
          <T variant="cardTitle">{t("onboarding.sundayBakers")}</T>
          <T variant="meta" style={{ color: C.muted }}>
            {t("onboarding.n12MembersWeeklyPrompt")}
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
          {t("onboarding.thisWeeksPrompt")}
        </T>
        <T variant="bodyStrong" style={{ fontSize: 16, lineHeight: 24 }}>
          {t("onboarding.whatDidYouBakeThisWeekend")}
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
          {t("onboarding.n5RepliesThisWeek")}
        </T>
      </View>
    </View>
  );
}

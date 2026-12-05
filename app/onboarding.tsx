import { useScopedUiOperation } from "../hooks/use-scoped-ui-operation";
import { controlAccessibilityProps } from "../lib/control-accessibility";
import React, { useEffect, useRef, useState } from "react";
import { Pressable, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { AppShell } from "@/components/app-shell";
import {
  Heading,
  Button,
  C,
  Empty,
  Icon,
  Loading,
  s,
  T,
} from "@/components/circles-ui";
import { SPACE } from "../lib/ui-scales";
import { StatusMessage } from "@/components/status-message";
import { useCircles } from "@/hooks/circles-context";
import {
  isCurrentOnboardingAccount,
  isIntroductionEligible,
  hydrateOnboardingForAccount,
  toggleInterestSelection,
} from "@/lib/onboarding-ui";
import {
  canChangeA26IntroductionCircle,
  captureA26IntroductionCircleId,
} from "../lib/circle-ui";
import {
  canClearD28020MembershipTarget,
  type D28020MembershipTarget,
} from "../lib/membership-target";

import {
  INTERESTS,
  MAX_INTERESTS,
  type InterestId,
  type OnboardingStatus,
} from "@/shared/onboarding";
import type { Circle } from "@/shared/social";
import { useOnboardingScreenData } from "../hooks/server/use-onboarding-screen-data";
import { useOnboardingWizardData } from "../hooks/server/use-onboarding-wizard-data";
import { t, localizeFixedMessage } from "../lib/i18n";
import {
  interestLabel,
  interestRecommendationLabel,
} from "../lib/design-d5-interest-label";
import { countNoun } from "../lib/count-copy";
import { circleCategoryLabel } from "../lib/circle-category-label";
import { useLocale } from "../lib/i18n/use-locale";

export type WizardScreen = "interests" | "circles" | "first-post";
type FinishDestination = "circles" | "intro";
type OnboardingStatusTone = "info" | "success" | "error";
type OnboardingOutcome = {
  message: string;
  tone: OnboardingStatusTone;
};

function isEditMode(value: string | string[] | undefined): boolean {
  return Array.isArray(value) ? value.includes("1") : value === "1";
}

function initialWizardScreen(
  status: OnboardingStatus,
  editMode: boolean,
): WizardScreen {
  if (editMode || status.step === "complete") return "interests";
  return status.step;
}

function OptionalGuestScreen() {
  const router = useRouter();
  const { showLogin } = useCircles();
  return (
    <AppShell sidebar={false}>
      <View style={{ gap: 18, paddingTop: 18 }}>
        <T style={s.eyebrow}>{t("onboarding.optionalSetup")}</T>
        <Heading style={s.title}>
          {t("onboarding.aFewPreferencesOnlyIfYou")}
        </Heading>
        <T style={{ color: C.secondary, lineHeight: 22 }}>
          {t("onboarding.signInToChooseUpTo")}
        </T>
        <Button
          title={t("onboarding.signInToPersonalise")}
          onPress={showLogin}
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("onboarding.skipOnboardingAndExploreCircles")}
          onPress={() => router.replace("/circles")}
          style={{
            minHeight: 48,
            justifyContent: "center",
            alignItems: "center",
          }}
        >
          <T style={{ color: C.action, fontWeight: "700" }}>
            {t("onboarding.skipForNowAndExplore")}
          </T>
        </Pressable>
      </View>
    </AppShell>
  );
}

function AuthErrorScreen() {
  const { refresh } = useCircles();
  return (
    <AppShell sidebar={false}>
      <Empty
        icon="cloud-offline-outline"
        title={t("onboarding.weCouldntCheckYourSignIn")}
        text={t("onboarding.reconnectThenTryAgainWeHavent")}
        action={t("common.tryAgain")}
        onAction={refresh}
      />
    </AppShell>
  );
}

export function InterestChooser({
  selected,
  disabled,
  onToggle,
}: {
  selected: readonly InterestId[];
  disabled: boolean;
  onToggle: (interest: InterestId) => void;
}) {
  useLocale();
  const [availableWidth, setAvailableWidth] = useState(0);
  const columns = availableWidth >= 640 ? 2 : 1;
  return (
    <View
      testID="onboarding-interest-chooser"
      onLayout={({ nativeEvent }) =>
        setAvailableWidth(nativeEvent.layout.width)
      }
      style={{ gap: SPACE[12], flexDirection: "row", flexWrap: "wrap" }}
    >
      {INTERESTS.map((interest) => {
        const checked = selected.includes(interest.id);
        const limitReached = !checked && selected.length >= MAX_INTERESTS;
        return (
          <Pressable
            key={interest.id}
            accessibilityRole="checkbox"
            accessibilityLabel={interestLabel(interest.id)}
            {...controlAccessibilityProps(
              { checked, disabled: disabled || limitReached },
              "checkbox",
            )}
            disabled={disabled || limitReached}
            onPress={() => onToggle(interest.id)}
            style={({ pressed }) => ({
              width: columns === 2 ? (availableWidth - SPACE[12]) / 2 : "100%",
              minHeight: 52,
              borderRadius: 14,
              borderWidth: 1,
              borderColor: checked ? C.action : C.controlBorder,
              backgroundColor: checked ? C.soft : C.paper,
              paddingHorizontal: SPACE[14],
              paddingVertical: SPACE[10],
              flexDirection: "row",
              alignItems: "center",
              gap: SPACE[12],
              opacity: disabled || limitReached ? 0.52 : pressed ? 0.78 : 1,
            })}
          >
            <View
              style={{
                height: 24,
                width: 24,
                borderRadius: 12,
                alignItems: "center",
                justifyContent: "center",
                borderWidth: 1.5,
                borderColor: checked ? C.action : C.controlBorder,
                backgroundColor: checked ? C.action : C.paper,
              }}
            >
              {checked && (
                <Icon name="checkmark" size={16} color={C.actionText} />
              )}
            </View>
            <Icon
              name={interest.icon}
              color={checked ? C.action : C.secondary}
              size={20}
            />
            <View style={{ flex: 1, minWidth: 0 }}>
              <T variant="bodyStrong">{interestLabel(interest.id)}</T>
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}

export function RecommendationCard({
  circle,
  reason,
  joined,
  pending,
  busy,
  disabled = false,
  onJoin,
}: {
  circle: Circle;
  reason: string;
  joined: boolean;
  pending: boolean;
  busy: boolean;
  disabled?: boolean;
  onJoin: () => void;
}) {
  const [headerWidth, setHeaderWidth] = useState(0);
  const stackedHeader = headerWidth < 480;
  const canJoin = circle.privacy === "public" && !joined && !pending;
  return (
    <View style={[s.card, { padding: SPACE[16], gap: SPACE[10] }]}>
      <View
        testID="onboarding-recommendation-header"
        onLayout={({ nativeEvent }) => setHeaderWidth(nativeEvent.layout.width)}
        style={{
          flexDirection: stackedHeader ? "column" : "row",
          gap: SPACE[12],
          alignItems: "flex-start",
        }}
      >
        <View
          style={{
            flex: stackedHeader ? undefined : 1,
            width: stackedHeader ? "100%" : undefined,
            minWidth: 0,
            gap: SPACE[4],
          }}
        >
          <T
            accessibilityLabel={circle.name}
            variant="cardTitle"
            style={{ flexShrink: 1 }}
          >
            {circle.name}
          </T>
          <T style={{ color: C.secondary, fontSize: 12 }}>
            {t("onboarding.circle", {
              memberCount: circle.memberCount,
              value: countNoun(circle.memberCount, "member"),
              privacy: t(
                circle.privacy === "public"
                  ? "onboarding.publicPrivacy"
                  : "onboarding.privatePrivacy",
              ),
            })}
          </T>
        </View>
        <View
          style={{
            backgroundColor: C.sage,
            borderRadius: 8,
            paddingHorizontal: SPACE[8],
            paddingVertical: SPACE[6],
            alignSelf: "flex-start",
            flexShrink: 1,
            minWidth: 0,
            maxWidth: stackedHeader ? "100%" : "45%",
          }}
        >
          <T
            accessibilityLabel={t("onboarding.category", {
              category: circleCategoryLabel(circle.category),
            })}
            ellipsizeMode="tail"
            numberOfLines={2}
            variant="badge"
            style={{ color: C.secondary, flexShrink: 1 }}
          >
            {circleCategoryLabel(circle.category)}
          </T>
        </View>
      </View>
      <T style={{ color: C.secondary, lineHeight: 21 }}>{circle.description}</T>
      <View
        style={{
          borderLeftWidth: 2,
          borderLeftColor: C.coral,
          paddingLeft: 10,
        }}
      >
        <T style={{ color: C.ink, fontSize: 13, lineHeight: 19 }}>{reason}</T>
      </View>
      {joined ? (
        <View style={[s.row, { gap: 6, minHeight: 48 }]}>
          <Icon name="checkmark-circle" size={18} color={C.secondary} />
          <T style={{ color: C.secondary, fontWeight: "700" }}>
            {t("onboarding.joined")}
          </T>
        </View>
      ) : pending ? (
        <View style={[s.row, { gap: 6, minHeight: 48 }]}>
          <Icon name="time-outline" size={18} color={C.secondary} />
          <T style={{ color: C.secondary, fontWeight: "700" }}>
            {t("onboarding.requestPending")}
          </T>
        </View>
      ) : circle.privacy !== "public" ? (
        <T style={{ color: C.secondary, fontSize: 12 }}>
          {t("onboarding.thisCircleIsNoLongerOpen")}
        </T>
      ) : (
        <Button
          title={t("common.joinCircle")}
          accessibilityLabel={t("onboarding.join", { name: circle.name })}
          secondary
          loading={busy}
          disabled={disabled}
          onPress={onJoin}
        />
      )}
      {canJoin && (
        <T style={{ color: C.secondary, fontSize: 12, lineHeight: 18 }}>
          {t("onboarding.joiningIsYourChoiceNothingIs")}
        </T>
      )}
    </View>
  );
}

function CompletedScreen() {
  const router = useRouter();
  return (
    <View style={{ gap: 16, paddingTop: 12 }}>
      <T style={s.eyebrow}>{t("onboarding.setupComplete")}</T>
      <Heading style={s.title}>
        {t("onboarding.yourCirclesSetupIsReady")}
      </Heading>
      <T style={{ color: C.secondary, lineHeight: 22 }}>
        {t("onboarding.youCanUpdateYourPrivateInterests")}
      </T>
      <Button
        title={t("common.exploreCircles")}
        onPress={() => router.replace("/circles")}
      />
      <Button
        title={t("common.editInterests")}
        secondary
        onPress={() => router.replace("/onboarding?edit=1")}
      />
    </View>
  );
}

function OnboardingWizard({
  accountId,
  status,
  editMode,
  currentAccountRef,
}: {
  accountId: number;
  status: OnboardingStatus;
  editMode: boolean;
  currentAccountRef: React.MutableRefObject<number | null>;
}) {
  const router = useRouter();
  const boundary = useScopedUiOperation(accountId, "onboarding");
  const [screen, setScreen] = useState<WizardScreen>(() =>
    initialWizardScreen(status, editMode),
  );
  const { utils, save, finish, membership, recommendations } =
    useOnboardingWizardData({ accountId, currentAccountRef, screen });
  const [selected, setSelected] = useState<InterestId[]>(
    () => status.interests,
  );
  const [joinedIds, setJoinedIds] = useState<Set<number>>(() => new Set());
  const [pendingIds, setPendingIds] = useState<Set<number>>(() => new Set());
  const [introductionCircleId, setIntroductionCircleId] = useState<
    number | null
  >(null);
  const [finishingDestination, setFinishingDestination] =
    useState<FinishDestination | null>(null);
  const [outcome, setOutcome] = useState<OnboardingOutcome | null>(null);

  const operationLock = useRef(false);
  const membershipTargetRef = useRef<D28020MembershipTarget | null>(null);
  const membershipMountedRef = useRef(false);
  useEffect(() => {
    membershipMountedRef.current = true;
    return () => {
      membershipMountedRef.current = false;
    };
  }, []);
  const recommendationsForAccount =
    recommendations.data &&
    recommendations.data.userId === accountId &&
    recommendations.data.interests.length === selected.length &&
    selected.every((interest) =>
      recommendations.data!.interests.includes(interest),
    )
      ? recommendations.data
      : null;
  const cards = recommendationsForAccount?.items ?? [];
  const [membershipTargetCircleId, setMembershipTargetCircleId] = useState<
    number | null
  >(null);
  const membershipBusy =
    membership.isPending || membershipTargetCircleId !== null;
  const joinedPublicCircles = cards
    .map((item) => item.circle)
    .filter((circle) =>
      isIntroductionEligible(circle, joinedIds.has(circle.id)),
    );
  const controlsBusy =
    save.isPending ||
    finish.isPending ||
    membershipBusy ||
    finishingDestination !== null;

  function clearOutcome() {
    setOutcome(null);
  }

  function showOutcome(message: string, tone: OnboardingStatusTone) {
    setOutcome({ message, tone });
  }

  async function saveInterestsAndContinue() {
    if (operationLock.current || controlsBusy) return;
    const operation = boundary.capture();
    if (!operation || operation.actorId !== accountId) return;
    operationLock.current = true;
    clearOutcome();
    try {
      const saved = await save.mutateAsync({
        interests: selected,
        viewerScope: accountId,
        step: "circles",
      });
      if (!(
        boundary.isCurrent(operation) &&
        membershipMountedRef.current &&
        isCurrentOnboardingAccount(accountId, currentAccountRef.current)
      ))
        return;
      if (saved.userId !== accountId)
        throw new Error("We couldn’t confirm setup for this account.");
      utils.onboarding.status.setData(undefined, saved);
      void utils.social.profilesPage.invalidate();
      await utils.onboarding.recommendations.reset({
        limit: 6,
        viewerScope: accountId,
      });
      if (!(
        boundary.isCurrent(operation) &&
        membershipMountedRef.current &&
        isCurrentOnboardingAccount(accountId, currentAccountRef.current)
      ))
        return;
      setScreen("circles");
    } catch {
      if (
        boundary.isCurrent(operation) &&
        membershipMountedRef.current &&
        isCurrentOnboardingAccount(accountId, currentAccountRef.current)
      ) {
        showOutcome(t("onboarding.yourInterestsCouldntBeSavedPlease"), "error");
      }
    } finally {
      operationLock.current = false;
    }
  }

  async function continueToIntroduction() {
    if (operationLock.current || controlsBusy || !joinedPublicCircles.length)
      return;
    const operation = boundary.capture();
    if (!operation || operation.actorId !== accountId) return;
    operationLock.current = true;
    clearOutcome();
    try {
      const saved = await save.mutateAsync({
        interests: selected,
        viewerScope: accountId,
        step: "first-post",
      });
      if (!(
        boundary.isCurrent(operation) &&
        membershipMountedRef.current &&
        isCurrentOnboardingAccount(accountId, currentAccountRef.current)
      ))
        return;
      if (saved.userId !== accountId)
        throw new Error("We couldn’t confirm setup for this account.");
      utils.onboarding.status.setData(undefined, saved);
      void utils.social.profilesPage.invalidate();
      setScreen("first-post");
    } catch {
      if (
        boundary.isCurrent(operation) &&
        membershipMountedRef.current &&
        isCurrentOnboardingAccount(accountId, currentAccountRef.current)
      ) {
        showOutcome(t("onboarding.weCouldntSaveThisStepPlease"), "error");
      }
    } finally {
      operationLock.current = false;
    }
  }

  async function backToSuggestions() {
    if (operationLock.current || controlsBusy) return;
    const operation = boundary.capture();
    if (!operation || operation.actorId !== accountId) return;
    operationLock.current = true;
    clearOutcome();
    try {
      const saved = await save.mutateAsync({
        interests: selected,
        viewerScope: accountId,
        step: "circles",
      });
      if (!(
        boundary.isCurrent(operation) &&
        membershipMountedRef.current &&
        isCurrentOnboardingAccount(accountId, currentAccountRef.current)
      ))
        return;
      if (saved.userId !== accountId)
        throw new Error("We couldn’t confirm setup for this account.");
      utils.onboarding.status.setData(undefined, saved);
      void utils.social.profilesPage.invalidate();
      setScreen("circles");
    } catch {
      if (
        boundary.isCurrent(operation) &&
        membershipMountedRef.current &&
        isCurrentOnboardingAccount(accountId, currentAccountRef.current)
      )
        showOutcome(t("onboarding.weCouldntSaveThisStepPlease"), "error");
    } finally {
      operationLock.current = false;
    }
  }

  async function joinCircle(circle: Circle) {
    if (operationLock.current || controlsBusy || circle.privacy !== "public")
      return;
    const operation = boundary.capture();
    if (!operation || operation.actorId !== accountId) return;
    operationLock.current = true;
    const membershipTarget: D28020MembershipTarget = {
      accountId,
      circleId: circle.id,
    };
    membershipTargetRef.current = membershipTarget;
    setMembershipTargetCircleId(membershipTarget.circleId);
    clearOutcome();
    try {
      const result = await membership.mutateAsync({
        circleId: circle.id,
        joined: true,
        viewerScope: accountId,
      });
      if (!(
        boundary.isCurrent(operation) &&
        membershipMountedRef.current &&
        isCurrentOnboardingAccount(accountId, currentAccountRef.current)
      ))
        return;

      if (result.joined) {
        setJoinedIds((previous) => new Set(previous).add(circle.id));
        setPendingIds((previous) => {
          const next = new Set(previous);
          next.delete(circle.id);
          return next;
        });
        showOutcome(
          t("onboarding.youJoined", { name: circle.name }),
          "success",
        );
      } else {
        setPendingIds((previous) => new Set(previous).add(circle.id));
        showOutcome(t("onboarding.thatCircleNowNeedsApprovalSo"), "info");
      }
      void utils.social.circles.invalidate();
      void utils.social.circlesPage.invalidate();
      void utils.onboarding.recommendations.invalidate();
    } catch {
      if (
        boundary.isCurrent(operation) &&
        membershipMountedRef.current &&
        isCurrentOnboardingAccount(accountId, currentAccountRef.current)
      ) {
        showOutcome(t("onboarding.weCouldntJoinThatCirclePlease"), "error");
      }
    } finally {
      operationLock.current = false;
      if (
        canClearD28020MembershipTarget(
          membershipTargetRef.current,
          membershipTarget,
          currentAccountRef.current,
          membershipMountedRef.current,
        )
      ) {
        membershipTargetRef.current = null;
        setMembershipTargetCircleId(null);
      }
    }
  }

  async function finishAndNavigate(
    destination: FinishDestination,
    circleId?: number,
  ) {
    if (operationLock.current || controlsBusy) return;
    const operation = boundary.capture();
    if (!operation || operation.actorId !== accountId) return;
    operationLock.current = true;
    clearOutcome();
    setFinishingDestination(destination);
    try {
      if (destination === "intro") {
        if (!circleId) throw new Error("Choose a joined public circle first.");
        const circle = await utils.client.social.circle.query({
          id: circleId,
          viewerScope: accountId,
        });
        if (!(
          boundary.isCurrent(operation) &&
          membershipMountedRef.current &&
          isCurrentOnboardingAccount(accountId, currentAccountRef.current)
        ))
          return;
        if (!isIntroductionEligible(circle))
          throw new Error(
            "That circle is no longer available for this introduction. Choose a joined public circle or explore instead.",
          );
      }
      const finished = await finish.mutateAsync({ viewerScope: accountId });
      if (!(
        boundary.isCurrent(operation) &&
        membershipMountedRef.current &&
        isCurrentOnboardingAccount(accountId, currentAccountRef.current)
      ))
        return;
      if (finished.userId !== accountId) {
        showOutcome(t("onboarding.weCouldntConfirmSetupForThis"), "error");
        return;
      }
      utils.onboarding.status.setData(undefined, finished);
      void utils.onboarding.status.invalidate();
      if (destination === "intro" && circleId) {
        router.replace(`/create?mode=post&circleId=${circleId}&intro=1`);
      } else {
        router.replace("/circles");
      }
    } catch {
      if (
        boundary.isCurrent(operation) &&
        membershipMountedRef.current &&
        isCurrentOnboardingAccount(accountId, currentAccountRef.current)
      ) {
        showOutcome(t("onboarding.weCouldntFinishSetupPleaseTry"), "error");
      }
    } finally {
      operationLock.current = false;
      if (
        boundary.isCurrent(operation) &&
        membershipMountedRef.current &&
        isCurrentOnboardingAccount(accountId, currentAccountRef.current)
      ) {
        setFinishingDestination(null);
      }
    }
  }

  if (screen === "interests") {
    return (
      <View style={{ gap: 18 }}>
        <View style={{ gap: 8 }}>
          <T style={s.eyebrow}>{t("onboarding.optionalSetup1Of3")}</T>
          <Heading style={s.title}>{t("onboarding.whatAreYouInto")}</Heading>
          <T style={{ color: C.secondary, lineHeight: 22 }}>
            {t("onboarding.pickUpToSixInterestsFor")}
          </T>
          <T style={{ color: C.secondary, fontSize: 12, fontWeight: "700" }}>
            {t("onboarding.ofSelected", {
              length: selected.length,
              MAX_INTERESTS,
            })}
          </T>
        </View>
        <InterestChooser
          selected={selected}
          disabled={controlsBusy}
          onToggle={(interest) =>
            setSelected((current) => toggleInterestSelection(current, interest))
          }
        />
        <Button
          title={t("onboarding.nextSeeCircles")}
          loading={save.isPending}
          disabled={controlsBusy}
          onPress={() => void saveInterestsAndContinue()}
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("onboarding.skipSetupAndExploreCircles")}
          {...controlAccessibilityProps({ disabled: controlsBusy })}
          disabled={controlsBusy}
          onPress={() => void finishAndNavigate("circles")}
          style={({ pressed }) => ({
            minHeight: 48,
            alignItems: "center",
            justifyContent: "center",
            opacity: controlsBusy ? 0.55 : pressed ? 0.7 : 1,
          })}
        >
          <T style={{ color: C.action, fontWeight: "700" }}>
            {t("onboarding.skipAndExploreCircles")}
          </T>
        </Pressable>
        <StatusMessage
          message={localizeFixedMessage(outcome?.message, ["onboarding"])}
          tone={outcome?.tone}
          testID="onboarding-status"
        />
      </View>
    );
  }

  if (screen === "circles") {
    const waitingForRecommendationAccount =
      recommendations.isLoading ||
      (recommendations.isFetching && !recommendationsForAccount);
    return (
      <View style={{ gap: 18 }}>
        <View style={{ gap: 8 }}>
          <T style={s.eyebrow}>{t("onboarding.optionalSetup2Of3")}</T>
          <Heading style={s.title}>
            {t("onboarding.aFewPublicCirclesToExplore")}
          </Heading>
          <T style={{ color: C.secondary, lineHeight: 22 }}>
            {t("onboarding.suggestionsAreBasedOnYourPrivate")}
          </T>
        </View>
        {waitingForRecommendationAccount ? (
          <Loading />
        ) : recommendations.isError ? (
          <Empty
            icon="cloud-offline-outline"
            title={t("onboarding.weCouldntLoadSuggestions")}
            text={t("onboarding.yourInterestsAreSavedTryAgain")}
            action={t("common.tryAgain")}
            onAction={() => void recommendations.refetch()}
          />
        ) : !recommendationsForAccount ? (
          <Empty
            icon="shield-checkmark-outline"
            title={t("onboarding.weCouldntConfirmTheseSuggestions")}
            text={t("onboarding.pleaseRefreshBeforeMakingAChoice")}
            action={t("onboarding.refreshSuggestions")}
            onAction={() => void recommendations.refetch()}
          />
        ) : cards.length === 0 ? (
          <View style={[s.card, { padding: 18, gap: 10 }]}>
            <Icon name="compass-outline" color={C.coral} size={26} />
            <T style={{ fontSize: 18, fontWeight: "800" }}>
              {t("onboarding.noCloseMatchesYet")}
            </T>
            <T style={{ color: C.secondary, lineHeight: 21 }}>
              {t("onboarding.thereArentAnySuggestionsToShow")}
            </T>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t("onboarding.trySuggestionsAgain")}
              {...controlAccessibilityProps({ disabled: controlsBusy })}
              disabled={controlsBusy}
              onPress={() => void recommendations.refetch()}
              style={{
                minHeight: 44,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <T style={{ color: C.action, fontWeight: "700" }}>
                {t("onboarding.trySuggestionsAgain")}
              </T>
            </Pressable>
          </View>
        ) : (
          <View style={{ gap: 12 }}>
            {cards.map((item) => (
              <RecommendationCard
                key={item.circle.id}
                circle={item.circle}
                reason={interestRecommendationLabel(item.matchedInterests)}
                joined={
                  item.circle.joined === true || joinedIds.has(item.circle.id)
                }
                pending={
                  item.circle.role === "pending" ||
                  pendingIds.has(item.circle.id)
                }
                busy={
                  membershipBusy && membershipTargetCircleId === item.circle.id
                }
                disabled={membershipBusy}
                onJoin={() => void joinCircle(item.circle)}
              />
            ))}
          </View>
        )}
        <View style={{ gap: 9 }}>
          <Button
            title={
              joinedPublicCircles.length
                ? t("onboarding.nextOptionalIntroduction")
                : cards.length === 0 && recommendationsForAccount
                  ? t("onboarding.browseAllCircles")
                  : t("common.exploreCircles")
            }
            loading={controlsBusy}
            onPress={() =>
              joinedPublicCircles.length
                ? void continueToIntroduction()
                : void finishAndNavigate("circles")
            }
          />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t("common.editInterests")}
            {...controlAccessibilityProps({ disabled: controlsBusy })}
            disabled={controlsBusy}
            onPress={() => setScreen("interests")}
            style={{
              minHeight: 44,
              justifyContent: "center",
              alignItems: "center",
            }}
          >
            <T style={{ color: C.action, fontWeight: "700" }}>
              {t("common.editInterests")}
            </T>
          </Pressable>
        </View>
        <StatusMessage
          message={localizeFixedMessage(outcome?.message, ["onboarding"])}
          tone={outcome?.tone}
          testID="onboarding-status"
        />
      </View>
    );
  }

  const selectedCircle =
    joinedPublicCircles.find((circle) => circle.id === introductionCircleId) ??
    null;
  const introductionDestination = captureA26IntroductionCircleId(
    selectedCircle?.id,
  );
  return (
    <View style={{ gap: 18 }}>
      <View style={{ gap: 8 }}>
        <T style={s.eyebrow}>{t("onboarding.optionalSetup3Of3")}</T>
        <Heading style={s.title}>
          {t("onboarding.aGentleFirstHelloIfYoud")}
        </Heading>
        <T style={{ color: C.secondary, lineHeight: 22 }}>
          {t("onboarding.aShortIntroductionCanHelpPeople")}
        </T>
        <T style={{ color: C.secondary, fontSize: 12, lineHeight: 18 }}>
          {t("onboarding.circlesEtiquetteNotACircleSpecific")}
        </T>
      </View>
      <View style={[s.card, { padding: 16, gap: 7 }]}>
        <T style={s.eyebrow}>{t("onboarding.editableDraftPreview")}</T>
        <T style={{ color: C.ink, fontSize: 15, lineHeight: 23 }}>
          {t("onboarding.hiEveryoneImNewHereOne")}
        </T>
      </View>
      <View style={{ gap: 9 }}>
        <T style={{ fontWeight: "800", fontSize: 16 }}>
          {t("onboarding.chooseAJoinedPublicCircle")}
        </T>
        {joinedPublicCircles.map((circle) => {
          const selectedCircleOption = circle.id === introductionCircleId;
          return (
            <Pressable
              key={circle.id}
              accessibilityRole="radio"
              accessibilityLabel={t("onboarding.introduceYourselfIn", {
                name: circle.name,
              })}
              {...controlAccessibilityProps(
                {
                  selected: selectedCircleOption,
                  disabled: controlsBusy,
                },
                "radio",
              )}
              disabled={controlsBusy}
              onPress={() => {
                if (
                  !canChangeA26IntroductionCircle({
                    controlsBusy,
                    operationLocked: operationLock.current,
                  })
                ) {
                  return;
                }
                setIntroductionCircleId(circle.id);
              }}
              style={({ pressed }) => ({
                minHeight: 52,
                borderRadius: 13,
                borderWidth: 1,
                borderColor: selectedCircleOption ? C.action : C.controlBorder,
                backgroundColor: selectedCircleOption ? C.soft : C.paper,
                paddingHorizontal: 14,
                paddingVertical: 10,
                flexDirection: "row",
                alignItems: "center",
                gap: 10,
                opacity: controlsBusy ? 0.52 : pressed ? 0.75 : 1,
              })}
            >
              <Icon
                name={
                  selectedCircleOption ? "radio-button-on" : "radio-button-off"
                }
                color={selectedCircleOption ? C.action : C.secondary}
                size={20}
              />
              <View style={{ flex: 1, minWidth: 0 }}>
                <T style={{ fontWeight: "700" }}>{circle.name}</T>
                <T style={{ color: C.secondary, fontSize: 12 }}>
                  {t("onboarding.public", {
                    memberCount: circle.memberCount,
                    value: countNoun(circle.memberCount, "member"),
                  })}
                </T>
              </View>
            </Pressable>
          );
        })}
      </View>
      <View style={{ gap: SPACE[8] }}>
        <Button
          title={t("onboarding.openMyEditableIntroduction")}
          disabled={!introductionDestination || controlsBusy}
          loading={controlsBusy}
          onPress={() => {
            if (!introductionDestination) return;
            void finishAndNavigate("intro", introductionDestination);
          }}
        />
        {!introductionDestination && (
          <T variant="body" style={{ color: C.secondary }}>
            {t("onboarding.chooseACircleAboveToContinue")}
          </T>
        )}
      </View>
      <Button
        title={t("onboarding.notNowExploreCircles")}
        secondary
        loading={controlsBusy}
        onPress={() => void finishAndNavigate("circles")}
      />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t("onboarding.backToCircleSuggestions")}
        {...controlAccessibilityProps({ disabled: controlsBusy })}
        disabled={controlsBusy}
        onPress={() => void backToSuggestions()}
        style={{
          minHeight: 44,
          justifyContent: "center",
          alignItems: "center",
        }}
      >
        <T style={{ color: C.action, fontWeight: "700" }}>
          {t("onboarding.backToSuggestions")}
        </T>
      </Pressable>
      <StatusMessage
        message={localizeFixedMessage(outcome?.message, ["onboarding"])}
        tone={outcome?.tone}
        testID="onboarding-status"
      />
    </View>
  );
}

export default function OnboardingScreen() {
  // Re-render this screen in place when the language changes.
  useLocale();
  const { user, authLoading, authState } = useCircles();
  const params = useLocalSearchParams<{ edit?: string | string[] }>();
  const currentAccountId =
    authState === "authenticated" ? (user?.id ?? null) : null;
  const currentAccountRef = useRef<number | null>(null);
  useEffect(() => {
    currentAccountRef.current = currentAccountId;
  }, [currentAccountId]);
  const editMode = isEditMode(params.edit);
  const { status } = useOnboardingScreenData({ authState, user });
  const currentStatus = hydrateOnboardingForAccount(status.data, user?.id);

  if (authLoading || authState === "checking") {
    return (
      <AppShell sidebar={false}>
        <Loading />
      </AppShell>
    );
  }
  if (authState === "guest") return <OptionalGuestScreen />;
  if (authState === "error" || !user) return <AuthErrorScreen />;
  if (status.isLoading || (status.isFetching && !currentStatus)) {
    return (
      <AppShell sidebar={false}>
        <Loading />
      </AppShell>
    );
  }
  if (status.isError) {
    return (
      <AppShell sidebar={false}>
        <Empty
          icon="cloud-offline-outline"
          title={t("onboarding.weCouldntLoadYourSetup")}
          text={t("onboarding.yourPrivateInterestsWerentShownCheck")}
          action={t("common.tryAgain")}
          onAction={() => void status.refetch()}
        />
      </AppShell>
    );
  }
  if (!currentStatus) {
    return (
      <AppShell sidebar={false}>
        <Empty
          icon="shield-checkmark-outline"
          title={t("onboarding.weCouldntConfirmThisSetup")}
          text={t("onboarding.refreshToLoadPreferencesForThe")}
          action={t("onboarding.refresh")}
          onAction={() => void status.refetch()}
        />
      </AppShell>
    );
  }

  return (
    <AppShell sidebar={false}>
      {currentStatus.step === "complete" && !editMode ? (
        <CompletedScreen />
      ) : (
        <OnboardingWizard
          key={`onboarding-account-${user.id}`}
          accountId={user.id}
          status={currentStatus}
          editMode={editMode}
          currentAccountRef={currentAccountRef}
        />
      )}
    </AppShell>
  );
}

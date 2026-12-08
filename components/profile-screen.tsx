import { useEffect, useMemo, useRef, useState } from "react";
import { Pressable, useWindowDimensions, View } from "react-native";
import { Image } from "@/components/media-image";
import { useRouter } from "expo-router";

import { useCircles } from "@/hooks/circles-context";
import { ProfileEditModal } from "./profile/profile-edit-modal";
import { OperatorApprovedBadge } from "./operator-approved-badge";

import type { StatusTone } from "@/lib/status-announcement";
import { resolvePagedDisplayState } from "@/lib/paged-display";
import { resolveD28008AuthPresentation } from "../lib/auth-presentation";
import { isA26CurrentActorProfile } from "@/lib/directory-ui";
import {
  a26ProfileMomentStat,
  a26ProfileStatsLayout,
  a26ProfileUpdateErrorMessage,
  formatA26ProfileStatCount,
  flattenA26ProfilePages,
} from "@/lib/profile-draft";
import {
  batch1OperationIdentityMatches,
  batch1OperationKey,
  createBatch1OperationGuard,
  createBatch1OperationInstance,
  type Batch1OperationScope,
} from "@/lib/batch1-mutation-feedback";
import { ownProfileEditorScope } from "../lib/chat-editor-state";
import {
  createRemediation11ProfileEditorOwnership,
  type Remediation11ProfileEditorSnapshot,
} from "../lib/profile-editor-ownership";
import { invalidateProfileViews } from "@/lib/source-query-invalidation";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AppShell } from "./app-shell";
import { PostCard } from "./post-card";
import { PostSearch } from "./post-search";
import { StatusMessage } from "./status-message";
import { UserAvatar } from "./user-avatar";
import { SPACE } from "../lib/ui-scales";
import { BlockedAndMutedPeople } from "@/components/safety-actions";
import { PersonSafetyMenu } from "@/components/person-safety-menu";
import { AccountDataControls } from "@/components/account-data-controls";
import { countLabel, countNoun } from "../lib/count-copy";
import {
  Heading,
  Button,
  C,
  Empty,
  IconButton,
  Loading,
  photo,
  Pill,
  s,
  T,
} from "./circles-ui";
import { displayUri } from "../lib/display-uri";
import { errorReasonMessage } from "../lib/error-reason";
import { useProfileFeed } from "../hooks/server/use-profile-feed";
import { useProfileQuery } from "../hooks/server/use-profile-query";
import { useOwnProfileActionsData } from "../hooks/server/use-own-profile-actions-data";
import { useProfileFollowActionsData } from "../hooks/server/use-profile-follow-actions-data";
import { InPageBackControl } from "../hooks/use-shell-back-control";
import { followDeviceLocale, getLocale, setLocale, t } from "../lib/i18n";
import { useLocale } from "../lib/i18n/use-locale";
import { trpc } from "../lib/trpc";

type FollowTarget = {
  id: number;
  name: string;
  isFollowing?: boolean;
};

function isMessageRequestSent(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "message" in error &&
    typeof (error as { message: unknown }).message === "string" &&
    (error as { message: string }).message.startsWith("Message request sent")
  );
}

function ProfileFollowActions({
  accountId,
  target,
  onRefetch,
  requireAuth,
  notify,
}: {
  accountId: number | null;
  target: FollowTarget;
  onRefetch: () => void;
  requireAuth: (action: () => void) => void;
  notify: (message: string, tone?: StatusTone) => void;
}) {
  const { width, fontScale } = useWindowDimensions();
  const stackActions = width <= 390 || fontScale >= 1.2;
  const router = useRouter();
  const { utils, follow, direct } = useProfileFollowActionsData();
  const mountedRef = useRef(false);
  const scopeRef = useRef<Batch1OperationScope | null>(null);
  const [operationInstance] = useState(() => createBatch1OperationInstance());
  const [followGuard] = useState(() => createBatch1OperationGuard());
  const [directGuard] = useState(() => createBatch1OperationGuard());
  const [pendingFollowScope, setPendingFollowScope] =
    useState<Batch1OperationScope | null>(null);
  const [pendingDirectScope, setPendingDirectScope] =
    useState<Batch1OperationScope | null>(null);
  const [followError, setFollowError] = useState<{
    scope: Batch1OperationScope;
    message: string;
  } | null>(null);
  const identity = useMemo(
    () => operationInstance.createIdentity(accountId, `profile:${target.id}`),
    [accountId, operationInstance, target.id],
  );

  useEffect(() => {
    mountedRef.current = true;
    const scope = operationInstance.activate(identity);
    scopeRef.current = scope;
    return () => {
      mountedRef.current = false;
      operationInstance.deactivate(scope);
      if (scopeRef.current?.instanceId === scope?.instanceId) {
        scopeRef.current = null;
      }
    };
  }, [identity, operationInstance]);

  function followScopeIsCurrent(scope: Batch1OperationScope): boolean {
    return mountedRef.current && operationInstance.isCurrent(scope);
  }

  function requestDirectMessage() {
    const startDirectMessage = () => {
      const scope = scopeRef.current;
      if (!scope) return;

      void directGuard.run(scope, async () => {
        setPendingDirectScope(scope);
        try {
          const result = await direct.mutateAsync({ userId: target.id });
          if (!followScopeIsCurrent(scope)) return;
          router.push(
            `/chat/${result.id}?name=${encodeURIComponent(target.name || t("profile.conversation"))}`,
          );
        } catch (error) {
          if (!followScopeIsCurrent(scope)) return;
          // First contact with someone who does not follow you back becomes a message request.
          const requestSent = isMessageRequestSent(error);
          notify(
            requestSent
              ? t("profile.messageRequestSentYouCanChat")
              : errorReasonMessage(
                  error,
                  t("profile.weCouldntOpenAConversationCheck"),
                ),
            requestSent ? "info" : "error",
          );
        } finally {
          if (!followScopeIsCurrent(scope)) return;
          setPendingDirectScope((current) =>
            current && batch1OperationKey(current) === batch1OperationKey(scope)
              ? null
              : current,
          );
        }
      });
    };

    requireAuth(startDirectMessage);
  }

  function requestFollow() {
    const startFollow = () => {
      const scope = scopeRef.current;
      if (!scope) return;
      const desiredFollowing = !target.isFollowing;

      void followGuard.run(scope, async () => {
        setPendingFollowScope(scope);
        setFollowError((current) =>
          current &&
          batch1OperationKey(current.scope) === batch1OperationKey(scope)
            ? null
            : current,
        );
        try {
          await follow.mutateAsync({
            userId: target.id,
            following: desiredFollowing,
          });
          if (!followScopeIsCurrent(scope)) return;
          onRefetch();
          void invalidateProfileViews(utils);
        } catch {
          if (!followScopeIsCurrent(scope)) return;
          setFollowError({
            scope,
            message: t(
              desiredFollowing
                ? "profile.couldntFollow"
                : "profile.couldntUnfollow",
              { name: target.name },
            ),
          });
        } finally {
          if (!followScopeIsCurrent(scope)) return;
          setPendingFollowScope((current) =>
            current && batch1OperationKey(current) === batch1OperationKey(scope)
              ? null
              : current,
          );
        }
      });
    };

    requireAuth(startFollow);
  }

  const followPending =
    pendingFollowScope !== null &&
    batch1OperationIdentityMatches(pendingFollowScope, identity);
  const directPending =
    pendingDirectScope !== null &&
    batch1OperationIdentityMatches(pendingDirectScope, identity);
  const visibleFollowError =
    followError && batch1OperationIdentityMatches(followError.scope, identity)
      ? followError.message
      : null;

  return (
    <View style={{ gap: SPACE[8] }}>
      <View
        style={{
          flexDirection: stackActions ? "column" : "row",
          gap: SPACE[8],
        }}
      >
        <Button
          title={
            followPending
              ? target.isFollowing
                ? t("profile.unfollowing")
                : t("profile.following")
              : target.isFollowing
                ? t("common.following")
                : t("profile.follow")
          }
          accessibilityLabel={`${target.isFollowing ? t("profile.unfollow") : t("profile.follow")} ${target.name}`}
          secondary={target.isFollowing}
          loading={followPending}
          disabled={followPending || directPending}
          onPress={requestFollow}
          style={{ flex: stackActions ? undefined : 1, minWidth: 0 }}
        />
        <Button
          title={
            directPending
              ? t("profile.openingConversation")
              : t("profile.sayHello")
          }
          accessibilityLabel={t("profile.openADirectConversationWith", {
            name: target.name,
          })}
          icon="chatbubble-outline"
          secondary
          loading={directPending}
          disabled={followPending || directPending}
          onPress={requestDirectMessage}
          style={{ flex: stackActions ? undefined : 1, minWidth: 0 }}
        />
      </View>
      {visibleFollowError && (
        <StatusMessage
          message={visibleFollowError}
          tone="error"
          style={{ color: C.secondary, fontSize: 12, lineHeight: 18 }}
        />
      )}
    </View>
  );
}

function LanguagePreferenceControls({ compact }: { compact: boolean }) {
  const setPreferredLocale = trpc.account.setPreferredLocale.useMutation({
    retry: false,
  });
  const widthStyle = {
    borderRadius: 9,
    width: compact ? ("100%" as const) : 200,
  };

  const persistLocale = (locale: "en" | "es") => {
    setLocale(locale);
    setPreferredLocale.mutate({ locale });
  };

  return (
    <>
      <Button
        title={t("profile.switchLanguage", {
          language: getLocale() === "es" ? "Español (beta)" : "English",
        })}
        secondary
        onPress={() => persistLocale(getLocale() === "es" ? "en" : "es")}
        style={widthStyle}
      />
      <Button
        title={t("profile.useDeviceLanguage")}
        secondary
        onPress={() => {
          followDeviceLocale();
          const next = getLocale() === "es" ? "es" : "en";
          setPreferredLocale.mutate({ locale: next });
        }}
        style={widthStyle}
      />
    </>
  );
}

function OwnProfileActions({
  accountId,
  profile,
  profileEditorScope,
  compactOwnProfileActions,
  editorOuterPadding,
  topInset,
  bottomInset,
  requireAuth,
  notify,
  refetchProfile,
}: {
  accountId: number;
  profile: {
    id: number;
    name: string;
    handle: string;
    bio?: string | null;
    avatar?: string | null;
    cover?: string | null;
  };
  profileEditorScope: string;
  compactOwnProfileActions: boolean;
  editorOuterPadding: number;
  topInset: number;
  bottomInset: number;
  requireAuth: (action: () => void) => void;
  notify: (message: string, tone?: StatusTone) => void;
  refetchProfile: () => void;
}) {
  const router = useRouter();
  const { utils, updateMutation } = useOwnProfileActionsData();
  const [editSession, setEditSession] =
    useState<Remediation11ProfileEditorSnapshot | null>(null);
  const [editorOwnership] = useState(() =>
    createRemediation11ProfileEditorOwnership(),
  );
  const [profileUpdateError, setProfileUpdateError] = useState<{
    scope: Batch1OperationScope;
    message: string;
  } | null>(null);
  const [pendingProfileUpdateScope, setPendingProfileUpdateScope] =
    useState<Batch1OperationScope | null>(null);
  const [profileUpdateInstance] = useState(() =>
    createBatch1OperationInstance(),
  );
  const [profileUpdateGuard] = useState(() => createBatch1OperationGuard());
  const profileUpdateScopeRef = useRef<Batch1OperationScope | null>(null);
  const profileUpdateIdentity = useMemo(
    () =>
      profileUpdateInstance.createIdentity(accountId, `profile:${profile.id}`),
    [accountId, profile.id, profileUpdateInstance],
  );

  function profileUpdateScopeIsCurrent(scope: Batch1OperationScope): boolean {
    return profileUpdateInstance.isCurrent(scope);
  }

  useEffect(() => {
    const scope = profileUpdateInstance.activate(profileUpdateIdentity);
    profileUpdateScopeRef.current = scope;

    return () => {
      editorOwnership.close();
      profileUpdateInstance.deactivate(scope);
      if (
        scope &&
        profileUpdateScopeRef.current?.instanceId === scope.instanceId
      ) {
        profileUpdateScopeRef.current = null;
      }
    };
  }, [editorOwnership, profileUpdateIdentity, profileUpdateInstance]);

  function saveOwnProfile(
    draft: {
      name: string;
      handle: string;
      bio: string;
      avatar?: string;
      cover?: string;
    },
    submittedEditor: Remediation11ProfileEditorSnapshot,
  ) {
    const scope = profileUpdateScopeRef.current;
    if (!scope || !profileUpdateScopeIsCurrent(scope)) return;
    if (!editorOwnership.isCurrent(submittedEditor)) return;

    void profileUpdateGuard.run(scope, async () => {
      if (!profileUpdateScopeIsCurrent(scope)) return;
      setPendingProfileUpdateScope(scope);
      setProfileUpdateError(null);
      try {
        await updateMutation.mutateAsync(draft);
        if (!profileUpdateScopeIsCurrent(scope)) return;
        // The server result refreshes this account's cache even if its original
        // editor was closed or a newer local draft now owns the modal.
        if (editorOwnership.isCurrent(submittedEditor)) {
          editorOwnership.close(submittedEditor);
          setEditSession(null);
          setProfileUpdateError(null);
        }
        refetchProfile();
        void invalidateProfileViews(utils);
        notify(t("profile.yourProfileFeelsALittleMore"), "success");
      } catch (error) {
        if (!profileUpdateScopeIsCurrent(scope)) return;
        if (!editorOwnership.isCurrent(submittedEditor)) return;
        setProfileUpdateError({
          scope,
          message: a26ProfileUpdateErrorMessage(error),
        });
      } finally {
        if (!profileUpdateScopeIsCurrent(scope)) return;
        setPendingProfileUpdateScope((current) =>
          current && batch1OperationKey(current) === batch1OperationKey(scope)
            ? null
            : current,
        );
      }
    });
  }

  const editorOpen = editSession?.scope === profileEditorScope;
  const profileUpdatePending =
    pendingProfileUpdateScope !== null &&
    batch1OperationIdentityMatches(
      pendingProfileUpdateScope,
      profileUpdateIdentity,
    );
  const visibleProfileUpdateError =
    profileUpdateError &&
    batch1OperationIdentityMatches(
      profileUpdateError.scope,
      profileUpdateIdentity,
    )
      ? profileUpdateError.message
      : null;

  return (
    <>
      <View
        testID="profile-own-actions"
        style={{
          marginBottom: SPACE[16],
          gap: SPACE[16],
          width: "100%",
          minWidth: 0,
        }}
      >
        <View
          style={{
            flexDirection: compactOwnProfileActions ? "column" : "row",
            gap: SPACE[8],
          }}
        >
          <Button
            title={t("profile.editProfile")}
            secondary
            onPress={() => {
              setProfileUpdateError(null);
              setEditSession(editorOwnership.open(profileEditorScope));
            }}
            style={{
              borderRadius: 9,
              width: compactOwnProfileActions ? "100%" : 200,
            }}
          />
          <Button
            title={t("common.editInterests")}
            secondary
            onPress={() => router.push("/onboarding?edit=1")}
            style={{
              borderRadius: 9,
              width: compactOwnProfileActions ? "100%" : 200,
            }}
          />
        </View>
        <View testID="profile-account-settings" style={{ gap: SPACE[8] }}>
          <Heading level={2} variant="eyebrow" style={{ color: C.secondary }}>
            {t("profile.accountSettings")}
          </Heading>
          <View
            style={{
              flexDirection: compactOwnProfileActions ? "column" : "row",
              flexWrap: "wrap",
              gap: SPACE[8],
            }}
          >
            <Button
              title={t("profile.accountSecurity")}
              secondary
              onPress={() =>
                requireAuth(() => router.push("/account/security"))
              }
              style={{
                borderRadius: 9,
                width: compactOwnProfileActions ? "100%" : 200,
              }}
            />
            <Button
              title={t("profile.connectEmailSignIn")}
              secondary
              onPress={() => requireAuth(() => router.push("/account/email"))}
              style={{
                borderRadius: 9,
                width: compactOwnProfileActions ? "100%" : 200,
              }}
            />
            <Button
              title={t("profile.notificationPreferences")}
              secondary
              onPress={() =>
                requireAuth(() => router.push("/updates/preferences"))
              }
              style={{
                borderRadius: 9,
                width: compactOwnProfileActions ? "100%" : 200,
              }}
            />
            <LanguagePreferenceControls
              compact={compactOwnProfileActions}
            />
          </View>
        </View>
      </View>
      {editorOpen && editSession && (
        <ProfileEditModal
          key={`${profileEditorScope}:${editSession.generation}`}
          profile={profile}
          editorOuterPadding={editorOuterPadding}
          topInset={topInset}
          bottomInset={bottomInset}
          saving={profileUpdatePending}
          saveError={visibleProfileUpdateError}
          onClose={() => {
            editorOwnership.close(editSession);
            setEditSession(null);
            setProfileUpdateError(null);
          }}
          onSave={(draft) => {
            const submittedEditor = editorOwnership.capture(editSession);
            if (!submittedEditor) return;
            requireAuth(() => saveOwnProfile(draft, submittedEditor));
          }}
          onDraftChange={() => {
            editorOwnership.changeDraft(editSession);
            setProfileUpdateError(null);
          }}
        />
      )}
    </>
  );
}

export default function ProfileScreen({
  personId,
  invalidPersonRoute = false,
  onBack,
}: {
  personId?: number;
  invalidPersonRoute?: boolean;
  onBack?: () => void;
}) {
  // Re-render in place when the language changes (including the toggle below).
  useLocale();
  const router = useRouter();
  // On narrow layouts the shell header owns the single back control.
  const { user, authState, refresh, requireAuth, notify, showLogin, logout } =
    useCircles();
  const insets = useSafeAreaInsets();
  const { width, fontScale } = useWindowDimensions();
  const editorOuterPadding = width <= 360 ? SPACE[16] : SPACE[24];
  const compactOwnProfileActions = width < 600 || fontScale >= 1.2;
  const own = !personId || personId === user?.id;
  const authPresentation = resolveD28008AuthPresentation(authState, !!user);
  const { profile } = useProfileQuery({ personId, user, invalidPersonRoute });
  const [tab, setTab] = useState<"Moments" | "Saved">("Moments");
  const p =
    !own ||
    (profile.data && isA26CurrentActorProfile(user?.id, profile.data.id))
      ? profile.data
      : undefined;
  const { feed } = useProfileFeed({ own, tab, p });
  const accountId = user?.id ?? null;
  const profileResourceId = p ? `profile:${p.id}` : null;
  const profileEditorScope = ownProfileEditorScope({
    accountId,
    profileId: p?.id,
    ownsProfile: own,
  });
  const loadedPosts = flattenA26ProfilePages(feed.data?.pages);
  const posts = loadedPosts.filter(
    (post) => (own && tab === "Saved") || post.author.id === p?.id,
  );
  const feedDisplayState = resolvePagedDisplayState({
    isLoading: feed.isLoading,
    isError: feed.isError,
    hasContent: posts.length > 0 || !!feed.hasNextPage,
    isFetchingNextPage: feed.isFetchingNextPage,
    isFetchNextPageError: feed.isFetchNextPageError,
    isRefetchError: feed.isRefetchError,
    error: feed.error,
  });
  const momentStat = a26ProfileMomentStat({
    tab,
    loadedCount: posts.length,
    hasNextPage: !!feed.hasNextPage,
    isInitialLoading: feed.isLoading && !posts.length,
    hasInitialError: feed.isError && !posts.length,
  });
  const statsLayout = a26ProfileStatsLayout(width, fontScale);
  return (
    <AppShell
      title={
        p?.name ?? (personId ? t("common.profile") : t("common.yourProfile"))
      }
    >
      {onBack && (
        <InPageBackControl>
          <Button
            title={t("profile.back")}
            accessibilityLabel={t("profile.goBackFromThisProfile")}
            icon="arrow-back"
            secondary
            onPress={onBack}
            style={{ alignSelf: "flex-start", marginBottom: 16 }}
          />
        </InPageBackControl>
      )}
      {invalidPersonRoute ? (
        <Empty
          icon="person-outline"
          title={t("profile.thisPersonCouldntBeFound")}
          text={t("profile.tryExploringOtherCreators")}
          action={t("profile.discoverPeople")}
          onAction={() => router.push("/discover")}
        />
      ) : own && authPresentation === "checking" ? (
        <Loading />
      ) : own && authPresentation === "error" ? (
        <Empty
          icon="person-outline"
          title={t("common.weCouldntConfirmYourSignIn")}
          text={t("common.checkYourConnectionAndTryAgain")}
          action={t("common.tryAgain")}
          onAction={() => void refresh()}
        />
      ) : own && authPresentation === "guest" ? (
        <Empty
          icon="person-outline"
          title={t("profile.aSpaceThatsAllYou")}
          text={t("profile.signInToCreateYourProfile")}
          action={t("profile.makeYourselfAtHome")}
          onAction={showLogin}
        />
      ) : profile.isLoading ? (
        <Loading />
      ) : profile.isError ? (
        <Empty
          icon="person-outline"
          title={t("profile.weCouldntLoadThisProfile")}
          text={t("common.checkYourConnectionAndTryAgain")}
          action={t("common.tryAgain")}
          onAction={() => void profile.refetch()}
        />
      ) : !p ? (
        <Empty
          title={t("profile.thisPersonCouldntBeFound")}
          text={t("profile.tryExploringOtherCreators")}
          action={t("profile.discoverPeople")}
          onAction={() => router.push("/discover")}
        />
      ) : (
        <>
          <View style={[s.between, { marginBottom: 17 }]}>
            <T style={s.eyebrow}>
              {own
                ? t("profile.yourLittleCorner")
                : t("profile.meetYourPeople")}
            </T>
            {!own && accountId !== null && (
              <PersonSafetyMenu
                key={`safety:${accountId}:${profileResourceId ?? "none"}`}
                targetUserId={p.id}
                targetName={p.name}
                onChanged={(change) => {
                  if (change === "blocked") onBack?.();
                }}
              />
            )}
            {own && (
              <IconButton
                icon="log-out-outline"
                onPress={async () => {
                  try {
                    await logout();
                    notify(t("profile.youreSignedOutSeeYouSoon"), "success");
                  } catch {
                    // CirclesProvider keeps the outcome-specific recovery UI
                    // visible, including the only explicit retry action.
                  }
                }}
                label={t("profile.signOut")}
              />
            )}
          </View>
          <View
            style={{
              borderRadius: 19,
              overflow: "hidden",
              width: "100%",
              aspectRatio: 2.4,
              backgroundColor: C.sage,
            }}
          >
            <Image
              accessible={false}
              source={{ uri: displayUri(p.cover || photo.mountains) }}
              style={{ width: "100%", height: "100%", opacity: 0.8 }}
              contentFit="cover"
              unavailableLabel={t("common.photoUnavailable")}
            />
          </View>
          <View
            testID="profile-hero"
            style={[
              s.between,
              {
                marginTop: -37,
                paddingHorizontal: SPACE[16],
                gap: SPACE[12],
                alignItems: "flex-start",
              },
            ]}
          >
            <View
              style={{ backgroundColor: C.bg, borderRadius: 50, padding: 5 }}
            >
              <UserAvatar
                uri={p.avatar}
                name={p.name}
                size={79}
                userId={p.id}
              />
            </View>
          </View>
          <View
            testID="profile-identity"
            style={{ paddingVertical: SPACE[16], gap: SPACE[10], minWidth: 0 }}
          >
            <Heading
              testID="profile-name"
              variant={width < 600 ? "title" : "display"}
              style={{ flexShrink: 1 }}
            >
              {p.name}
            </Heading>
            <OperatorApprovedBadge operatorVerified={p.operatorVerified} />
            <T variant="meta" style={{ color: C.muted }}>
              @{p.handle}
            </T>
            <T variant="body" style={{ color: C.muted }}>
              {p.bio || t("profile.aNewFaceANewConnection")}
            </T>
            {!own && (
              <ProfileFollowActions
                key={`${accountId ?? "anonymous"}:${profileResourceId ?? "none"}`}
                accountId={accountId}
                target={p}
                onRefetch={() => void profile.refetch()}
                requireAuth={requireAuth}
                notify={notify}
              />
            )}
            <View
              testID="profile-stats"
              style={{
                marginVertical: 8,
                alignItems: "flex-start",
                ...statsLayout.container,
              }}
            >
              {[
                { key: "moments", ...momentStat },
                {
                  key: "followers",
                  displayValue: formatA26ProfileStatCount(p.followers),
                  label: countNoun(p.followers, "follower"),
                  accessibilityLabel: countLabel(p.followers, "follower"),
                },
                {
                  key: "following",
                  displayValue: formatA26ProfileStatCount(p.following),
                  label: t("profile.followingStat"),
                  accessibilityLabel: t("profile.followingCount", {
                    count: p.following,
                  }),
                },
              ].map((stat) => {
                const body = (
                  <>
                    <T style={{ fontWeight: "800", fontSize: 20 }}>
                      {stat.displayValue}
                    </T>
                    <T style={{ color: C.muted, fontSize: 12 }}>{stat.label}</T>
                  </>
                );
                if (stat.key === "moments") {
                  return (
                    <View
                      key={stat.key}
                      testID={`profile-stat-${stat.key}`}
                      accessible
                      accessibilityLabel={stat.accessibilityLabel}
                      style={statsLayout.item}
                    >
                      {body}
                    </View>
                  );
                }
                return (
                  <Pressable
                    key={stat.key}
                    testID={`profile-stat-${stat.key}`}
                    accessibilityRole="button"
                    accessibilityLabel={stat.accessibilityLabel}
                    accessibilityHint={t("profile.opensThePeopleList")}
                    onPress={() =>
                      requireAuth(() =>
                        router.push(`/connections/${p.id}?kind=${stat.key}`),
                      )
                    }
                    style={[statsLayout.item, { minHeight: 44 }]}
                  >
                    {body}
                  </Pressable>
                );
              })}
            </View>
          </View>
          {own && profileEditorScope && accountId !== null && (
            <OwnProfileActions
              key={profileEditorScope}
              accountId={accountId}
              profile={p}
              profileEditorScope={profileEditorScope}
              compactOwnProfileActions={compactOwnProfileActions}
              editorOuterPadding={editorOuterPadding}
              topInset={insets.top}
              bottomInset={insets.bottom}
              requireAuth={requireAuth}
              notify={notify}
              refetchProfile={() => void profile.refetch()}
            />
          )}
          {own && <BlockedAndMutedPeople />}
          {own && <AccountDataControls />}
          <View style={[s.row, { gap: 9, marginBottom: 22, paddingTop: 8 }]}>
            <Pill
              title={t("common.moments")}
              selected={tab === "Moments"}
              onPress={() => setTab("Moments")}
            />
            {own && (
              <Pill
                title={t("profile.saved")}
                icon="bookmark-outline"
                selected={tab === "Saved"}
                onPress={() => setTab("Saved")}
              />
            )}
          </View>
          <PostSearch
            enabled={own}
            scope={
              tab === "Saved"
                ? { filter: "saved" }
                : { filter: "for-you", authorId: p.id }
            }
            placeholder={
              tab === "Saved"
                ? t("profile.searchSaved")
                : t("profile.searchYourMoments")
            }
          >
            {feedDisplayState.kind === "loading" ? (
              <Loading />
            ) : feedDisplayState.kind === "error" ? (
              <Empty
                headingLevel={2}
                icon="images-outline"
                title={
                  tab === "Saved"
                    ? t("profile.weCouldntLoadYourSavedMoments")
                    : t("profile.weCouldntLoadTheseMoments")
                }
                text={t("common.checkYourConnectionAndTryAgain")}
                action={t("common.tryAgain")}
                onAction={() => void feed.refetch()}
              />
            ) : feedDisplayState.kind === "empty" ? (
              <Empty
                headingLevel={2}
                icon="images-outline"
                title={
                  tab === "Saved"
                    ? t("profile.keepALittleInspiration")
                    : own
                      ? t("profile.yourFirstMomentAwaits")
                      : t("profile.moreMomentsToCome")
                }
                text={
                  tab === "Saved"
                    ? t("profile.tapTheBookmarkOnAMoment")
                    : t("profile.aPhotoAThoughtASmall")
                }
                action={
                  own && tab !== "Saved" ? t("common.shareAMoment") : undefined
                }
                onAction={() => router.push("/create")}
              />
            ) : (
              <>
                {posts.map((post) => (
                  <PostCard key={post.id} post={post} />
                ))}
                {feedDisplayState.showRetainedError ? (
                  <View style={{ gap: 8, marginTop: 14 }}>
                    <StatusMessage
                      testID="profile-feed-retained-error"
                      tone="error"
                      message={
                        feedDisplayState.retryMode === "next"
                          ? t("profile.weCouldntLoadMoreMomentsYour")
                          : t("profile.weCouldntRefreshTheseMomentsYour")
                      }
                    />
                    <Button
                      title={
                        feedDisplayState.retryMode === "next"
                          ? t("profile.tryLoadingMore")
                          : t("common.refreshMoments")
                      }
                      secondary
                      loading={
                        feedDisplayState.retryMode === "next"
                          ? feed.isFetchingNextPage
                          : feed.isRefetching
                      }
                      onPress={() => {
                        if (feedDisplayState.retryMode === "next") {
                          void feed.fetchNextPage();
                          return;
                        }
                        void feed.refetch();
                      }}
                      style={{ alignSelf: "flex-start" }}
                    />
                  </View>
                ) : feed.hasNextPage ? (
                  <Button
                    title={t("profile.loadMoreMoments")}
                    secondary
                    loading={feed.isFetchingNextPage}
                    onPress={() => void feed.fetchNextPage()}
                    style={{ alignSelf: "center", marginVertical: 14 }}
                  />
                ) : (
                  <View
                    testID="profile-feed-end"
                    accessible
                    accessibilityLabel={t(
                      tab === "Saved"
                        ? "profile.savedMomentsLoadedEndOfList"
                        : "profile.momentsLoadedEndOfList",
                      { count: posts.length },
                    )}
                    style={{ alignItems: "center", paddingVertical: 14 }}
                  >
                    <T style={{ color: C.secondary, fontSize: 12 }}>
                      {t(
                        tab === "Saved"
                          ? "profile.savedMomentsAllLoaded"
                          : "profile.momentsAllLoaded",
                        { count: posts.length },
                      )}
                    </T>
                  </View>
                )}
              </>
            )}
          </PostSearch>
        </>
      )}
    </AppShell>
  );
}

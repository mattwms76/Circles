import { controlAccessibilityProps } from "../lib/control-accessibility";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Alert,
  Platform,
  Pressable,
  StyleSheet,
  TextInput,
  View,
  type ViewStyle,
} from "react-native";
import { TYPE, SPACE } from "../lib/ui-scales";
import { trpc } from "@/lib/trpc";
import { PostCard } from "@/components/post-card";
import {
  MODERATION_NOTE_MAX,
  MODERATION_PAGE_DEFAULT,
  moderationTextLength,
  type ModerationCase,
  type ModerationDecision,
  type ModerationFilter,
  type ModerationAction,
  type ModerationAppeal,
} from "@/shared/moderation";
import {
  boundModerationNote,
  isConfirmedModerationAuthorityLoss,
  isCurrentModerationScope,
  moderationDecisionLabel,
  moderationScopeKey,
  resolveModerationDetailUiState,
  resolveModerationPagesUiState,
  serializeModerationNote,
  validateModerationNote,
} from "@/lib/moderation-ui";
import {
  canReleaseModerationAuthorityLatch,
  createModerationAuthorityLatch,
  type ModerationAuthorityLatch,
} from "@/lib/a26-moderation-authority";
import {
  invalidateModerationViews,
  invalidatePostFeeds,
} from "@/lib/source-query-invalidation";
import { StatusMessage } from "@/components/status-message";
import {
  Heading,
  ago,
  Button,
  C,
  Empty,
  Icon,
  Loading,
  s,
  T,
} from "./circles-ui";

/** Exact grouping follows the runtime locale; counts are never abbreviated. */
export function formatModerationReportCount(
  count: number,
  locale?: string,
): string {
  return new Intl.NumberFormat(locale).format(count);
}

/** Measure each action container, including the more deeply padded confirmation. */
export function moderationDecisionLayout(availableWidth: number): {
  direction: "column" | "row";
  button: ViewStyle;
} {
  return availableWidth < 430
    ? { direction: "column", button: { width: "100%" } }
    : { direction: "row", button: { flex: 1 } };
}

type ResolutionStatus = {
  message: string;
  tone: "info" | "success" | "error";
};

function isModerationConflict(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const data = (error as { data?: unknown }).data;
  return (
    !!data &&
    typeof data === "object" &&
    (data as { code?: unknown }).code === "CONFLICT"
  );
}

function CaseRow({
  item,
  disabled,
  onOpen,
}: {
  item: ModerationCase;
  disabled: boolean;
  onOpen: () => void;
}) {
  const isFinal = item.status !== "open";
  const statusLabel = isFinal
    ? item.status === "kept"
      ? "Kept — final"
      : "Removed — final"
    : "Open";

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Open report case ${item.id}`}
      accessibilityHint="Opens the current report details and review history."
      {...controlAccessibilityProps({ disabled })}
      disabled={disabled}
      onPress={onOpen}
      style={({ pressed }) => [
        s.card,
        styles.caseRow,
        disabled && styles.disabled,
        pressed && !disabled && styles.pressed,
      ]}
    >
      <View style={styles.caseIcon} accessible={false}>
        <Icon
          name={isFinal ? "checkmark-circle-outline" : "flag-outline"}
          size={21}
          color={isFinal ? C.green : C.coral}
        />
      </View>
      <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
        <T style={styles.caseTitle}>
          {formatModerationReportCount(item.reportCount)}{" "}
          {item.reportCount === 1 ? "report" : "reports"}
        </T>
        <T style={styles.caseDetail}>
          Last reported {ago(item.lastReportedAt)} · {statusLabel}
        </T>
      </View>
      <Icon name="chevron-forward" size={19} color={C.muted} />
    </Pressable>
  );
}

function AppealSection({
  circleId,
  viewerId,
  caseId,
  appeal,
  selfReview,
  onDecided,
}: {
  circleId: number;
  viewerId: number;
  caseId: number;
  appeal: ModerationAppeal;
  selfReview: boolean;
  onDecided: () => void;
}) {
  const [note, setNote] = useState("");
  const [pending, setPending] = useState<"uphold" | "overturn" | null>(null);
  const [failed, setFailed] = useState(false);
  const decide = trpc.moderation.decideAppeal.useMutation();
  const decideNow = (decision: "uphold" | "overturn") => {
    setPending(decision);
    setFailed(false);
    decide.mutate(
      { circleId, viewerScope: viewerId, caseId, decision, note },
      {
        onSuccess: () => {
          setPending(null);
          onDecided();
        },
        onError: () => {
          setPending(null);
          setFailed(true);
        },
      },
    );
  };
  return (
    <View style={[s.card, styles.section]}>
      <Heading level={2} style={styles.sectionTitle}>
        Appeal
      </Heading>
      <T style={styles.muted}>
        {appeal.status === "pending"
          ? "The author appealed this removal."
          : appeal.status === "upheld"
            ? "This appeal was reviewed and the removal stands."
            : "This appeal was reviewed and the removal was overturned on the record. The deleted post itself cannot be restored."}
      </T>
      <T style={styles.historyNote}>{appeal.reason}</T>
      {appeal.decisionNote ? (
        <T style={styles.muted}>Reviewer note: {appeal.decisionNote}</T>
      ) : null}
      {appeal.status === "pending" ? (
        selfReview ? (
          <T style={styles.muted}>
            You can’t decide an appeal about your own post. Another current
            owner or moderator can review it.
          </T>
        ) : (
          <>
            <TextInput
              accessibilityLabel="Appeal decision note"
              value={note}
              onChangeText={setNote}
              editable={!pending}
              multiline
              placeholder="Optional note for the appeal record"
              placeholderTextColor={C.secondary}
              style={[styles.noteInput, pending && styles.disabled]}
            />
            <View style={styles.decisionActions}>
              <Button
                title={pending === "uphold" ? "Upholding…" : "Uphold removal"}
                accessibilityLabel="Uphold removal"
                secondary
                loading={pending === "uphold"}
                disabled={!!pending}
                onPress={() => decideNow("uphold")}
              />
              <Button
                title={pending === "overturn" ? "Overturning…" : "Overturn"}
                accessibilityLabel="Overturn removal"
                loading={pending === "overturn"}
                disabled={!!pending}
                onPress={() => decideNow("overturn")}
              />
            </View>
            {failed ? (
              <T style={styles.muted}>
                We couldn’t record that appeal decision. Please try again.
              </T>
            ) : null}
          </>
        )
      ) : null}
    </View>
  );
}

function ReviewHistory({ actions }: { actions: ModerationAction[] }) {
  if (actions.length === 0) {
    return <T style={styles.muted}>No final decision has been recorded yet.</T>;
  }

  return (
    <View style={styles.history}>
      {actions.map((action) => (
        <View key={action.id} style={styles.historyRow}>
          <View style={styles.historyIcon} accessible={false}>
            <Icon
              name={
                action.decision === "remove"
                  ? "trash-outline"
                  : "checkmark-outline"
              }
              size={16}
              color={action.decision === "remove" ? C.coral : C.green}
            />
          </View>
          <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
            <T style={styles.historyTitle}>
              {moderationDecisionLabel(action.decision)} by{" "}
              {action.reviewer?.name ?? "a former reviewer"}
            </T>
            <T style={styles.historyTime}>{ago(action.createdAt)}</T>
            {action.note ? (
              <T style={styles.historyNote}>{action.note}</T>
            ) : null}
          </View>
        </View>
      ))}
    </View>
  );
}

export function ModerationWorkspace({
  circleId,
  viewerId,
  onBack,
}: {
  circleId: number;
  viewerId: number;
  onBack: () => void;
}) {
  const scope = useMemo(
    () => ({ circleId, viewerScope: viewerId }),
    [circleId, viewerId],
  );
  const scopeKey = moderationScopeKey(scope);
  const utils = trpc.useUtils();
  const [filter, setFilter] = useState<ModerationFilter>("open");
  const [selectedCaseId, setSelectedCaseId] = useState<number | null>(null);
  const [note, setNote] = useState("");
  const [resolutionStatus, setResolutionStatus] =
    useState<ResolutionStatus | null>(null);
  const [pendingDecision, setPendingDecision] =
    useState<ModerationDecision | null>(null);
  const [webRemoveConfirmation, setWebRemoveConfirmation] = useState(false);
  const [authorityLatch, setAuthorityLatch] =
    useState<ModerationAuthorityLatch | null>(null);
  const [decisionWidth, setDecisionWidth] = useState(0);
  const [confirmationWidth, setConfirmationWidth] = useState(0);
  const decisionLayout = moderationDecisionLayout(decisionWidth);
  const confirmationLayout = moderationDecisionLayout(confirmationWidth);
  const mounted = useRef(false);
  const mountedScope = useRef(scopeKey);
  const selectedCaseRef = useRef<number | null>(selectedCaseId);
  const authorityLatchRef = useRef<ModerationAuthorityLatch | null>(null);
  const authorityEpochRef = useRef(0);

  const queryEnabled =
    Number.isSafeInteger(circleId) &&
    circleId > 0 &&
    Number.isSafeInteger(viewerId) &&
    viewerId > 0;
  const queue = trpc.moderation.list.useInfiniteQuery(
    { circleId, viewerScope: viewerId, filter, limit: MODERATION_PAGE_DEFAULT },
    {
      enabled: queryEnabled,
      getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
      refetchOnMount: "always",
      retry: false,
      staleTime: 0,
    },
  );
  const queueState = resolveModerationPagesUiState({
    pages: queue.data?.pages,
    scope,
    queryEnabled,
    isError: queue.isError,
    isFetchedAfterMount: queue.isFetchedAfterMount,
    isFetching: queue.isFetching,
  });
  const detailEnabled = queryEnabled && selectedCaseId !== null;
  const detail = trpc.moderation.detail.useQuery(
    {
      circleId,
      viewerScope: viewerId,
      caseId: selectedCaseId ?? 0,
    },
    {
      enabled: detailEnabled,
      refetchOnMount: "always",
      retry: false,
      staleTime: 0,
    },
  );
  const detailState = resolveModerationDetailUiState({
    detail: detail.data,
    scope,
    caseId: selectedCaseId ?? 0,
    queryEnabled: detailEnabled,
    isError: detail.isError,
    isFetchedAfterMount: detail.isFetchedAfterMount,
    isFetching: detail.isFetching,
  });
  const resolve = trpc.moderation.resolve.useMutation();

  const queryAuthorityLoss =
    isConfirmedModerationAuthorityLoss(queue.error) ||
    (selectedCaseId !== null &&
      isConfirmedModerationAuthorityLoss(detail.error));
  const scopedAuthorityLatch =
    authorityLatch?.scopeKey === scopeKey ? authorityLatch : null;
  const authorityLatchCanRelease =
    !queryAuthorityLoss &&
    canReleaseModerationAuthorityLatch({
      latch: scopedAuthorityLatch,
      scopeKey,
      listAuthorityAvailable: queueState.isAuthorityAvailable,
      listDataUpdatedAt: queue.dataUpdatedAt,
      detailAuthorityAvailable: detailState.isAuthorityAvailable,
      detailDataUpdatedAt: detail.dataUpdatedAt,
    });
  const activeAuthorityLatch = authorityLatchCanRelease
    ? null
    : scopedAuthorityLatch;
  // A newly received explicit denial blocks actions in this render; the effect below
  // persists it before an older cached query result can regain authority.
  const authorityLocked = queryAuthorityLoss || activeAuthorityLatch !== null;

  const latchAuthorityLoss = useCallback(() => {
    if (authorityLatchRef.current?.scopeKey === scopeKey) return;

    const nextLatch = createModerationAuthorityLatch({
      scopeKey,
      listDataUpdatedAt: queue.dataUpdatedAt,
      detailDataUpdatedAt: detail.dataUpdatedAt,
      requiresDetail: selectedCaseId !== null,
    });
    authorityEpochRef.current += 1;
    authorityLatchRef.current = nextLatch;
    setAuthorityLatch(nextLatch);
    setNote("");
    setResolutionStatus(null);
    setPendingDecision(null);
    setWebRemoveConfirmation(false);
  }, [
    detail.dataUpdatedAt,
    queue.dataUpdatedAt,
    scopeKey,
    selectedCaseId,
    setAuthorityLatch,
    setNote,
    setResolutionStatus,
    setPendingDecision,
    setWebRemoveConfirmation,
  ]);

  useEffect(() => {
    // Strict Mode setup must restore this after its development cleanup cycle.
    mounted.current = true;
    mountedScope.current = scopeKey;
    return () => {
      mounted.current = false;
    };
  }, [scopeKey]);

  useEffect(() => {
    if (authorityLatchRef.current?.scopeKey === scopeKey) return;
    authorityLatchRef.current = null;
  }, [scopeKey]);

  useEffect(() => {
    if (queryAuthorityLoss) latchAuthorityLoss();
  }, [latchAuthorityLoss, queryAuthorityLoss]);

  useEffect(() => {
    if (authorityLatchCanRelease) {
      authorityLatchRef.current = null;
    }
  }, [authorityLatchCanRelease]);

  const isCurrentCase = useCallback(
    (
      capturedScope: string,
      caseId: number,
      capturedAuthorityEpoch = authorityEpochRef.current,
    ) => {
      return (
        capturedAuthorityEpoch === authorityEpochRef.current &&
        isCurrentModerationScope(
          capturedScope,
          mountedScope.current,
          mounted.current,
        ) &&
        selectedCaseRef.current === caseId
      );
    },
    [],
  );

  const selectFilter = useCallback(
    (nextFilter: ModerationFilter) => {
      if (authorityLocked || pendingDecision) return;
      selectedCaseRef.current = null;
      setFilter(nextFilter);
      setSelectedCaseId(null);
      setNote("");
      setResolutionStatus(null);
      setWebRemoveConfirmation(false);
    },
    [
      authorityLocked,
      pendingDecision,
      setFilter,
      setSelectedCaseId,
      setNote,
      setResolutionStatus,
      setWebRemoveConfirmation,
    ],
  );

  const selectCase = useCallback(
    (caseId: number) => {
      if (
        authorityLocked ||
        !queueState.isAuthorityAvailable ||
        pendingDecision
      ) {
        return;
      }
      selectedCaseRef.current = caseId;
      setSelectedCaseId(caseId);
      setNote("");
      setResolutionStatus(null);
      setWebRemoveConfirmation(false);
    },
    [
      authorityLocked,
      pendingDecision,
      queueState.isAuthorityAvailable,
      setSelectedCaseId,
      setNote,
      setResolutionStatus,
      setWebRemoveConfirmation,
    ],
  );

  const closeDetail = useCallback(() => {
    if (pendingDecision) return;
    selectedCaseRef.current = null;
    setSelectedCaseId(null);
    setNote("");
    setResolutionStatus(null);
    setWebRemoveConfirmation(false);
  }, [
    pendingDecision,
    setSelectedCaseId,
    setNote,
    setResolutionStatus,
    setWebRemoveConfirmation,
  ]);

  const updateNote = useCallback(
    (value: string) => {
      if (authorityLocked) return;
      setNote(boundModerationNote(value));
      setResolutionStatus(null);
    },
    [authorityLocked, setNote, setResolutionStatus],
  );

  const refreshCurrentAuthority = useCallback(async () => {
    await queue.refetch();
    if (selectedCaseId !== null) await detail.refetch();
  }, [detail, queue, selectedCaseId]);

  const refreshResolvedCase = useCallback(
    async (
      capturedScope: string,
      caseId: number,
      capturedAuthorityEpoch: number,
    ): Promise<boolean> => {
      if (!isCurrentCase(capturedScope, caseId, capturedAuthorityEpoch)) {
        return false;
      }
      await invalidateModerationViews(utils);
      if (!isCurrentCase(capturedScope, caseId, capturedAuthorityEpoch)) {
        return false;
      }

      // The case views must be freshly scoped before pendingDecision can release controls.
      const [detailResult, queueResult] = await Promise.all([
        detail.refetch(),
        queue.refetch(),
      ]);
      if (
        isConfirmedModerationAuthorityLoss(detailResult.error) ||
        isConfirmedModerationAuthorityLoss(queueResult.error)
      ) {
        latchAuthorityLoss();
        return false;
      }
      if (!isCurrentCase(capturedScope, caseId, capturedAuthorityEpoch)) {
        return false;
      }

      // A resolution can remove the current post. Refresh every active feed source as well.
      await invalidatePostFeeds(utils);
      return isCurrentCase(capturedScope, caseId, capturedAuthorityEpoch);
    },
    [detail, isCurrentCase, latchAuthorityLoss, queue, utils],
  );

  const submitResolution = useCallback(
    (decision: ModerationDecision) => {
      const caseId = selectedCaseId;
      const item = detailState.detail?.item;
      if (
        !caseId ||
        !item ||
        authorityLocked ||
        !detailState.isAuthorityAvailable ||
        !item.canResolve ||
        pendingDecision ||
        !isCurrentCase(scopeKey, caseId)
      ) {
        return;
      }

      const validationError = validateModerationNote(note);
      if (validationError) {
        setResolutionStatus({ message: validationError, tone: "error" });
        return;
      }

      const capturedScope = scopeKey;
      const capturedAuthorityEpoch = authorityEpochRef.current;
      const submittedNote = serializeModerationNote(note);
      setPendingDecision(decision);
      setResolutionStatus({
        message:
          decision === "keep"
            ? "Recording Keep decision…"
            : "Recording Remove decision…",
        tone: "info",
      });
      setWebRemoveConfirmation(false);

      void (async () => {
        try {
          await resolve.mutateAsync({
            circleId,
            viewerScope: viewerId,
            caseId,
            decision,
            note: submittedNote,
          });
          if (!isCurrentCase(capturedScope, caseId, capturedAuthorityEpoch)) {
            return;
          }

          // A scope-guarded fresh detail response, not a stale mutation completion, becomes the UI authority.
          setNote("");
          const isFreshResolvedCase = await refreshResolvedCase(
            capturedScope,
            caseId,
            capturedAuthorityEpoch,
          );
          if (!isFreshResolvedCase) return;
          setResolutionStatus({
            message:
              decision === "keep"
                ? "Keep decision recorded."
                : "Remove decision recorded.",
            tone: "success",
          });
        } catch (caught) {
          if (!isCurrentCase(capturedScope, caseId, capturedAuthorityEpoch))
            return;
          if (isModerationConflict(caught)) {
            // A competing final decision is authoritative only after fresh matching detail and
            // queue reads. Keep the author’s note: conflict itself is not an authority loss.
            try {
              await refreshResolvedCase(
                capturedScope,
                caseId,
                capturedAuthorityEpoch,
              );
            } catch {
              // The original conflict remains useful feedback if a recovery read also fails.
            }
            if (!isCurrentCase(capturedScope, caseId, capturedAuthorityEpoch)) {
              return;
            }
          }
          if (isConfirmedModerationAuthorityLoss(caught)) {
            latchAuthorityLoss();
            return;
          }
          const failureMessage =
            "We couldn’t record that decision. Please try again.";
          setResolutionStatus({ message: failureMessage, tone: "error" });
          // A recoverable error intentionally leaves the user-authored note in place.
        } finally {
          if (isCurrentCase(capturedScope, caseId, capturedAuthorityEpoch)) {
            setPendingDecision(null);
          }
        }
      })();
    },
    [
      circleId,
      detailState.detail?.item,
      detailState.isAuthorityAvailable,
      authorityLocked,
      isCurrentCase,
      latchAuthorityLoss,
      note,
      pendingDecision,
      refreshResolvedCase,
      resolve,
      scopeKey,
      selectedCaseId,
      setNote,
      setResolutionStatus,
      setPendingDecision,
      setWebRemoveConfirmation,
      viewerId,
    ],
  );

  const requestRemoval = useCallback(() => {
    const caseId = selectedCaseId;
    if (
      !caseId ||
      authorityLocked ||
      !detailState.isAuthorityAvailable ||
      !detailState.detail?.item.canResolve ||
      pendingDecision ||
      !isCurrentCase(scopeKey, caseId)
    ) {
      return;
    }

    if (Platform.OS === "web") {
      setWebRemoveConfirmation(true);
      return;
    }

    Alert.alert(
      "Remove this moment?",
      "This records a final Remove decision and removes the current moment from the circle. It does not confirm provider-object erasure.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Remove",
          style: "destructive",
          onPress: () => submitResolution("remove"),
        },
      ],
    );
  }, [
    detailState.detail?.item.canResolve,
    detailState.isAuthorityAvailable,
    authorityLocked,
    isCurrentCase,
    pendingDecision,
    scopeKey,
    selectedCaseId,
    setWebRemoveConfirmation,
    submitResolution,
  ]);

  const selected = authorityLocked ? undefined : detailState.detail;
  const item = selected?.item;
  const isFinal = item?.status !== "open";
  const blockedBySelf = item?.blockedReason === "self_review";
  const controlsDisabled =
    authorityLocked ||
    !detailState.isAuthorityAvailable ||
    !item?.canResolve ||
    !!pendingDecision ||
    (webRemoveConfirmation && !authorityLocked);

  return (
    <View style={styles.screen}>
      <View style={styles.screenHeader}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Back to circle"
          onPress={onBack}
          style={({ pressed }) => [
            styles.backButton,
            pressed && styles.pressed,
          ]}
        >
          <Icon name="arrow-back" size={18} color={C.green} />
          <T style={styles.backText}>Back to circle</T>
        </Pressable>
        {selectedCaseId !== null ? <T variant="eyebrow">CIRCLE CARE</T> : null}
      </View>

      {authorityLocked ? (
        <View accessibilityRole="alert" style={styles.authorityNotice}>
          <T style={styles.authorityNoticeTitle}>
            Your moderation access needs confirmation.
          </T>
          <T style={styles.muted}>
            Your reviewer note was cleared. Refresh your current permissions
            before taking another action.
          </T>
          <Button
            title="Refresh permissions"
            secondary
            onPress={() => void refreshCurrentAuthority()}
            style={{ alignSelf: "flex-start" }}
          />
        </View>
      ) : null}

      {selectedCaseId !== null ? (
        <View style={{ gap: 16 }}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Back to Reports queue"
            {...controlAccessibilityProps({ disabled: !!pendingDecision })}
            disabled={!!pendingDecision}
            onPress={closeDetail}
            style={({ pressed }) => [
              styles.queueBack,
              pressed && !pendingDecision && styles.pressed,
              !!pendingDecision && styles.disabled,
            ]}
          >
            <Icon name="chevron-back" size={18} color={C.green} />
            <T style={styles.backText}>Reports queue</T>
          </Pressable>

          {detailState.isLoading && !authorityLocked ? (
            <Loading />
          ) : authorityLocked ? (
            <Empty
              icon="shield-outline"
              title="Your moderation access changed."
              text="Refresh your current permissions before viewing or reviewing this report."
              action="Refresh permissions"
              onAction={() => void refreshCurrentAuthority()}
            />
          ) : detailState.isError || !selected || !item ? (
            <Empty
              icon="shield-outline"
              title="We couldn’t load this report."
              text="Reports are available only to current owners and moderators of this circle."
              action="Try again"
              onAction={() => void refreshCurrentAuthority()}
            />
          ) : (
            <>
              <View style={{ gap: 6 }}>
                <T style={s.eyebrow}>REPORT CASE</T>
                <Heading style={s.title}>Review reports</Heading>
                <T style={styles.headingCopy}>
                  {formatModerationReportCount(item.reportCount)}{" "}
                  {item.reportCount === 1 ? "report" : "reports"} · last
                  reported {ago(item.lastReportedAt)}
                </T>
                <StatusMessage
                  message={resolutionStatus?.message}
                  tone={resolutionStatus?.tone}
                  testID="moderation-resolution-status"
                  style={styles.statusMessage}
                />
              </View>

              <View style={[s.card, styles.section]}>
                <Heading level={2} style={styles.sectionTitle}>
                  Current moment
                </Heading>
                {selected.post ? (
                  <>
                    <T
                      accessibilityLabel={`Reported moment by ${selected.post.author.name}`}
                      style={styles.reportedAuthor}
                    >
                      Reported moment by {selected.post.author.name}
                    </T>
                    <PostCard post={selected.post} embedded />
                  </>
                ) : (
                  <View style={styles.unavailableTarget}>
                    <Icon
                      name="alert-circle-outline"
                      size={22}
                      color={C.muted}
                    />
                    <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
                      <T style={styles.unavailableTitle}>
                        This moment is unavailable.
                      </T>
                      <T style={styles.muted}>
                        You can still record a final Keep or Remove decision for
                        this case.
                      </T>
                    </View>
                  </View>
                )}
              </View>

              <View style={[s.card, styles.section]}>
                <Heading level={2} style={styles.sectionTitle}>
                  Why people reported this
                </Heading>
                {selected.reasons.length ? (
                  <View style={{ gap: 8 }}>
                    {selected.reasons.map((reason) => (
                      <View key={reason.reason} style={styles.reasonRow}>
                        <T style={styles.reasonText}>{reason.reason}</T>
                        <T style={styles.reasonCount}>
                          {formatModerationReportCount(reason.count)}{" "}
                          {reason.count === 1 ? "report" : "reports"}
                        </T>
                      </View>
                    ))}
                  </View>
                ) : (
                  <T style={styles.muted}>No report reasons are available.</T>
                )}
              </View>

              <View style={[s.card, styles.section]}>
                <Heading level={2} style={styles.sectionTitle}>
                  Decision
                </Heading>
                {isFinal ? (
                  <View style={styles.finalNotice}>
                    <Icon
                      name="lock-closed-outline"
                      size={19}
                      color={C.green}
                    />
                    <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
                      <T style={styles.finalTitle}>
                        {item.status === "kept"
                          ? "Kept — final"
                          : "Removed — final"}
                      </T>
                      <T style={styles.muted}>
                        Final cases are read-only and later reports do not
                        reopen them automatically.
                      </T>
                    </View>
                  </View>
                ) : blockedBySelf ? (
                  <View style={styles.blockedNotice}>
                    <Icon name="person-outline" size={20} color="#B44335" />
                    <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
                      <T style={styles.blockedTitle}>
                        You can’t review your own moment.
                      </T>
                      <T style={styles.muted}>
                        Another current owner or moderator can review this
                        report. It will remain open until then.
                      </T>
                    </View>
                  </View>
                ) : (
                  <>
                    <T style={styles.muted}>
                      Add an optional private reviewer note. It is limited to{" "}
                      {MODERATION_NOTE_MAX} characters.
                    </T>
                    <TextInput
                      accessibilityLabel="Resolution note"
                      accessibilityHint="Optional note for the circle’s reviewer history."
                      value={note}
                      onChangeText={updateNote}
                      editable={!controlsDisabled}
                      multiline
                      placeholder="Optional note for the review history"
                      placeholderTextColor={C.secondary}
                      style={[
                        styles.noteInput,
                        controlsDisabled && styles.disabled,
                      ]}
                    />
                    <T style={styles.noteCount}>
                      {moderationTextLength(note)}/{MODERATION_NOTE_MAX}
                    </T>
                    <View
                      onLayout={(event) =>
                        setDecisionWidth(event.nativeEvent.layout.width)
                      }
                      style={[
                        styles.decisionActions,
                        { flexDirection: decisionLayout.direction },
                      ]}
                    >
                      <Button
                        title={
                          pendingDecision === "keep"
                            ? "Keeping…"
                            : "Keep moment"
                        }
                        accessibilityLabel="Keep moment"
                        secondary
                        loading={pendingDecision === "keep"}
                        disabled={controlsDisabled}
                        icon="checkmark-outline"
                        onPress={() => submitResolution("keep")}
                        style={decisionLayout.button}
                      />
                      <Button
                        title={
                          pendingDecision === "remove"
                            ? "Removing…"
                            : "Remove moment"
                        }
                        accessibilityLabel="Remove moment"
                        loading={pendingDecision === "remove"}
                        disabled={controlsDisabled}
                        icon="trash-outline"
                        onPress={requestRemoval}
                        style={decisionLayout.button}
                      />
                    </View>
                    {webRemoveConfirmation ? (
                      <View
                        accessibilityRole="alert"
                        accessibilityLabel="Confirm removal"
                        style={styles.webConfirmation}
                      >
                        <T style={styles.confirmationTitle}>
                          Remove this moment?
                        </T>
                        <T style={styles.muted}>
                          This records a final Remove decision and removes the
                          current moment from the circle. It does not confirm
                          provider-object erasure.
                        </T>
                        <View
                          onLayout={(event) =>
                            setConfirmationWidth(event.nativeEvent.layout.width)
                          }
                          style={[
                            styles.decisionActions,
                            { flexDirection: confirmationLayout.direction },
                          ]}
                        >
                          <Button
                            title="Cancel"
                            secondary
                            onPress={() => setWebRemoveConfirmation(false)}
                            style={confirmationLayout.button}
                          />
                          <Button
                            title="Confirm Remove"
                            icon="trash-outline"
                            onPress={() => submitResolution("remove")}
                            style={confirmationLayout.button}
                          />
                        </View>
                      </View>
                    ) : null}
                  </>
                )}
              </View>

              <View style={[s.card, styles.section]}>
                <Heading level={2} style={styles.sectionTitle}>
                  Review history
                </Heading>
                {selected.appeal ? (
                  <AppealSection
                    circleId={circleId}
                    viewerId={viewerId}
                    caseId={selected.item.id}
                    appeal={selected.appeal}
                    selfReview={selected.item.blockedReason === "self_review"}
                    onDecided={() => void detail.refetch()}
                  />
                ) : null}
                <ReviewHistory actions={selected.history} />
              </View>
            </>
          )}
        </View>
      ) : (
        <View style={{ gap: 16 }}>
          <View style={{ gap: 6 }}>
            <T style={s.eyebrow}>CIRCLE CARE</T>
            <Heading style={s.title}>Reports</Heading>
            <T style={styles.headingCopy}>
              Review reported moments for this circle. Reporter identities are
              never shown here.
            </T>
          </View>
          <View accessibilityRole="tablist" style={styles.filters}>
            {(["open", "resolved"] as const).map((nextFilter) => {
              const selectedFilter = filter === nextFilter;
              const label = nextFilter === "open" ? "Open" : "Resolved";
              return (
                <Pressable
                  key={nextFilter}
                  accessibilityRole="tab"
                  accessibilityLabel={`Show ${label.toLowerCase()} reports`}
                  {...controlAccessibilityProps(
                    {
                      selected: selectedFilter,
                      disabled: authorityLocked || !!pendingDecision,
                    },
                    "tab",
                  )}
                  disabled={authorityLocked || !!pendingDecision}
                  onPress={() => selectFilter(nextFilter)}
                  style={({ pressed }) => [
                    styles.filter,
                    selectedFilter && styles.filterSelected,
                    pressed &&
                      !authorityLocked &&
                      !pendingDecision &&
                      styles.pressed,
                    (authorityLocked || !!pendingDecision) && styles.disabled,
                  ]}
                >
                  <T
                    style={[
                      styles.filterText,
                      selectedFilter && styles.filterTextSelected,
                    ]}
                  >
                    {label}
                  </T>
                </Pressable>
              );
            })}
          </View>

          {queueState.isLoading && !authorityLocked ? (
            <Loading />
          ) : authorityLocked ? (
            <Empty
              headingLevel={2}
              icon="shield-outline"
              title="Your moderation access changed."
              text="Refresh your current permissions before viewing or acting on these reports."
              action="Refresh permissions"
              onAction={() => void refreshCurrentAuthority()}
            />
          ) : queueState.isError ? (
            <Empty
              headingLevel={2}
              icon="shield-outline"
              title="We couldn’t load Reports."
              text="Reports are available only to current owners and moderators of this circle."
              action="Try again"
              onAction={() => void refreshCurrentAuthority()}
            />
          ) : queueState.items.length === 0 ? (
            <Empty
              headingLevel={2}
              icon="flag-outline"
              title={
                filter === "open" ? "No open reports." : "No resolved reports."
              }
              text={
                filter === "open"
                  ? "When this circle has a report to review, it will appear here."
                  : "Final Keep and Remove decisions will appear here."
              }
            />
          ) : (
            <View style={{ gap: 10 }}>
              {queueState.items.map((caseItem) => (
                <CaseRow
                  key={caseItem.id}
                  item={caseItem}
                  disabled={
                    authorityLocked ||
                    !queueState.isAuthorityAvailable ||
                    !!pendingDecision
                  }
                  onOpen={() => selectCase(caseItem.id)}
                />
              ))}
              {queueState.pages.at(-1)?.nextCursor ? (
                <Button
                  title="Show more reports"
                  secondary
                  loading={queue.isFetchingNextPage}
                  disabled={
                    authorityLocked ||
                    !queueState.isAuthorityAvailable ||
                    !!pendingDecision ||
                    queue.isFetchingNextPage
                  }
                  onPress={() => void queue.fetchNextPage()}
                  style={{ alignSelf: "center", marginTop: 4 }}
                />
              ) : (
                <T style={styles.endCopy}>
                  You’ve reached the end of these reports.
                </T>
              )}
            </View>
          )}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { gap: 18 },
  screenHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  backButton: {
    minHeight: 44,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  queueBack: {
    minHeight: 44,
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  backText: { color: C.action, fontSize: 13, fontWeight: "700" },
  headingCopy: { color: C.muted, fontSize: 14, lineHeight: 21 },
  statusMessage: { fontSize: 13, lineHeight: 19 },
  authorityNotice: {
    gap: 8,
    padding: 14,
    borderWidth: 1,
    borderColor: "#E2B7AD",
    borderRadius: 12,
    backgroundColor: "#FFF8F5",
  },
  authorityNoticeTitle: { ...TYPE.bodyStrong, color: "#8A3428" },
  filters: { flexDirection: "row", gap: 8 },
  filter: {
    minHeight: 44,
    minWidth: 92,
    paddingHorizontal: 14,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 22,
    borderWidth: 1,
    borderColor: C.controlBorder,
    backgroundColor: C.paper,
  },
  filterSelected: { backgroundColor: C.ink, borderColor: C.ink },
  filterText: { color: C.muted, fontSize: 13, fontWeight: "700" },
  filterTextSelected: { color: C.onInk },
  caseRow: {
    minHeight: 82,
    paddingHorizontal: 15,
    paddingVertical: 13,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  caseIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: C.soft,
    flexShrink: 0,
  },
  caseTitle: { fontSize: 15, lineHeight: 21, fontWeight: "700" },
  caseDetail: { color: C.muted, fontSize: 12, lineHeight: 18 },
  section: { padding: SPACE[16], gap: SPACE[12] },
  sectionTitle: { fontSize: 17, lineHeight: 23, fontWeight: "700" },
  reportedAuthor: {
    color: C.secondary,
    fontSize: 14,
    lineHeight: 20,
    fontWeight: "700",
  },
  unavailableTarget: {
    padding: 14,
    borderRadius: 12,
    backgroundColor: "#F4F4F0",
    flexDirection: "row",
    alignItems: "center",
    gap: 11,
  },
  unavailableTitle: { fontSize: 14, lineHeight: 20, fontWeight: "700" },
  muted: { color: C.muted, fontSize: 13, lineHeight: 20 },
  reasonRow: {
    minHeight: 44,
    paddingVertical: SPACE[8],
    paddingHorizontal: SPACE[10],
    borderRadius: 10,
    backgroundColor: C.bg,
    flexDirection: "column",
    alignItems: "flex-start",
    gap: SPACE[4],
  },
  reasonText: { ...TYPE.body, minWidth: 0, width: "100%" },
  reasonCount: {
    ...TYPE.meta,
    color: C.secondary,
    fontWeight: "700",
  },
  finalNotice: {
    padding: 12,
    borderRadius: 12,
    backgroundColor: C.sage,
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
  },
  finalTitle: {
    color: C.secondary,
    fontSize: 14,
    lineHeight: 20,
    fontWeight: "700",
  },
  blockedNotice: {
    padding: 12,
    borderRadius: 12,
    backgroundColor: C.soft,
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
  },
  blockedTitle: {
    ...TYPE.bodyStrong,
    color: "#8A3428",
  },
  noteInput: {
    minHeight: 112,
    borderWidth: 1,
    borderColor: C.controlBorder,
    borderRadius: 12,
    backgroundColor: C.bg,
    color: C.ink,
    fontSize: 15,
    lineHeight: 22,
    padding: 13,
    textAlignVertical: "top",
  },
  noteCount: {
    color: C.muted,
    fontSize: 12,
    lineHeight: 18,
    textAlign: "right",
  },
  decisionActions: { alignItems: "stretch", gap: SPACE[10] },
  webConfirmation: {
    gap: SPACE[10],
    padding: SPACE[14],
    borderWidth: 1,
    borderColor: "#E2B7AD",
    borderRadius: 12,
    backgroundColor: "#FFF8F5",
  },
  confirmationTitle: { fontSize: 15, lineHeight: 21, fontWeight: "700" },
  history: { gap: 12 },
  historyRow: { flexDirection: "row", alignItems: "flex-start", gap: 10 },
  historyIcon: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: C.sage,
    flexShrink: 0,
  },
  historyTitle: { fontSize: 13, lineHeight: 19, fontWeight: "700" },
  historyTime: { color: C.muted, fontSize: 12, lineHeight: 18 },
  historyNote: { color: C.muted, fontSize: 13, lineHeight: 19, marginTop: 2 },
  endCopy: {
    paddingVertical: 14,
    color: C.muted,
    textAlign: "center",
    fontSize: 12,
  },
  disabled: { opacity: 0.56 },
  pressed: { opacity: 0.7 },
});

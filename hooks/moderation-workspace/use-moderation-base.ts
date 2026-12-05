import { useMemo, useRef, useState } from "react";
import { trpc } from "@/lib/trpc";
import {
  type ModerationDecision,
  type ModerationFilter,
} from "@/shared/moderation";
import { moderationScopeKey } from "@/lib/moderation-ui";
import { type ModerationAuthorityLatch } from "@/lib/moderation-authority";
import { ResolutionStatus } from "../../components/moderation-workspace-parts";
import { moderationDecisionLayout } from "./shared";
import type { ModerationWorkspaceProps } from "./shared";

export function useModerationBase(props: ModerationWorkspaceProps) {
  const { circleId, viewerId, onBack, initialCaseId = null } = props;
  const scope = useMemo(
    () => ({ circleId, viewerScope: viewerId }),
    [circleId, viewerId],
  );
  const scopeKey = moderationScopeKey(scope);
  const utils = trpc.useUtils();
  const [filter, setFilter] = useState<ModerationFilter>(
    initialCaseId ? "pending_appeals" : "open",
  );
  const [selectedCaseId, setSelectedCaseId] = useState<number | null>(
    initialCaseId,
  );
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

  return {
    authorityEpochRef,
    authorityLatch,
    authorityLatchRef,
    circleId,
    confirmationLayout,
    decisionLayout,
    filter,
    mounted,
    mountedScope,
    note,
    onBack,
    pendingDecision,
    resolutionStatus,
    scope,
    scopeKey,
    selectedCaseId,
    selectedCaseRef,
    setAuthorityLatch,
    setConfirmationWidth,
    setDecisionWidth,
    setFilter,
    setNote,
    setPendingDecision,
    setResolutionStatus,
    setSelectedCaseId,
    setWebRemoveConfirmation,
    utils,
    viewerId,
    webRemoveConfirmation,
  };
}

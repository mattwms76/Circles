import { useEffect, useRef, useState } from "react";
import { useWindowDimensions } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useCircles } from "@/hooks/circles-context";
import {
  batch3AccountResourceScope,
  createBatch3AccountResourceSingleFlight,
  isCurrentBatch3AccountResourceOperation,
  type Batch3AccountResourceOperation,
} from "@/lib/batch3-account-resource-scope";
import {
  createCircleManageActionSingleFlight,
  type CircleManagePendingAction,
} from "@/lib/circle-layout";
import { type D28013ManagePostDisclosure } from "@/lib/manage-post-disclosure";
import { parsePositiveSafeId } from "@/lib/feed-ui-helpers";
import { createA26CircleChatSingleFlight } from "../../lib/circle-ui";
import { MembershipError, CircleManageOutcome } from "./shared";

export function useCircleBase() {
  const { id } = useLocalSearchParams<{ id?: string | string[] }>();
  const routeCircleId = parsePositiveSafeId(id);
  const circleId = routeCircleId ?? 0;
  const router = useRouter();
  const { width } = useWindowDimensions();
  const narrowActions = width < 390;
  const compactIntro = width <= 390;
  const phone = width < 600;
  const coverAspectRatio = phone ? 2 : 3;
  const [descriptionExpanded, setDescriptionExpanded] = useState(false);
  const { user, requireAuth, notify } = useCircles();
  const circleActionScope = batch3AccountResourceScope(
    user?.id,
    `circle:${circleId}`,
  );
  const mountedMembershipScope = useRef<Batch3AccountResourceOperation | null>(
    null,
  );
  const membershipGeneration = useRef(0);
  const membershipFlight = useRef(createBatch3AccountResourceSingleFlight());
  const chatFlight = useRef(createA26CircleChatSingleFlight());
  const manageActionFlight = useRef(createCircleManageActionSingleFlight());
  const [pendingMembershipScope, setPendingMembershipScope] = useState<
    string | null
  >(null);
  const [pendingChatScope, setPendingChatScope] = useState<string | null>(null);
  const [pendingManageActions, setPendingManageActions] = useState<
    CircleManagePendingAction[]
  >([]);
  const [expandedManagePostDisclosure, setExpandedManagePostDisclosure] =
    useState<D28013ManagePostDisclosure | null>(null);
  const [membershipError, setMembershipError] =
    useState<MembershipError | null>(null);
  const [manageOutcome, setManageOutcome] =
    useState<CircleManageOutcome | null>(null);
  const [tab, setTab] = useState("Home");
  const [homeEditorScope, setHomeEditorScope] = useState<string | null>(null);
  useEffect(() => {
    if (!circleActionScope) {
      mountedMembershipScope.current = null;
      return;
    }

    const operation = {
      scope: circleActionScope,
      generation: membershipGeneration.current + 1,
    };
    membershipGeneration.current = operation.generation;
    mountedMembershipScope.current = operation;

    return () => {
      if (
        isCurrentBatch3AccountResourceOperation(
          mountedMembershipScope.current,
          operation,
        )
      ) {
        mountedMembershipScope.current = null;
      }
    };
  }, [circleActionScope]);
  const isCurrentCircleActionScope = (
    capturedScope: Batch3AccountResourceOperation,
  ) =>
    isCurrentBatch3AccountResourceOperation(
      mountedMembershipScope.current,
      capturedScope,
    );

  return {
    chatFlight,
    circleActionScope,
    circleId,
    compactIntro,
    coverAspectRatio,
    descriptionExpanded,
    expandedManagePostDisclosure,
    homeEditorScope,
    isCurrentCircleActionScope,
    manageActionFlight,
    manageOutcome,
    membershipError,
    membershipFlight,
    mountedMembershipScope,
    narrowActions,
    notify,
    pendingChatScope,
    pendingManageActions,
    pendingMembershipScope,
    phone,
    requireAuth,
    routeCircleId,
    router,
    setDescriptionExpanded,
    setExpandedManagePostDisclosure,
    setHomeEditorScope,
    setManageOutcome,
    setMembershipError,
    setPendingChatScope,
    setPendingManageActions,
    setPendingMembershipScope,
    setTab,
    tab,
    user,
  };
}

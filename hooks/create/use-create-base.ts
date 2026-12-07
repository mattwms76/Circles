import { useCreateData } from "../use-create-data";
import { DEFAULT_CIRCLE_CATEGORY } from "../../shared/circle-categories";
import { useState } from "react";
import { useConfirmBeforeLeave } from "../use-confirm-before-leave";
import { t } from "../../lib/i18n";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useCircles } from "@/hooks/circles-context";
import {
  normalizeCreateMode,
  parsePositiveSafeId,
  type CreateMode,
} from "@/lib/feed-ui-helpers";
import { resolveD28008AuthPresentation } from "../../lib/auth-presentation";

export function useCreateBase() {
  const params = useLocalSearchParams<{
    mode?: string | string[];
    circleId?: string | string[];
    intro?: string | string[];
    promptResponse?: string | string[];
  }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { user, authState, refresh, requireAuth, notify, showLogin } =
    useCircles();
  const authPresentation = resolveD28008AuthPresentation(authState, !!user);
  const authenticated = authPresentation === "authenticated" && !!user;
  const [mode, setMode] = useState<CreateMode>(() =>
    normalizeCreateMode(params.mode),
  );
  const [draftText, setDraftText] = useState("");
  const [textEdited, setTextEdited] = useState(false);
  const [name, setName] = useState("");
  const [category, setCategory] = useState<string>(DEFAULT_CIRCLE_CATEGORY);
  const [privacy, setPrivacy] = useState<"public" | "private">("public");
  const [circleId, setCircleId] = useState<number | undefined>(() =>
    parsePositiveSafeId(params.circleId),
  );
  // The Answer button opens the composer for one circle; picking another circle ends the link.
  const promptResponse =
    params.promptResponse === "1" &&
    circleId !== undefined &&
    circleId === parsePositiveSafeId(params.circleId);
  const introductionRequested =
    params.intro === "1" && mode === "post" && !!circleId;
  const {
    introductionTarget,
    circles,
    profile,
    upload,
    post,
    story,
    circle,
    live,
    platformStatus,
    publicationStatus,
    storiesStatus,
  } = useCreateData({
    authenticated,
    circleId,
    introductionRequested,
    mode,
    userId: user?.id,
  });

  const { allowLeave } = useConfirmBeforeLeave(
    authenticated && (draftText.trim().length > 0 || name.trim().length > 0),
    {
      title: t("create.discardThisDraftQuestion"),
      message: t("create.discardThisDraftNote"),
      confirmLabel: t("create.discardDraft"),
    },
  );

  return {
    allowLeave,
    authPresentation,
    authState,
    authenticated,
    category,
    circle,
    circleId,
    circles,
    draftText,
    insets,
    introductionRequested,
    introductionTarget,
    live,
    mode,
    name,
    notify,
    platformStatus,
    post,
    privacy,
    profile,
    promptResponse,
    publicationStatus,
    refresh,
    requireAuth,
    router,
    setCategory,
    setCircleId,
    setDraftText,
    setMode,
    setName,
    setPrivacy,
    setTextEdited,
    showLogin,
    storiesStatus,
    story,
    textEdited,
    upload,
    user,
  };
}

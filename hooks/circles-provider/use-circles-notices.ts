import { useCallback, useEffect } from "react";
import { rootFeedbackNoticeBottom } from "../../lib/auth-layout";
import type { StatusTone } from "@/lib/status-announcement";
import type { useCirclesState } from "./use-circles-state";

export function useCirclesNotices(
  ctx: Pick<
    ReturnType<typeof useCirclesState>,
    "insets" | "notice" | "pathname" | "setNotice" | "windowWidth"
  >,
) {
  const { insets, notice, pathname, setNotice, windowWidth } = ctx;
  const showNotice = useCallback(
    (message: string, tone: StatusTone = "info") => {
      setNotice({ message, tone });
    },
    [setNotice],
  );
  const callbackOwnsRecovery = pathname === "/oauth/callback";
  const noticeBottom = rootFeedbackNoticeBottom({
    pathname,
    windowWidth,
    insets,
  });
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), 4000);
    return () => clearTimeout(timer);
  }, [notice, setNotice]);

  return { callbackOwnsRecovery, noticeBottom, showNotice };
}

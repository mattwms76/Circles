import { useState } from "react";
import { View } from "react-native";

import { useCircles } from "@/hooks/circles-context";
import { Button, C, T } from "@/components/circles-ui";
import { SPACE } from "../lib/ui-scales";
import { useBlockedAndMutedPeopleData } from "../hooks/server/use-blocked-and-muted-people-data";
import { useSafetyActionsData } from "../hooks/server/use-safety-actions-data";
import { t } from "../lib/i18n";
import { confirmAction } from "../lib/confirm-action";

export { confirmAction };

/**
 * Block and mute for one person, offered from the "⋯" menu on their profile and in a direct
 * conversation. Block hides you from each other everywhere and stops messages, and is always
 * confirmed first; mute is silent and one-way. Both are applied by the server, which is the
 * only authority on who can see whom.
 */
export function usePersonSafety({
  targetUserId,
  targetName,
  onChanged,
}: {
  targetUserId: number;
  targetName: string;
  /** Called after a block succeeds so the screen can leave a conversation that no longer exists. */
  onChanged?: (change: "blocked" | "muted" | "unmuted") => void;
}) {
  const { user, notify } = useCircles();
  const { utils, muted, block, mute, unmute } = useSafetyActionsData({ user });
  const [busy, setBusy] = useState(false);
  const isMuted = (muted.data ?? []).some((m) => m.userId === targetUserId);
  const label = targetName || t("safety.thisPerson");

  async function onBlock() {
    if (busy) return;
    const ok = await confirmAction(
      t("safety.block", { label }),
      t("safety.youWillNotSeeEachOther"),
      t("safety.block2"),
    );
    if (!ok) return;
    setBusy(true);
    try {
      await block.mutateAsync({ userId: targetUserId });
      await utils.invalidate();
      notify(t("safety.blocked2", { label }));
      onChanged?.("blocked");
    } catch {
      notify(t("safety.couldntBlockCheckYourConnectionAnd", { label }));
    } finally {
      setBusy(false);
    }
  }

  async function onMute() {
    if (busy) return;
    setBusy(true);
    try {
      if (isMuted) {
        await unmute.mutateAsync({ userId: targetUserId });
        notify(t("safety.unmuted", { label }));
        onChanged?.("unmuted");
      } else {
        await mute.mutateAsync({ userId: targetUserId });
        notify(t("safety.mutedTheyWontBeTold", { label }));
        onChanged?.("muted");
      }
      await utils.social.mutedUsers.invalidate();
      await utils.social.feedPage.invalidate();
    } catch {
      notify(t("safety.couldntUpdateMuteForTryAgain", { label }));
    } finally {
      setBusy(false);
    }
  }

  return { label, isMuted, busy, onBlock, onMute };
}

/** People the viewer has blocked or muted, with a way to undo each. */
export function BlockedAndMutedPeople() {
  const { user, notify } = useCircles();
  const { utils, blocked, muted, unblock, unmute } =
    useBlockedAndMutedPeopleData({ user });
  const blockedItems = blocked.data ?? [];
  const mutedItems = muted.data ?? [];
  if (!blockedItems.length && !mutedItems.length) return null;

  return (
    <View style={{ gap: SPACE[12], marginTop: SPACE[20] }}>
      <T variant="eyebrow" style={{ color: C.muted }}>
        {t("safety.blockedAndMuted")}
      </T>
      {blockedItems.map((item) => (
        <View
          key={`b${item.userId}`}
          style={{ flexDirection: "row", alignItems: "center", gap: SPACE[12] }}
        >
          <T variant="body" style={{ flex: 1 }}>
            {t("safety.blocked", { name: item.name })}
          </T>
          <Button
            title={t("safety.unblock")}
            accessibilityLabel={t("safety.unblock2", { name: item.name })}
            secondary
            onPress={() =>
              void unblock
                .mutateAsync({ userId: item.userId })
                .then(() => utils.invalidate())
                .catch(() => notify(t("safety.couldntUnblockTryAgain")))
            }
          />
        </View>
      ))}
      {mutedItems.map((item) => (
        <View
          key={`m${item.userId}`}
          style={{ flexDirection: "row", alignItems: "center", gap: SPACE[12] }}
        >
          <T variant="body" style={{ flex: 1 }}>
            {t("safety.muted", { name: item.name })}
          </T>
          <Button
            title={t("safety.unmute")}
            accessibilityLabel={t("safety.unmute2", { name: item.name })}
            secondary
            onPress={() =>
              void unmute
                .mutateAsync({ userId: item.userId })
                .then(() => utils.invalidate())
                .catch(() => notify(t("safety.couldntUnmuteTryAgain")))
            }
          />
        </View>
      ))}
    </View>
  );
}

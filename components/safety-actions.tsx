import { useState } from "react";
import { Alert, Platform, View } from "react-native";
import { trpc } from "@/lib/trpc";
import { useCircles } from "@/hooks/circles-context";
import { Button, C, T } from "@/components/circles-ui";
import { SPACE } from "../lib/ui-scales";

/** Native alert on phones, window.confirm on the web preview. Resolves true when confirmed. */
export function confirmAction(
  title: string,
  message: string,
  confirmLabel: string,
): Promise<boolean> {
  if (Platform.OS === "web" && typeof window !== "undefined") {
    return Promise.resolve(window.confirm(`${title}\n\n${message}`));
  }
  return new Promise((resolve) => {
    Alert.alert(
      title,
      message,
      [
        { text: "Cancel", style: "cancel", onPress: () => resolve(false) },
        {
          text: confirmLabel,
          style: "destructive",
          onPress: () => resolve(true),
        },
      ],
      { cancelable: true, onDismiss: () => resolve(false) },
    );
  });
}

/**
 * Block and mute for one person, shown on their profile and in a direct conversation.
 * Block hides you from each other everywhere and stops messages; mute is silent and one-way.
 * Both are applied by the server, which is the only authority on who can see whom.
 */
export function SafetyActions({
  targetUserId,
  targetName,
  onChanged,
  children,
}: {
  targetUserId: number;
  targetName: string;
  /** Called after a block succeeds so the screen can leave a conversation that no longer exists. */
  onChanged?: (change: "blocked" | "muted" | "unmuted") => void;
  /** Extra actions rendered after block and mute, such as Report. */
  children?: React.ReactNode;
}) {
  const { user, notify } = useCircles();
  const utils = trpc.useUtils();
  const muted = trpc.social.mutedUsers.useQuery(undefined, {
    enabled: !!user,
  });
  const block = trpc.social.block.useMutation();
  const mute = trpc.social.mute.useMutation();
  const unmute = trpc.social.unmute.useMutation();
  const [busy, setBusy] = useState(false);
  const isMuted = (muted.data ?? []).some((m) => m.userId === targetUserId);
  const label = targetName || "this person";

  async function onBlock() {
    if (busy) return;
    const ok = await confirmAction(
      `Block ${label}?`,
      "You will not see each other anywhere in Circles, and you cannot message each other. You can unblock them later from your profile.",
      "Block",
    );
    if (!ok) return;
    setBusy(true);
    try {
      await block.mutateAsync({ userId: targetUserId });
      await utils.invalidate();
      notify(`Blocked ${label}.`);
      onChanged?.("blocked");
    } catch {
      notify(`Couldn’t block ${label}. Check your connection and try again.`);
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
        notify(`Unmuted ${label}.`);
        onChanged?.("unmuted");
      } else {
        await mute.mutateAsync({ userId: targetUserId });
        notify(`Muted ${label}. They won’t be told.`);
        onChanged?.("muted");
      }
      await utils.social.mutedUsers.invalidate();
      await utils.social.feedPage.invalidate();
    } catch {
      notify(`Couldn’t update mute for ${label}. Try again.`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <View
      accessibilityRole="toolbar"
      accessibilityLabel={`Safety actions for ${label}`}
      style={{ flexDirection: "row", flexWrap: "wrap", gap: SPACE[8] }}
    >
      <Button
        title={isMuted ? "Unmute" : "Mute"}
        accessibilityLabel={`${isMuted ? "Unmute" : "Mute"} ${label}`}
        secondary
        disabled={busy}
        onPress={() => void onMute()}
      />
      <Button
        title="Block"
        accessibilityLabel={`Block ${label}`}
        secondary
        disabled={busy}
        onPress={() => void onBlock()}
      />
      {children}
    </View>
  );
}

/** People the viewer has blocked or muted, with a way to undo each. */
export function BlockedAndMutedPeople() {
  const { user, notify } = useCircles();
  const utils = trpc.useUtils();
  const blocked = trpc.social.blockedUsers.useQuery(undefined, {
    enabled: !!user,
  });
  const muted = trpc.social.mutedUsers.useQuery(undefined, {
    enabled: !!user,
  });
  const unblock = trpc.social.unblock.useMutation();
  const unmute = trpc.social.unmute.useMutation();
  const blockedItems = blocked.data ?? [];
  const mutedItems = muted.data ?? [];
  if (!blockedItems.length && !mutedItems.length) return null;

  return (
    <View style={{ gap: SPACE[12], marginTop: SPACE[20] }}>
      <T variant="eyebrow" style={{ color: C.muted }}>
        BLOCKED AND MUTED
      </T>
      {blockedItems.map((item) => (
        <View
          key={`b${item.userId}`}
          style={{ flexDirection: "row", alignItems: "center", gap: SPACE[12] }}
        >
          <T variant="body" style={{ flex: 1 }}>
            {item.name} · blocked
          </T>
          <Button
            title="Unblock"
            accessibilityLabel={`Unblock ${item.name}`}
            secondary
            onPress={() =>
              void unblock
                .mutateAsync({ userId: item.userId })
                .then(() => utils.invalidate())
                .catch(() => notify("Couldn’t unblock. Try again."))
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
            {item.name} · muted
          </T>
          <Button
            title="Unmute"
            accessibilityLabel={`Unmute ${item.name}`}
            secondary
            onPress={() =>
              void unmute
                .mutateAsync({ userId: item.userId })
                .then(() => utils.invalidate())
                .catch(() => notify("Couldn’t unmute. Try again."))
            }
          />
        </View>
      ))}
    </View>
  );
}

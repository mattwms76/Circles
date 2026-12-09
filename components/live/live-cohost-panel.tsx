import { useEffect, useRef, useState } from "react";
import { Pressable, View } from "react-native";
import { C, T } from "@/components/circles-ui";
import { trpc } from "@/lib/trpc";
import { t } from "../../lib/i18n";

/**
 * Stage roster for one live moment: up to three co-hosts, the host's invite
 * list, and the muted-people list shared by every publisher.
 */
export function LiveCohostPanel({
  streamId,
  isHost,
  viewerId,
  onStageChanged,
}: {
  streamId: number;
  isHost: boolean;
  viewerId: number | undefined;
  /** The viewer's own seat changed, so media should join again. */
  onStageChanged?: () => void;
}) {
  const utils = trpc.useUtils();
  const roster = trpc.live.cohosts.useQuery(
    { streamId },
    { refetchInterval: 5_000 },
  );
  const candidates = trpc.live.cohostCandidates.useQuery(
    { streamId },
    { enabled: isHost },
  );
  const mine = roster.data?.people.find((person) => person.userId === viewerId);
  const publishing = isHost || mine?.status === "active";
  const muted = trpc.live.mutedViewers.useQuery(
    { streamId },
    { enabled: publishing, refetchInterval: 5_000 },
  );
  const [openInvites, setOpenInvites] = useState(false);
  const refresh = () => {
    void utils.live.cohosts.invalidate({ streamId });
    void utils.live.cohostCandidates.invalidate({ streamId });
    void utils.live.mutedViewers.invalidate({ streamId });
  };
  const invite = trpc.live.inviteCohost.useMutation({ onSuccess: refresh });
  const cancel = trpc.live.cancelCohost.useMutation({ onSuccess: refresh });
  const accept = trpc.live.acceptCohost.useMutation({
    onSuccess: () => {
      refresh();
      onStageChanged?.();
    },
  });
  const decline = trpc.live.declineCohost.useMutation({ onSuccess: refresh });
  const leave = trpc.live.leaveCohost.useMutation({
    onSuccess: () => {
      refresh();
      onStageChanged?.();
    },
  });
  const remove = trpc.live.removeCohost.useMutation({ onSuccess: refresh });
  const unmute = trpc.live.unmuteViewer.useMutation({
    onSuccess: () => {
      refresh();
      void utils.live.chat.invalidate();
    },
  });
  const previousStatus = useRef<string | undefined>(undefined);
  useEffect(() => {
    const status = mine?.status;
    if (previousStatus.current === "active" && status !== "active") {
      onStageChanged?.();
    }
    previousStatus.current = status;
  }, [mine?.status, onStageChanged]);

  const people = roster.data?.people ?? [];
  const open = roster.data?.open ?? 0;
  const cap = roster.data?.cap ?? 3;
  const active = people.filter((person) => person.status === "active");
  const invited = people.filter((person) => person.status === "invited");
  const history = people.filter(
    (person) => person.status !== "active" && person.status !== "invited",
  );
  const error =
    invite.error ??
    cancel.error ??
    accept.error ??
    decline.error ??
    leave.error ??
    remove.error;
  const p2p =
    error instanceof Error &&
    error.message.includes("available when Live is on LiveKit");

  return (
    <View style={{ gap: 8, marginTop: 12 }}>
      <T style={{ fontWeight: "700" }}>{t("live.cohostsTitle")}</T>
      <T variant="meta" style={{ color: C.secondary }}>
        {t("live.cohostsSeatCount", { open, cap })}
      </T>
      {active.map((person) => (
        <View key={person.userId} style={{ gap: 4 }}>
          <T>
            {person.name} · {t("live.cohostOnStage")}
          </T>
          <T variant="meta" style={{ color: C.secondary }}>
            {t("live.invitedBy", { name: person.invitedByName })}
          </T>
          {isHost ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => remove.mutate({ streamId, userId: person.userId })}
              style={{ minHeight: 44, justifyContent: "center" }}
            >
              <T variant="meta">{t("live.removeCohost")}</T>
            </Pressable>
          ) : null}
          {person.userId === viewerId ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => leave.mutate({ streamId })}
              style={{ minHeight: 44, justifyContent: "center" }}
            >
              <T variant="meta">{t("live.leaveCohostStage")}</T>
            </Pressable>
          ) : null}
        </View>
      ))}
      {invited.map((person) => (
        <View key={person.userId} style={{ gap: 4 }}>
          <T>
            {person.name} · {t("live.cohostInvited")}
          </T>
          {person.userId === viewerId ? (
            <View style={{ flexDirection: "row", gap: 16 }}>
              <Pressable
                accessibilityRole="button"
                onPress={() => accept.mutate({ streamId })}
                style={{ minHeight: 44, justifyContent: "center" }}
              >
                <T variant="meta" style={{ color: C.action }}>
                  {t("live.acceptCohost")}
                </T>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                onPress={() => decline.mutate({ streamId })}
                style={{ minHeight: 44, justifyContent: "center" }}
              >
                <T variant="meta">{t("live.declineCohost")}</T>
              </Pressable>
            </View>
          ) : null}
          {isHost ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => cancel.mutate({ streamId, userId: person.userId })}
              style={{ minHeight: 44, justifyContent: "center" }}
            >
              <T variant="meta">{t("live.cancelCohostInvite")}</T>
            </Pressable>
          ) : null}
        </View>
      ))}
      {isHost ? (
        <View style={{ gap: 8 }}>
          <Pressable
            accessibilityRole="button"
            onPress={() => setOpenInvites((current) => !current)}
            style={{ minHeight: 44, justifyContent: "center" }}
          >
            <T style={{ color: C.action }}>{t("live.inviteCohost")}</T>
          </Pressable>
          {openInvites
            ? (candidates.data ?? []).map((person) => (
                <Pressable
                  key={person.userId}
                  accessibilityRole="button"
                  onPress={() =>
                    invite.mutate({ streamId, userId: person.userId })
                  }
                  style={{ minHeight: 44, justifyContent: "center" }}
                >
                  <T>
                    {person.name} · @{person.handle}
                  </T>
                </Pressable>
              ))
            : null}
        </View>
      ) : null}
      {history.length ? (
        <View style={{ gap: 4 }}>
          <T variant="meta" style={{ color: C.secondary }}>
            {t("live.cohostHistory")}
          </T>
          {history.map((person) => (
            <T key={`${person.userId}-${person.leftAt}`} variant="meta">
              {person.name} · {t("live.cohostLeft")}
              {person.invitedByName
                ? ` · ${t("live.invitedBy", { name: person.invitedByName })}`
                : ""}
            </T>
          ))}
        </View>
      ) : null}
      {publishing ? (
        <View style={{ gap: 4 }}>
          <T style={{ fontWeight: "700" }}>{t("live.mutedPeople")}</T>
          {(muted.data ?? []).length === 0 ? (
            <T variant="meta" style={{ color: C.secondary }}>
              {t("live.nobodyIsMuted")}
            </T>
          ) : (
            (muted.data ?? []).map((person) => (
              <Pressable
                key={person.userId}
                accessibilityRole="button"
                onPress={() =>
                  unmute.mutate({ streamId, userId: person.userId })
                }
                style={{ minHeight: 44, justifyContent: "center" }}
              >
                <T>
                  {person.name} · {t("live.unmute")}
                </T>
              </Pressable>
            ))
          )}
        </View>
      ) : null}
      {error ? (
        <T variant="meta" style={{ color: C.coral }}>
          {p2p ? t("live.cohostsNeedLiveKit") : error.message}
        </T>
      ) : null}
    </View>
  );
}

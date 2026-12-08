import { Modal, ScrollView, View } from "react-native";
import { ScrimFill } from "../scrim-fill";
import { Button, C, T } from "@/components/circles-ui";
import { StatusMessage } from "@/components/status-message";
import { t } from "../../lib/i18n";

export function LiveEndModal({
  awaitingHostLease,
  endConfirm,
  endLiveSession,
  endModalMaxHeight,
  endPending,
  hostExitActionTitle,
  modalBottomInset,
  modalTopInset,
  ready,
  setEndConfirm,
}: {
  awaitingHostLease: boolean;
  endConfirm: boolean;
  endLiveSession: () => void;
  endModalMaxHeight: number;
  endPending: boolean;
  hostExitActionTitle: string;
  modalBottomInset: number;
  modalTopInset: number;
  ready: boolean;
  setEndConfirm: (value: boolean) => void;
}) {
  return (
    <Modal
      accessibilityLabel={t("live.leaveLiveConversation")}
      visible={endConfirm}
      transparent
      animationType="fade"
      onRequestClose={() => setEndConfirm(false)}
    >
      <View
        style={{
          flex: 1,
          justifyContent: "center",
          alignItems: "center",
          paddingHorizontal: 25,
          paddingTop: modalTopInset,
          paddingBottom: modalBottomInset,
        }}
      >
        <ScrimFill />
        <ScrollView
          style={{
            width: "100%",
            maxWidth: 360,
            maxHeight: endModalMaxHeight,
          }}
          contentContainerStyle={{ flexGrow: 1, justifyContent: "center" }}
          showsHorizontalScrollIndicator={false}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          <View
            style={{
              width: "100%",
              backgroundColor: C.paper,
              borderRadius: 22,
              padding: 25,
              gap: 17,
            }}
          >
            <T style={{ fontWeight: "700", fontSize: 20 }}>
              {ready ? t("live.wrapUpTheMoment") : t("live.leaveCameraSetup")}
            </T>
            <T style={{ color: C.secondary }}>
              {awaitingHostLease
                ? t("live.wereSecuringYourLiveSessionLeave")
                : ready
                  ? t("live.endingThisBroadcastDisconnectsYourViewers")
                  : t("live.leavingCameraSetupDisconnectsYourViewers")}
            </T>
            {awaitingHostLease ? (
              <StatusMessage
                message={t("live.waitingForYourSecureLiveSession")}
                tone="info"
                style={{ fontSize: 13, lineHeight: 19 }}
              />
            ) : null}
            <Button
              title={hostExitActionTitle}
              onPress={endLiveSession}
              disabled={endPending || awaitingHostLease}
              loading={endPending}
            />
            <Button
              title={t("live.keepConnecting")}
              secondary
              onPress={() => setEndConfirm(false)}
            />
          </View>
        </ScrollView>
      </View>
    </Modal>
  );
}

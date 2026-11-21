import { Modal, ScrollView, View } from "react-native";
import { batch1OperationKey } from "@/lib/batch1-mutation-feedback";
import { C } from "@/components/circles-ui";
import { VideoRecorder } from "@/components/video-recorder";
import type { CreateComposer } from "../../hooks/create/use-create-composer";

export function CreateRecorderModal({
  acceptRecording,
  closeRecorder,
  insets,
  maxUploadMb,
  recorderScope,
  recorderVisible,
}: Pick<
  CreateComposer,
  | "acceptRecording"
  | "closeRecorder"
  | "insets"
  | "maxUploadMb"
  | "recorderScope"
  | "recorderVisible"
>) {
  return (
    <Modal
      accessibilityLabel="Record a video"
      visible={recorderVisible}
      animationType="slide"
      onRequestClose={() => {
        if (recorderScope) closeRecorder(recorderScope);
      }}
    >
      {recorderVisible && recorderScope && (
        <View
          style={{
            flex: 1,
            backgroundColor: C.bg,
            paddingTop: insets.top,
            paddingBottom: insets.bottom,
            paddingLeft: insets.left,
            paddingRight: insets.right,
          }}
        >
          <ScrollView
            showsVerticalScrollIndicator={false}
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{
              padding: 14,
              maxWidth: 620,
              width: "100%",
              alignSelf: "center",
            }}
          >
            <VideoRecorder
              key={batch1OperationKey(recorderScope)}
              maxBytes={Math.min(20, maxUploadMb) * 1024 * 1024}
              onUse={(draft) => acceptRecording(draft, recorderScope)}
              onClose={() => closeRecorder(recorderScope)}
            />
          </ScrollView>
        </View>
      )}
    </Modal>
  );
}

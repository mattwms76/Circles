import { View } from "react-native";
import { C, T } from "@/components/circles-ui";
import type { CreateComposer } from "../../hooks/create/use-create-composer";

export function CreateLiveNotice({ mode }: Pick<CreateComposer, "mode">) {
  return (
    <>
      {mode === "live" && (
        <View
          style={{
            padding: 16,
            backgroundColor: C.sage,
            borderRadius: 13,
            gap: 7,
          }}
        >
          <T style={{ fontWeight: "600", fontSize: 12 }}>
            Camera on. Conversation open.
          </T>
          <T style={{ color: C.secondary, fontSize: 12 }}>
            Live video uses your camera and microphone. On iOS and Android, a
            native development or release build is required; Expo Go cannot
            broadcast WebRTC video.
          </T>
        </View>
      )}
    </>
  );
}

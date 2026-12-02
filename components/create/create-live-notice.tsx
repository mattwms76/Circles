import { View } from "react-native";
import { C, T } from "@/components/circles-ui";
import type { CreateComposer } from "../../hooks/create/use-create-composer";
import { t } from "../../lib/i18n";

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
            {t("live.cameraOnConversationOpen")}
          </T>
          <T style={{ color: C.secondary, fontSize: 12 }}>
            {t("live.liveVideoUsesYourCameraAnd")}
          </T>
        </View>
      )}
    </>
  );
}

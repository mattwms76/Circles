import { View } from "react-native";
import { C } from "@/components/circles-ui";
import { StatusMessage } from "@/components/status-message";
import type { CirclesProviderModel } from "../../hooks/circles-provider/use-circles-provider";

export function CirclesNoticeOverlay({
  callbackOwnsRecovery,
  notice,
  noticeBottom,
}: Pick<
  CirclesProviderModel,
  "callbackOwnsRecovery" | "notice" | "noticeBottom"
>) {
  return (
    <>
      {!!notice && !callbackOwnsRecovery && (
        <View
          pointerEvents="none"
          style={{
            position: "absolute",
            bottom: noticeBottom,
            left: 24,
            right: 24,
            alignItems: "center",
            zIndex: 100,
          }}
        >
          <View
            style={{
              backgroundColor: notice.tone === "error" ? C.soft : C.paper,
              borderColor: C.border,
              borderWidth: 1,
              paddingHorizontal: 20,
              paddingVertical: 13,
              borderRadius: 14,
              maxWidth: 480,
            }}
          >
            <StatusMessage
              message={notice.message}
              tone={notice.tone}
              style={{ textAlign: "center" }}
            />
          </View>
        </View>
      )}
    </>
  );
}

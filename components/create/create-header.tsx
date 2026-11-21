import { SPACE } from "../../lib/ui-scales";
import { View } from "react-native";
import { C, IconButton, s, Wordmark } from "@/components/circles-ui";
import type { CreateComposer } from "../../hooks/create/use-create-composer";

export function CreateHeader({
  draftEditingLocked,
  isDraftLocked,
  router,
}: Pick<CreateComposer, "draftEditingLocked" | "isDraftLocked" | "router">) {
  return (
    <View style={{ borderBottomWidth: 1, borderColor: C.border }}>
      <View
        style={[
          s.between,
          {
            padding: SPACE[20],
            width: "100%",
            maxWidth: 620,
            alignSelf: "center",
          },
        ]}
      >
        <Wordmark />
        <IconButton
          icon="close"
          onPress={() => {
            if (draftEditingLocked()) return;
            if (router.canGoBack()) {
              router.back();
            } else {
              router.replace("/");
            }
          }}
          label="Close composer"
          disabled={isDraftLocked}
        />
      </View>
    </View>
  );
}

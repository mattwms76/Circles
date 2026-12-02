import { View } from "react-native";
import { C, s, T } from "@/components/circles-ui";
import { UserAvatar } from "@/components/user-avatar";
import type { CreateComposer } from "../../hooks/create/use-create-composer";
import { t } from "../../lib/i18n";

export function CreateProfileRow({
  currentProfile,
  user,
}: Pick<CreateComposer, "currentProfile"> & {
  user: NonNullable<CreateComposer["user"]>;
}) {
  return (
    <View style={[s.row, { gap: 12 }]}>
      <UserAvatar
        uri={currentProfile?.avatar}
        name={user.name || ""}
        size={44}
        userId={user.id}
      />
      <View style={{ flex: 1, minWidth: 0 }}>
        <T style={{ fontWeight: "700", flexShrink: 1 }} numberOfLines={2}>
          {currentProfile?.name || user.name}
        </T>
        <T style={{ fontSize: 12, color: C.muted }}>
          {t("create.aLittleMoreYou")}
        </T>
      </View>
    </View>
  );
}

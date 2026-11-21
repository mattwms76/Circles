import { type ReactNode } from "react";
import { ScrollView } from "react-native";

export function ChatGuardRecovery({
  bottomInset,
  children,
}: {
  bottomInset: number;
  children: ReactNode;
}) {
  return (
    <ScrollView
      style={{ flex: 1 }}
      contentContainerStyle={{
        flexGrow: 1,
        justifyContent: "center",
        paddingTop: 24,
        paddingHorizontal: 24,
        paddingBottom: Math.max(24, bottomInset + 24),
      }}
      showsHorizontalScrollIndicator={false}
      showsVerticalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
    >
      {children}
    </ScrollView>
  );
}

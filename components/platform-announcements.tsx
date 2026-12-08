import { useEffect, useState } from "react";
import { Pressable, View } from "react-native";

import { C, T } from "@/components/circles-ui";
import { useForegroundState } from "@/hooks/use-foreground-state";
import { t } from "@/lib/i18n";
import { useLocale } from "@/lib/i18n/use-locale";
import { trpc } from "@/lib/trpc";
import { SPACE } from "../lib/ui-scales";

const DISMISSALS_KEY = "circles.dismissed-announcements";

async function readDismissed(): Promise<Set<string>> {
  try {
    const SecureStore = await import("expo-secure-store");
    const raw = await SecureStore.getItemAsync(DISMISSALS_KEY);
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    return new Set(
      Array.isArray(parsed)
        ? parsed.filter((item): item is string => typeof item === "string")
        : [],
    );
  } catch {
    return new Set();
  }
}

async function writeDismissed(ids: Set<string>): Promise<void> {
  try {
    const SecureStore = await import("expo-secure-store");
    await SecureStore.setItemAsync(
      DISMISSALS_KEY,
      JSON.stringify([...ids].slice(-50)),
    );
  } catch {
    // A failed local dismissal write still hides the banner for this session.
  }
}

/**
 * Plain-text banners from circles_admin.read_active_announcements.
 * The query runs on launch and again when the app returns to the foreground.
 * It does not poll. Title and body are rendered as text, never as HTML.
 */
export function PlatformAnnouncements() {
  useLocale();
  const foreground = useForegroundState();
  const query = trpc.platform.announcements.useQuery(undefined, {
    enabled: foreground,
    staleTime: 0,
    refetchOnMount: "always",
    refetchOnReconnect: false,
    refetchInterval: false,
    retry: false,
  });
  const [dismissed, setDismissed] = useState<Set<string>>(new Set());
  useEffect(() => {
    let active = true;
    void readDismissed().then((ids) => {
      if (active) setDismissed(ids);
    });
    return () => {
      active = false;
    };
  }, []);

  const visible = (query.data ?? []).filter((item) => !dismissed.has(item.id));
  if (query.isError || visible.length === 0) return null;

  return (
    <View testID="platform-announcements">
      {visible.map((item) => (
        <View
          key={item.id}
          accessibilityRole="alert"
          style={{
            paddingVertical: SPACE[10],
            paddingHorizontal: SPACE[16],
            backgroundColor: item.severity === "critical" ? C.soft : C.bg,
            borderBottomWidth: 1,
            borderColor: C.border,
          }}
        >
          <T variant="bodyStrong">{item.title}</T>
          <T variant="body">{item.body}</T>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t("announcements.dismissAnnouncement")}
            onPress={() => {
              const next = new Set(dismissed);
              next.add(item.id);
              setDismissed(next);
              void writeDismissed(next);
            }}
          >
            <T variant="body">{t("announcements.dismiss")}</T>
          </Pressable>
        </View>
      ))}
    </View>
  );
}
